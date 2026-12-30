// The "Review and save" dialog of Scan to Add. It shows every detail that was found for a pack, says where
// each one came from, lets the pharmacist correct or fill in the rest, and saves only after the pharmacist
// ticks "I checked these details against the pack".
//
// Two modes:
//   new medicine    -> the medicine details AND its first batch (saved in two steps: medicine, then batch)
//   existing        -> the medicine's current batches are shown, and a new batch is added next to them
//
// Nothing is invented: a value that no source knew stays empty and is marked "Enter manually".
import { api } from './api.js';
import { CURRENCY } from './config.js';
import { DOSAGE_FORMS, batchBadge, dosageLabel, expiryCell, medicinePayload, medicineTitle } from './medicine.js';
import { SOURCE, daysUntil, mismatchWarnings, tagFor } from './suggest.js';
import { buildField, dataTable, el, errorBlock, fmtDate, fmtMoney, fmtNumber, infoModal, loadingBlock, render, toast, todayIso } from './ui.js';

const SOON_DAYS = 90;

const fact = (label, value) =>
  el('div', { class: 'fact' }, el('span', { class: 'fact-label', text: label }), el('span', { class: 'fact-value' }, value));

/**
 * Opens the dialog. Resolves { medicine, batch } when it closes:
 *   medicine  the medicine that was created or received stock (null when nothing was saved),
 *   batch     the saved batch (null when no stock was saved, for example the medicine was saved but the batch failed).
 * suggestions: from buildSuggestions(). packFacts: { name, strength } read from the pack, to catch a wrong medicine.
 */
export function reviewAndSave({ medicine = null, suggestions = {}, packFacts = {} } = {}) {
  return new Promise((resolve) => {
    const outcome = { medicine: null, batch: null };
    let created = null; // the new medicine, once it has been saved
    let busy = false;
    let existingBatches = [];

    const modal = infoModal({ title: medicine ? `Add stock: ${medicineTitle(medicine)}` : 'Review new medicine', wide: true });
    const { dialog } = modal;
    // Closing while the server is still saving would lose the answer, so Back, ×, Esc wait until it is done.
    const closeNow = dialog.close.bind(dialog);
    dialog.close = (...args) => {
      if (!busy) closeNow(...args);
    };
    dialog.addEventListener('cancel', (event) => {
      if (busy) event.preventDefault();
    });
    dialog.addEventListener('close', () => resolve(outcome));

    async function start() {
      if (!medicine) {
        render(modal.body, build(null));
        return;
      }
      render(modal.body, loadingBlock());
      try {
        const detail = await api.get(`/api/pharmacist/medicines/${medicine.id}`);
        existingBatches = detail.batches;
        render(modal.body, build(detail));
      } catch (error) {
        if (!error.redirecting) render(modal.body, errorBlock(error, start));
      }
    }

    function build(detail) {
      const m = detail?.medicine ?? null;
      const batchNumbers = () => new Map(existingBatches.map((b) => [b.batchNumber.toUpperCase(), b]));

      /* ------------------------------------------------------------ fields */
      const built = [];
      /** One field with its source tag, which turns into "Entered by you" as soon as the value is changed. */
      function field(key, spec, { hint, alwaysManual = false, tag: fixedTag } = {}) {
        const suggestion = alwaysManual ? null : suggestions[key];
        const alt = suggestion?.alternative;
        const altText = alt ? `The printed text on the pack says "${key === 'dosageForm' ? dosageLabel(alt.value) : alt.value}", the QR code says otherwise. Check the pack.` : null;
        const f = buildField({ ...spec, name: key, value: suggestion ? suggestion.value : spec.value ?? '', hint: [hint, altText].filter(Boolean).join(' ') || undefined });
        const initial = f.input.value.trim();
        const emptyTag = tagFor(null, Boolean(spec.required) || alwaysManual); // a value that is never printed on a pack always says "Enter manually"
        const startTag = fixedTag ?? (suggestion ? tagFor(suggestion) : emptyTag);
        const tag = el('span', { class: `source-tag source-${startTag.kind}`, text: startTag.text });
        f.root.querySelector('label').append(tag);
        const update = () => {
          const now = f.input.value.trim();
          const t = now === initial ? startTag : now === '' ? emptyTag : { kind: 'edited', text: 'Entered by you' };
          tag.className = `source-tag source-${t.kind}`;
          tag.textContent = t.text;
        };
        f.input.addEventListener('input', update);
        f.input.addEventListener('change', update);
        built.push(f);
        return f;
      }

      const blankForm = { value: '', label: 'Choose…' };
      const medicineFields = m
        ? []
        : [
            field('name', { label: 'Medicine name', required: true, maxlength: 150 }),
            field('genericName', { label: 'Generic name', maxlength: 150, nullIfEmpty: true }),
            field('manufacturer', { label: 'Manufacturer', maxlength: 150, nullIfEmpty: true }),
            field('barcode', { label: 'Barcode', maxlength: 64, nullIfEmpty: true }, { hint: 'The number printed under the barcode on the pack.' }),
            field('dosageForm', {
              label: 'Dosage form', type: 'select', required: true,
              options: suggestions.dosageForm ? DOSAGE_FORMS : [blankForm, ...DOSAGE_FORMS],
            }),
            field('strength', { label: 'Strength', maxlength: 50, nullIfEmpty: true, placeholder: 'for example 500 mg' }),
            field('sellingPrice', { label: `Selling price (${CURRENCY} per pack)`, type: 'number', required: true, min: '0.01', step: '0.01', inputmode: 'decimal' }, {
              hint: suggestions.sellingPrice ? 'This is the retail price printed on the pack. Check it is the price of one pack, and change it if you sell at a different price.' : 'Prices are never guessed. Type the price you sell one pack for.',
            }),
            field('reorderLevel', { label: 'Reorder level (packs)', type: 'number', required: true, min: '0', max: '100000', step: '1', value: '10' }, {
              hint: 'Stock at or below this number is shown as low stock.',
              tag: tagFor({ source: SOURCE.DEFAULT }),
            }),
          ];

      const batchNumber = field('batchNumber', { label: 'Batch number', required: true, maxlength: 50 }, { hint: 'As printed on the pack. Saved in capital letters.' });
      const manufactureDate = field('manufactureDate', { label: 'Manufacture date', type: 'date', max: todayIso(), nullIfEmpty: true });
      const expiryDate = field('expiryDate', { label: 'Expiry date', type: 'date', required: true, min: todayIso() });
      const quantity = field('quantity', { label: 'Quantity received (packs)', type: 'number', required: true, min: '1', max: '1000000', step: '1' }, { alwaysManual: true, hint: 'Count the packs. This is never printed on a pack.' });
      const purchasePrice = field('purchasePrice', { label: `Purchase price (${CURRENCY} per pack)`, type: 'number', min: '0', step: '0.01', inputmode: 'decimal', nullIfEmpty: true }, { alwaysManual: true, hint: 'What you paid for one pack, from the supplier invoice.' });

      const expiryNote = el('p', { class: 'field-hint expiry-note', hidden: true });
      expiryDate.root.append(expiryNote);
      const showExpiryNote = () => {
        const days = expiryDate.input.value ? daysUntil(expiryDate.input.value) : null;
        const soon = days !== null && days >= 0 && days <= SOON_DAYS;
        expiryNote.hidden = !soon;
        expiryNote.textContent = soon ? `This pack expires in ${days} day${days === 1 ? '' : 's'}, which is less than 3 months away.` : '';
      };
      expiryDate.input.addEventListener('input', showExpiryNote);
      showExpiryNote();

      /** The same batch number cannot be received twice for one medicine. */
      function duplicateBatch() {
        const no = batchNumber.input.value.trim().toUpperCase();
        const hit = no ? batchNumbers().get(no) : null;
        return hit ? `Batch ${hit.batchNumber} is already in stock (expires ${fmtDate(hit.expiryDate)}). To correct it, open the medicine details and use Edit on that batch.` : null;
      }
      batchNumber.input.addEventListener('input', () => {
        const problem = duplicateBatch();
        if (problem) batchNumber.setError(problem);
        else batchNumber.clearError();
      });

      /* ---------------------------------------------------------- the page */
      const alert = el('div', { class: 'form-alert', role: 'alert', hidden: true });
      const showAlert = (text) => {
        alert.textContent = text;
        alert.hidden = !text;
      };

      const required = [
        ['name', 'Medicine name'], ['dosageForm', 'Dosage form'], ['sellingPrice', 'Selling price'],
        ['batchNumber', 'Batch number'], ['expiryDate', 'Expiry date'],
      ].filter(([key]) => (m ? ['batchNumber', 'expiryDate'].includes(key) : true));
      const found = Object.keys(suggestions).filter((k) => !(m && !['batchNumber', 'manufactureDate', 'expiryDate'].includes(k))).length;
      const missing = [...required.filter(([key]) => !suggestions[key]).map(([, label]) => label), 'Quantity'];
      const summary = el(
        'div',
        { class: 'review-summary form-alert form-alert-info' },
        el('p', { text: found ? `${found} detail${found === 1 ? ' was' : 's were'} filled in for you. Tags show where each came from.` : 'Nothing could be read automatically for this pack.' }),
        el('p', { text: `Please enter: ${missing.join(', ')}. These are never guessed. Check every field against the pack before saving.` }),
      );

      const warnings = m ? mismatchWarnings(m, packFacts) : [];

      const existingBlock = m
        ? [
            el('div', { class: 'facts' },
              fact('Generic name', m.genericName || '—'),
              fact('Manufacturer', m.manufacturer || '—'),
              fact('Dosage form', dosageLabel(m.dosageForm)),
              fact('Selling price', fmtMoney(m.sellingPrice)),
              fact('Barcode', m.barcode || '—'),
              fact('Available stock', fmtNumber(m.availableStock)),
            ),
            el('h3', { class: 'modal-section-title', text: 'Batches already in stock (earliest expiry first)' }),
            dataTable({
              caption: 'Batches already in stock',
              rows: existingBatches,
              empty: 'No stock has been received for this medicine yet.',
              columns: [
                { header: 'Batch', render: (b) => el('strong', { class: 'mono', text: b.batchNumber }) },
                { header: 'Expiry', render: expiryCell },
                { header: 'Remaining', render: (b) => fmtNumber(b.quantityRemaining), className: 'num' },
                { header: 'Status', render: (b) => batchBadge(b.status) },
              ],
            }),
          ]
        : null;

      const verify = el('input', { type: 'checkbox', id: 'review-verify' });
      const verifyRow = el('label', { class: 'verify-row', for: 'review-verify' }, verify, el('span', { text: 'I checked these details against the pack and they are correct.' }));
      const submit = el('button', { class: 'btn btn-primary', type: 'submit', text: m ? 'Save stock' : 'Save medicine and stock', disabled: true });
      const cancel = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Cancel', onClick: () => dialog.close() });
      const refreshSubmit = () => {
        submit.disabled = busy || !verify.checked;
      };
      verify.addEventListener('change', refreshSubmit);

      const form = el(
        'form',
        { class: 'form review-form' },
        alert,
        summary,
        warnings.map((w) => el('p', { class: 'form-alert', text: w })),
        existingBlock,
        m ? null : el('h3', { class: 'modal-section-title', text: 'Medicine' }),
        m ? null : el('div', { class: 'review-grid' }, medicineFields.map((f) => f.root)),
        el('h3', { class: 'modal-section-title', text: 'This delivery (saved as a new batch)' }),
        el('div', { class: 'review-grid' }, [batchNumber, manufactureDate, expiryDate, quantity, purchasePrice].map((f) => f.root)),
        verifyRow,
        el('div', { class: 'form-actions' }, cancel, submit),
      );

      /* ----------------------------------------------------------- saving */
      const byName = new Map(built.map((f) => [f.spec.name, f]));
      const clearErrors = () => {
        showAlert('');
        built.forEach((f) => f.clearError());
      };
      function showErrors(fieldErrors = {}, message) {
        const unmatched = [];
        for (const [name, text] of Object.entries(fieldErrors)) {
          const f = byName.get(name);
          if (f) f.setError(text);
          else unmatched.push(text);
        }
        built.find((f) => f.input.getAttribute('aria-invalid') === 'true')?.input.focus();
        const lines = unmatched.length ? unmatched : message && !Object.keys(fieldErrors).length ? [message] : [];
        showAlert(lines.join(' '));
      }
      function setBusy(value) {
        busy = value;
        cancel.disabled = value;
        submit.textContent = value ? 'Saving…' : created ? 'Save stock' : m ? 'Save stock' : 'Save medicine and stock';
        refreshSubmit();
      }
      /** After the medicine is saved but its batch failed, the medicine part is locked so only the batch is retried. */
      function lockMedicine() {
        medicineFields.forEach((f) => (f.input.disabled = true));
      }

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors();
        if (!verify.checked || !form.reportValidity()) return;
        const values = Object.fromEntries(built.map((f) => [f.spec.name, f.value()]));
        const problems = {};
        const duplicate = duplicateBatch();
        if (duplicate) problems.batchNumber = duplicate;
        if (values.manufactureDate && values.expiryDate && values.expiryDate <= values.manufactureDate) problems.expiryDate = 'The expiry date must be after the manufacture date';
        if (Object.keys(problems).length) {
          showErrors(problems);
          return;
        }

        setBusy(true);
        let target = m ?? created;
        try {
          if (!target) {
            created = await api.post('/api/pharmacist/medicines', medicinePayload(values));
            outcome.medicine = created;
            target = created;
          }
        } catch (error) {
          setBusy(false);
          if (!error?.redirecting) showErrors(error?.fieldErrors ?? {}, error?.message || 'The medicine could not be saved.');
          return;
        }
        try {
          const batch = await api.post(`/api/pharmacist/medicines/${target.id}/batches`, {
            batchNumber: values.batchNumber,
            manufactureDate: values.manufactureDate,
            expiryDate: values.expiryDate,
            quantity: Number(values.quantity),
            purchasePrice: values.purchasePrice === null || values.purchasePrice === '' ? null : Number(values.purchasePrice),
          });
          outcome.batch = batch;
          outcome.medicine = target;
          toast(`${medicineTitle(target)}: ${fmtNumber(batch.quantityReceived)} pack${batch.quantityReceived === 1 ? '' : 's'} added in batch ${batch.batchNumber}.`, 'success');
          busy = false;
          dialog.close();
        } catch (error) {
          setBusy(false);
          if (error?.redirecting) return;
          if (created) {
            lockMedicine();
            toast(`${medicineTitle(created)} was saved, but its stock was not.`, 'info');
          }
          showErrors(error?.fieldErrors ?? {}, `${created ? 'The medicine was saved, but its stock was not: ' : ''}${error?.message || 'The stock could not be saved.'}`);
          if (created && Object.keys(error?.fieldErrors ?? {}).length) showAlert('The medicine was saved, but its stock was not. Fix the marked fields and press Save stock.');
        }
      });

      setTimeout(() => (m ? batchNumber : medicineFields[0]).input.focus(), 0);
      return form;
    }

    start();
  });
}
