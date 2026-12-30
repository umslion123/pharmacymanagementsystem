// Everything about a medicine that more than one page needs: labels, badges, the forms
// (add/edit medicine, add stock, edit batch) and the details dialog with its batches.
// The Scan to Add page reuses these forms too (with values read from the pack filled in).
import { api } from './api.js';
import { CURRENCY } from './config.js';
import {
  badge, confirmDialog, dataTable, el, errorBlock, fmtDate, fmtMoney, fmtNumber, formModal, infoModal,
  loadingBlock, relativeDays, render, showError, toast, todayIso,
} from './ui.js';

export const DOSAGE_FORMS = [
  { value: 'TABLET', label: 'Tablet' },
  { value: 'CAPSULE', label: 'Capsule' },
  { value: 'SYRUP', label: 'Syrup' },
  { value: 'INJECTION', label: 'Injection' },
  { value: 'CREAM_OINTMENT', label: 'Cream / ointment' },
  { value: 'DROPS', label: 'Drops' },
  { value: 'OTHER', label: 'Other' },
];

export const dosageLabel = (value) => DOSAGE_FORMS.find((f) => f.value === value)?.label ?? value;

/** "Panadol 500 mg" */
export const medicineTitle = (m) => (m.strength ? `${m.name} ${m.strength}` : m.name);

export function stockBadge(status) {
  if (status === 'OUT_OF_STOCK') return badge('Out of stock', 'bad');
  if (status === 'LOW_STOCK') return badge('Low stock', 'warn');
  return badge('In stock', 'good');
}

export function batchBadge(status) {
  if (status === 'EXPIRED') return badge('Expired', 'bad');
  if (status === 'NEAR_EXPIRY') return badge('Near expiry', 'warn');
  if (status === 'EMPTY') return badge('Empty', 'neutral');
  return badge('OK', 'good');
}

/** The expiry date with a small "expires in 5 days" line under it. */
export function expiryCell(batch) {
  const days = batch.daysToExpiry;
  return [
    el('div', { class: 'nowrap', text: fmtDate(batch.expiryDate) }),
    el('div', { class: 'muted', text: days >= 0 ? `expires ${relativeDays(days)}` : `expired ${relativeDays(days)}` }),
  ];
}

/* ----------------------------------------------------------------- forms */

/** `prefill` fills a NEW medicine's form with values such as a scanned barcode: { barcode, strength, dosageForm }. */
export function medicineFields(m = null, prefill = {}) {
  const fields = [
    { name: 'name', label: 'Medicine name', required: true, maxlength: 150, value: m?.name ?? '' },
    { name: 'genericName', label: 'Generic name', maxlength: 150, nullIfEmpty: true, value: m?.genericName ?? '' },
    { name: 'manufacturer', label: 'Manufacturer', maxlength: 150, nullIfEmpty: true, value: m?.manufacturer ?? '' },
    { name: 'barcode', label: 'Barcode', maxlength: 64, nullIfEmpty: true, value: m?.barcode ?? prefill.barcode ?? '', hint: 'The number printed under the barcode on the pack.' },
    { name: 'dosageForm', label: 'Dosage form', type: 'select', required: true, options: DOSAGE_FORMS, value: m?.dosageForm ?? prefill.dosageForm ?? 'TABLET' },
    { name: 'strength', label: 'Strength', maxlength: 50, nullIfEmpty: true, value: m?.strength ?? prefill.strength ?? '', placeholder: 'for example 500 mg' },
    { name: 'sellingPrice', label: `Selling price (${CURRENCY} per pack)`, type: 'number', required: true, min: '0.01', step: '0.01', inputmode: 'decimal', value: m ? String(m.sellingPrice) : '' },
    { name: 'reorderLevel', label: 'Reorder level (packs)', type: 'number', required: true, min: '0', max: '100000', step: '1', value: m ? String(m.reorderLevel) : '10', hint: 'Stock at or below this number is shown as low stock.' },
  ];
  if (m) {
    fields.push({
      name: 'active', label: 'Status', type: 'select', value: String(m.active),
      options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Discontinued (cannot be sold)' }],
    });
  }
  return fields;
}

/** The form gives text; the backend wants real numbers. */
export function medicinePayload(v) {
  const payload = {
    name: v.name, genericName: v.genericName, manufacturer: v.manufacturer, barcode: v.barcode,
    dosageForm: v.dosageForm, strength: v.strength,
    sellingPrice: Number(v.sellingPrice), reorderLevel: Number(v.reorderLevel),
  };
  if (v.active !== undefined) payload.active = v.active === 'true';
  return payload;
}

/** `prefill` may hold { batchNumber, manufactureDate, expiryDate } read from the pack. */
function receiveFields(prefill = {}) {
  return [
    { name: 'batchNumber', label: 'Batch number', required: true, maxlength: 50, value: prefill.batchNumber ?? '', hint: 'As printed on the pack. Saved in capital letters.' },
    { name: 'manufactureDate', label: 'Manufacture date', type: 'date', max: todayIso(), nullIfEmpty: true, value: prefill.manufactureDate ?? '' },
    { name: 'expiryDate', label: 'Expiry date', type: 'date', required: true, min: todayIso(), value: prefill.expiryDate ?? '' },
    { name: 'quantity', label: 'Quantity received (packs)', type: 'number', required: true, min: '1', max: '1000000', step: '1' },
    { name: 'purchasePrice', label: `Purchase price (${CURRENCY} per pack)`, type: 'number', min: '0', step: '0.01', inputmode: 'decimal', nullIfEmpty: true },
  ];
}

function editBatchFields(b) {
  return [
    { name: 'batchNumber', label: 'Batch number', required: true, maxlength: 50, value: b.batchNumber },
    { name: 'manufactureDate', label: 'Manufacture date', type: 'date', nullIfEmpty: true, value: b.manufactureDate ?? '' },
    { name: 'expiryDate', label: 'Expiry date', type: 'date', required: true, value: b.expiryDate },
    { name: 'quantityReceived', label: 'Quantity received (packs)', type: 'number', required: true, min: '1', max: '1000000', step: '1', value: String(b.quantityReceived) },
    { name: 'quantityRemaining', label: 'Quantity remaining (packs)', type: 'number', required: true, min: '0', max: '1000000', step: '1', value: String(b.quantityRemaining), hint: 'Change this only to match a physical count of the shelf.' },
    { name: 'purchasePrice', label: `Purchase price (${CURRENCY} per pack)`, type: 'number', min: '0', step: '0.01', inputmode: 'decimal', nullIfEmpty: true, value: b.purchasePrice == null ? '' : String(b.purchasePrice) },
  ];
}

const optionalNumber = (v) => (v === null || v === '' ? null : Number(v));

/* --------------------------------------------------------------- actions */
// Each action returns true (or the new medicine) when something was saved, so the caller can reload.

/** The "Add medicine" dialog. Returns the new medicine or null when cancelled. */
async function createMedicineDialog(prefill = {}) {
  let created = null;
  const saved = await formModal({
    title: 'Add medicine',
    submitText: 'Add medicine',
    fields: medicineFields(null, prefill),
    onSubmit: async (v) => {
      created = await api.post('/api/pharmacist/medicines', medicinePayload(v));
    },
  });
  if (!saved) return null;
  toast(`${medicineTitle(created)} added.`, 'success');
  return created;
}

/** Adds a medicine, then offers to add its first batch. Returns the new medicine or null. */
export async function addMedicine() {
  const created = await createMedicineDialog();
  if (!created) return null;
  const addStock = await confirmDialog({
    title: 'Add stock now?',
    message: `${medicineTitle(created)} has no stock yet. Add its first batch now?`,
    confirmText: 'Add stock',
  });
  if (addStock) await receiveStock(created);
  return created;
}

/**
 * Used by Scan to Add: the medicine form with the scanned values filled in, then straight to its first batch.
 * Returns { medicine, batch } (medicine is null when cancelled; batch is null when no stock was saved).
 */
export async function addMedicineAndStock({ prefill = {}, stockPrefill = {} } = {}) {
  const medicine = await createMedicineDialog(prefill);
  if (!medicine) return { medicine: null, batch: null };
  const batch = await receiveStock(medicine, { prefill: stockPrefill });
  return { medicine, batch };
}

export async function editMedicine(m) {
  const saved = await formModal({
    title: `Edit ${medicineTitle(m)}`,
    fields: medicineFields(m),
    onSubmit: (v) => api.put(`/api/pharmacist/medicines/${m.id}`, medicinePayload(v)),
  });
  if (saved) toast('Medicine updated.', 'success');
  return saved;
}

/** Receives a new batch. Returns the saved batch, or null when cancelled. */
export async function receiveStock(m, { prefill = {} } = {}) {
  let batch = null;
  const fromPack = Boolean(prefill.batchNumber || prefill.expiryDate || prefill.manufactureDate);
  const saved = await formModal({
    title: `Add stock: ${medicineTitle(m)}`,
    submitText: 'Add stock',
    intro: fromPack
      ? 'Record a new delivery. It is saved as a new batch. The batch and dates were read from the pack, so please check them against it.'
      : 'Record a new delivery. It is saved as a new batch.',
    fields: receiveFields(prefill),
    onSubmit: async (v) => {
      batch = await api.post(`/api/pharmacist/medicines/${m.id}/batches`, {
        batchNumber: v.batchNumber,
        manufactureDate: v.manufactureDate,
        expiryDate: v.expiryDate,
        quantity: Number(v.quantity),
        purchasePrice: optionalNumber(v.purchasePrice),
      });
    },
  });
  if (saved) toast('Stock added.', 'success');
  return saved ? batch : null;
}

export async function editBatch(b) {
  const saved = await formModal({
    title: `Edit batch ${b.batchNumber}`,
    intro: 'Use this to fix a typing mistake, or to correct the quantity after counting the shelf.',
    fields: editBatchFields(b),
    validate: (v) =>
      Number(v.quantityRemaining) > Number(v.quantityReceived)
        ? { quantityRemaining: 'Remaining cannot be more than the quantity received' }
        : null,
    onSubmit: (v) =>
      api.put(`/api/pharmacist/batches/${b.id}`, {
        batchNumber: v.batchNumber,
        manufactureDate: v.manufactureDate,
        expiryDate: v.expiryDate,
        quantityReceived: Number(v.quantityReceived),
        quantityRemaining: Number(v.quantityRemaining),
        purchasePrice: optionalNumber(v.purchasePrice),
      }),
  });
  if (saved) toast('Batch updated.', 'success');
  return saved;
}

export async function deleteMedicine(m) {
  const ok = await confirmDialog({
    title: 'Delete medicine',
    message: `Delete ${medicineTitle(m)}? This only works for a medicine that never had stock. Otherwise discontinue it (Edit, then set Status).`,
    confirmText: 'Delete medicine',
    danger: true,
  });
  if (!ok) return false;
  try {
    await api.del(`/api/pharmacist/medicines/${m.id}`);
    toast('Medicine deleted.', 'success');
    return true;
  } catch (error) {
    showError(error);
    return false;
  }
}

/* --------------------------------------------------------------- details */

function fact(label, value) {
  return el('div', { class: 'fact' }, el('span', { class: 'fact-label', text: label }), el('span', { class: 'fact-value' }, value));
}

/**
 * Opens a dialog with one medicine and all its batches.
 * With canEdit it also offers Edit / Add stock / Edit batch; onChange() is called after any change.
 */
export function showMedicineDetails(id, { canEdit = false, onChange = () => {} } = {}) {
  const modal = infoModal({ title: 'Medicine details', wide: true });
  const heading = modal.dialog.querySelector('h2');
  render(modal.body, loadingBlock());

  async function load() {
    try {
      const detail = await api.get(`/api/pharmacist/medicines/${id}`);
      heading.textContent = medicineTitle(detail.medicine);
      render(modal.body, view(detail));
    } catch (error) {
      if (!error.redirecting) render(modal.body, errorBlock(error, load));
    }
  }

  async function changed(saved) {
    if (!saved) return;
    onChange();
    await load();
  }

  function view({ medicine: m, batches }) {
    const facts = el(
      'div',
      { class: 'facts' },
      fact('Generic name', m.genericName || '—'),
      fact('Manufacturer', m.manufacturer || '—'),
      fact('Barcode', m.barcode || '—'),
      fact('Dosage form', dosageLabel(m.dosageForm)),
      fact('Strength', m.strength || '—'),
      fact('Selling price', fmtMoney(m.sellingPrice)),
      fact('Reorder level', fmtNumber(m.reorderLevel)),
      fact('Available stock', [`${fmtNumber(m.availableStock)} `, stockBadge(m.stockStatus)]),
      fact('Status', m.active ? badge('Active', 'good') : badge('Discontinued', 'bad')),
    );

    const actions = canEdit
      ? el(
          'div',
          { class: 'btn-row' },
          el('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: 'Edit medicine', onClick: async () => changed(await editMedicine(m)) }),
          el('button', {
            class: 'btn btn-primary btn-sm', type: 'button', text: 'Add stock', disabled: !m.active,
            title: m.active ? undefined : 'Reactivate this medicine before adding stock',
            onClick: async () => changed(await receiveStock(m)),
          }),
        )
      : null;

    const columns = [
      { header: 'Batch', render: (b) => el('strong', { class: 'mono', text: b.batchNumber }) },
      { header: 'Expiry', render: expiryCell },
      { header: 'Received', render: (b) => fmtNumber(b.quantityReceived), className: 'num' },
      { header: 'Remaining', render: (b) => fmtNumber(b.quantityRemaining), className: 'num' },
      { header: 'Purchase price', render: (b) => (b.purchasePrice == null ? '—' : fmtMoney(b.purchasePrice)), className: 'num' },
      { header: 'Status', render: (b) => batchBadge(b.status) },
    ];
    if (canEdit) {
      columns.push({
        header: 'Actions', className: 'actions',
        render: (b) => el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Edit', 'aria-label': `Edit batch ${b.batchNumber}`, onClick: async () => changed(await editBatch(b)) }),
      });
    }

    return [
      facts,
      actions,
      el('h3', { class: 'modal-section-title', text: 'Batches (earliest expiry first)' }),
      dataTable({ caption: 'Batches', rows: batches, empty: 'No stock has been received for this medicine yet.', columns }),
    ];
  }

  load();
}
