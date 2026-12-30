// Scan to Sell Medicine (the point of sale).
//   1. The pharmacist scans each pack with the camera (or a USB reader, or types the number, or searches by name).
//      Every scan puts that medicine in the cart: the same pack again adds one more.
//   2. The cart shows each line, the price and the stock. A line can never go above the stock on the shelf.
//   3. "Complete sale" asks once, sends ONLY medicine ids and quantities, and the backend works out batches, prices and
//      the total. The bill that comes back is shown with its PDF invoice.
// When a barcode cannot be read or is not in the records, the SAME camera reads the printed pack (Tesseract.js) and the
// medicine is looked up in your own records by name, strength and generic name. The page then offers the best matches
// to confirm with one tap: a guess from printed text is never added to a bill by itself.
// The cart lives only in this page: it is never saved anywhere until "Complete sale" succeeds.
import { api } from '../api.js';
import { paymentLabel, showBillDetails } from '../bill.js';
import { classifyCode, describeCode } from '../code-text.js';
import { mountShell } from '../layout.js';
import { connectLive } from '../live.js';
import { dosageLabel, medicineTitle, stockBadge } from '../medicine.js';
import { rankMatches, searchTerms } from '../medicine-match.js';
import { preloadOcr, stopOcr } from '../ocr.js';
import { startPackReading } from '../pack-reader.js';
import { barcodeCandidates } from '../pack-text.js';
import { beep, cameraSupported, decodeImageFile, preloadScanner, primeBeep, startCamera } from '../scanner.js';
import { confirmDialog, debounce, el, fmtMoney, fmtNumber, render, showError, toast } from '../ui.js';

const main = mountShell({ role: 'PHARMACIST', active: 'scan-sell', title: 'Scan to sell medicine' });

const MAX_QUANTITY = 1000; // the backend's limit for one line
const cents = (value) => Math.round(Number(value) * 100); // for the preview only; the backend does the real arithmetic

/** Finds the medicine that has this barcode (the same number may be printed with or without a leading zero). */
async function findByBarcode(code) {
  for (const candidate of barcodeCandidates(code)) {
    try {
      return await api.get('/api/pharmacist/medicines/by-barcode', { code: candidate });
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  return null;
}

/** A QR code with only a name (no barcode number): a saved medicine with exactly that name (and strength, when both are known). */
async function findByDetails(details) {
  const name = String(details.name ?? '').trim();
  if (name.length < 2) return null;
  const page = await api.get('/api/pharmacist/medicines', { search: name, active: true, size: 10 });
  const squash = (text) => String(text ?? '').toLowerCase().replace(/\s/g, '');
  const same = (page.content ?? []).filter((m) => m.active && m.name.trim().toLowerCase() === name.toLowerCase() && (!details.strength || !m.strength || squash(m.strength) === squash(details.strength)));
  return same.length === 1 ? same[0] : null;
}

function start(main) {
  const cart = new Map(); // medicine id -> { medicine, quantity }
  let camera = null;
  let torchOn = false;
  let selling = false; // a sale is being sent: nothing else may change the cart
  let queue = Promise.resolve(); // scans are handled one after the other, in the order they came
  let lastAdded = null; // medicine id of the line that was just added (highlighted for a moment)
  let identify = null; // the pack-text reading while it runs: { handle, code }
  const inFlight = new Set(); // codes being looked up right now (a second scan of the same code is not queued)
  const recentScan = new Map(); // code -> when the camera last reported it (page-level guard against double counting)
  const cache = new Map(); // barcode number -> { medicine, at }: a pack scanned again is found without waiting for the network
  const CACHE_MS = 20000;
  const DUPLICATE_MS = 1200;
  let lastActivity = performance.now();
  let hintShown = false;

  /* ---------------------------------------------------------------- scanning */
  const video = el('video', { class: 'scan-video', playsinline: '', 'aria-label': 'Camera view' });
  video.muted = true;
  const scanFrame = el('div', { class: 'scan-frame', 'aria-hidden': 'true' });
  const scanBox = el('div', { class: 'scan-box', hidden: true }, video, scanFrame);
  const status = el('p', { class: 'scan-status', role: 'status', 'aria-live': 'polite' });
  const say = (text, isError = false) => {
    status.textContent = text;
    status.classList.toggle('is-error', isError);
  };

  const cameraButton = el('button', { class: 'btn btn-primary', type: 'button', text: 'Start camera', onClick: () => (camera ? stopCamera() : startCameraNow()) });
  const torchButton = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Light on', hidden: true, 'aria-pressed': 'false', onClick: toggleTorch });
  const photoInput = el('input', { type: 'file', accept: 'image/*', hidden: true, onChange: onPhoto });
  const photoButton = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Scan from photo', onClick: () => photoInput.click() });
  const identifyButton = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Identify by pack text', hidden: true, title: 'For a pack whose barcode will not read', onClick: () => startIdentify({ manual: true }) });
  const identifyAdvice = el('p', { class: 'read-advice is-info', role: 'status', 'aria-live': 'polite' });
  const identifySeen = el('p', { class: 'muted' });
  const identifyPanel = el('div', { class: 'read-panel', hidden: true }, identifyAdvice, identifySeen, el('div', { class: 'btn-row' }, el('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: 'Cancel', onClick: () => stopIdentify({ say: 'Pack reading cancelled.' }) })));
  const matches = el('div', { class: 'sell-results', 'aria-live': 'polite' });

  const SOUND_KEY = 'pms.scanBeep';
  const soundWanted = () => {
    try {
      return localStorage.getItem(SOUND_KEY) !== 'off';
    } catch {
      return true;
    }
  };
  const soundBox = el('input', {
    type: 'checkbox',
    id: 'sell-sound',
    checked: soundWanted(),
    onChange: () => {
      try {
        localStorage.setItem(SOUND_KEY, soundBox.checked ? 'on' : 'off');
      } catch {
        // not remembered: fine
      }
    },
  });
  const soundLabel = el('label', { class: 'scan-sound', for: 'sell-sound' }, soundBox, ' Beep when a barcode is read');

  const codeInput = el('input', { id: 'sell-barcode', type: 'text', maxlength: 64, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Barcode number' });
  const codeForm = el(
    'form',
    {
      class: 'lookup-form',
      onSubmit: (event) => {
        event.preventDefault();
        const text = codeInput.value.trim();
        if (!text) return;
        codeInput.value = '';
        enqueue(text, { typed: true });
      },
    },
    el('label', { for: 'sell-barcode', class: 'lookup-label', text: 'Or type the number (a USB barcode reader types it for you)' }),
    el('div', { class: 'lookup-row' }, codeInput, el('button', { class: 'btn btn-secondary', type: 'submit', text: 'Add' })),
  );

  if (!cameraSupported()) {
    cameraButton.disabled = true;
    cameraButton.title = 'The camera needs https or localhost';
    say('The camera is not available on this page (it needs https or localhost). You can still use a USB reader, a photo, type the number, or search by name.');
  } else {
    say("Start the camera and hold each pack's barcode in front of it. Each scan adds one pack to the cart.");
  }

  const wantedCode = (text, { twoD } = {}) => classifyCode(text, { twoD }).usable;
  const codeIgnored = (text, { twoD } = {}) => say(describeCode(classifyCode(text, { twoD })), true);

  const onCameraCode = (code, info) => enqueue(code, { twoD: info?.twoD, scanned: true });
  const cameraOptions = () => ({ onCode: onCameraCode, filter: wantedCode, onIgnored: codeIgnored, only2D: false });

  async function startCameraNow() {
    cameraButton.disabled = true;
    primeBeep();
    say('Starting the camera…');
    scanBox.hidden = false;
    try {
      preloadOcr(); // the text reader downloads while the barcode is being looked for
      camera = await startCamera(video, onCameraCode, {
        frame: scanFrame,
        continuous: true, // keeps looking after each pack; the same pack held in view is counted once
        repeatDelayMs: 2000,
        onEnd: cameraLost,
        filter: wantedCode,
        onIgnored: codeIgnored,
        onHint: cameraHint,
      });
      cameraButton.textContent = 'Stop camera';
      torchButton.hidden = !camera.torchSupported;
      identifyButton.hidden = false;
      lastActivity = performance.now();
      hintShown = false;
      say('Hold the barcode inside the frame, about 15 cm from the camera. Take the pack away before showing the next one.');
    } catch (error) {
      scanBox.hidden = true;
      say(error.message, true);
    } finally {
      cameraButton.disabled = false;
    }
  }

  function cameraHint(kind) {
    if (scanBox.hidden) return;
    if (kind === 'dark') say(`It is too dark to see the barcode. Move to better light${camera?.torchSupported ? ' or press "Light on".' : '.'}`);
    else if (kind === 'glare') say('Glare is hiding the barcode. Tilt the pack a little, or move the light.');
    else say('Hold the barcode inside the frame, about 15 cm from the camera.');
  }

  function stopCamera() {
    stopIdentify();
    camera?.stop();
    camera = null;
    video.srcObject = null;
    scanBox.hidden = true;
    torchButton.hidden = true;
    identifyButton.hidden = true;
    torchOn = false;
    torchButton.textContent = 'Light on';
    torchButton.setAttribute('aria-pressed', 'false');
    cameraButton.textContent = 'Start camera';
    say('The camera is off.');
  }

  function cameraLost() {
    stopCamera();
    say('The camera stopped. Press Start camera to continue.', true);
  }

  async function toggleTorch() {
    if (!camera) return;
    const wanted = !torchOn;
    if (await camera.setTorch(wanted)) {
      torchOn = wanted;
      torchButton.textContent = torchOn ? 'Light off' : 'Light on';
      torchButton.setAttribute('aria-pressed', String(torchOn));
    } else {
      say('The camera light could not be switched on.', true);
    }
  }

  async function onPhoto() {
    const file = photoInput.files?.[0];
    photoInput.value = '';
    if (!file) return;
    say('Reading the photo…');
    try {
      const text = await decodeImageFile(file);
      if (!text) return say('No barcode was found in that photo. Take a clearer, closer photo of the barcode.', true);
      enqueue(text, { scanned: true });
    } catch (error) {
      say(error.message, true);
    }
  }

  /** Scans are handled in order, one at a time, so two quick scans never race each other. */
  function enqueue(text, options = {}) {
    const now = performance.now();
    if (options.scanned) {
      // The camera sees one pack many times: the same code is counted once, even while its lookup is still running.
      if (inFlight.has(text) || now - (recentScan.get(text) ?? -Infinity) < DUPLICATE_MS) return;
      recentScan.set(text, now);
      if (recentScan.size > 50) for (const [code, at] of recentScan) if (now - at > 10000) recentScan.delete(code);
      // Feedback at once, before the lookup: people watch the pack, not the screen.
      if (soundBox.checked && options.fromCamera !== false) beep();
      scanBox.classList.add('is-hit');
      setTimeout(() => scanBox.classList.remove('is-hit'), 350);
    }
    lastActivity = now;
    hintShown = false;
    inFlight.add(text);
    queue = queue.then(() => handleCode(text, options)).catch(() => {}).finally(() => inFlight.delete(text));
  }

  async function lookup(parsed) {
    if (parsed.barcode) {
      const hit = cache.get(parsed.barcode);
      if (hit && performance.now() - hit.at < CACHE_MS) return hit.medicine;
      const medicine = await findByBarcode(parsed.barcode);
      if (medicine) cache.set(parsed.barcode, { medicine, at: performance.now() });
      return medicine;
    }
    return findByDetails(parsed.details ?? {});
  }

  async function handleCode(text, { twoD = false, scanned = false, typed = false } = {}) {
    if (selling) return say('A sale is being completed. Scan again in a moment.', true);
    const parsed = classifyCode(text, { twoD });
    if (!parsed.usable) return say(describeCode(parsed), true);
    try {
      const medicine = await lookup(parsed);
      if (!medicine) {
        const shown = parsed.barcode ?? (parsed.details?.name ? `"${parsed.details.name}"` : text);
        const none = `No medicine in your records has ${parsed.barcode ? 'the barcode' : 'the name'} ${shown}.`;
        if (camera && !identify) {
          say(`${none} Reading the pack to find it by name…`, true);
          return startIdentify({ code: shown });
        }
        return say(`${none} It cannot be sold until it is added with Scan to Add Medicine.`, true);
      }
      clearMatches();
      addToCart(medicine, { how: typed ? 'typed' : 'scanned' });
    } catch (error) {
      if (error.redirecting) return;
      say(error.message || 'The medicine could not be looked up. Check the connection and scan again.', true);
    }
  }

  /* ------------------------------------------------ finding a medicine by its printed pack */
  function clearMatches() {
    render(matches);
  }

  /** Reads the printed side of the pack with the camera that is already on, then looks the medicine up in the records. */
  function startIdentify({ manual = false, code = null } = {}) {
    if (!camera) return say('Start the camera first, then hold the printed side of the pack in front of it.', true);
    if (identify) return;
    clearMatches();
    scanBox.classList.add('is-reading');
    camera.resume({ ...cameraOptions(), only2D: true }); // a QR code on the pack still works while its text is read
    identifyPanel.hidden = false;
    identifyAdvice.className = 'read-advice is-info';
    identifyAdvice.textContent = 'Hold the printed side of the pack in front of the camera, with the medicine name facing it.';
    identifySeen.textContent = '';
    if (manual) say('Reading the pack text…');
    const handle = startPackReading(video, {
      needed: ['name'],
      timeoutMs: 15000,
      onUpdate: (update) => {
        if (identify?.handle !== handle && identify) return;
        const advice = update.loading ? { kind: 'info', text: 'Getting the text reader ready… the first time this needs the internet.' } : update.advice;
        if (advice?.text && identifyAdvice.textContent !== advice.text) identifyAdvice.textContent = advice.text;
        identifyAdvice.className = `read-advice is-${advice?.kind ?? 'info'}`;
        const seen = [update.values.name, update.values.strength].filter(Boolean).join(' ');
        identifySeen.textContent = seen ? `Reading: ${seen}${update.values.genericName ? ` (${update.values.genericName})` : ''}` : '';
        // No brand readable (some packs print it as a picture) but the generic name is certain: that is enough to look up.
        if (!update.loading && update.elapsedMs > 8000 && (update.confirmed.name || update.confirmed.genericName)) handle.finish();
      },
      onFinish: (result) => finishIdentify(result),
    });
    identify = { handle, code };
  }

  function stopIdentify({ say: message = null } = {}) {
    if (!identify) return;
    identify.handle.cancel();
    identify = null;
    identifyPanel.hidden = true;
    scanBox.classList.remove('is-reading');
    camera?.resume(cameraOptions());
    stopOcr?.();
    if (message) say(message);
  }

  async function finishIdentify({ reason, values, message, advice }) {
    identify = null;
    identifyPanel.hidden = true;
    scanBox.classList.remove('is-reading');
    camera?.resume(cameraOptions());
    if (!camera) return;
    if (reason === 'failed') return say(`${message || 'The text reader could not start.'} It needs the internet the first time it is used. You can search by name instead.`, true);
    if (!values.name && !values.genericName) {
      const why = advice?.kind === 'problem' ? `${advice.text} ` : 'Move the pack closer, keep it still and tilt it away from glare. ';
      return say(`The medicine name could not be read from the pack. ${why}Press "Identify by pack text" to try again, or search by name.`, true);
    }
    try {
      await showMatches(values);
    } catch (error) {
      if (!error.redirecting) say(error.message || 'The records could not be searched. Check the connection and try again.', true);
    }
  }

  /** Looks the pack up in your own records (names are searched in the database, then ranked here) and offers the best matches. */
  async function showMatches(values) {
    const found = new Map();
    for (const term of searchTerms(values)) {
      const page = await api.get('/api/pharmacist/medicines', { search: term, active: true, size: 20 });
      for (const m of page.content ?? []) found.set(m.id, m);
    }
    const ranked = rankMatches(values, [...found.values()]);
    const read = [values.name, values.strength].filter(Boolean).join(' ') || values.genericName;
    if (!ranked.length) {
      render(matches, el('p', { class: 'muted', text: `Read "${read}", but no medicine in your records matches it. Search by name below, or add the medicine with Scan to Add Medicine.` }));
      return say(`No medicine in your records matches "${read}".`, true);
    }
    say(ranked[0].best ? `Read "${read}". This looks like ${medicineTitle(ranked[0].medicine)}: check the pack and press Add.` : `Read "${read}". Pick the right medicine from the list.`);
    render(
      matches,
      el('p', { class: 'lookup-label', text: 'Is it one of these?' }),
      ranked.map(({ medicine: m, best }) =>
        el(
          'div',
          { class: `sell-result${best ? ' is-best' : ''}` },
          el('div', { class: 'sell-result-text' }, el('strong', { text: medicineTitle(m) }), el('span', { class: 'muted', text: ` ${dosageLabel(m.dosageForm)}${m.manufacturer ? ` · ${m.manufacturer}` : ''}${m.barcode ? '' : ' · no barcode saved'}` })),
          el('span', { class: 'sell-result-price', text: fmtMoney(m.sellingPrice) }),
          stockBadge(m.stockStatus),
          el('span', { class: 'muted', text: `${fmtNumber(m.availableStock)} left` }),
          el('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: 'Add', disabled: m.availableStock <= 0 || selling, onClick: () => { addToCart(m, { how: 'identified' }); clearMatches(); } }),
        ),
      ),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'None of these', onClick: () => { clearMatches(); say('Search by name below, or scan another pack.'); } }),
    );
    matches.querySelector('.is-best button')?.focus();
  }

  /* --------------------------------------------------------------- the cart */
  /** Why this line cannot be sold as it is (null when it can). */
  function problemWith(line) {
    const m = line.medicine;
    if (!m.active) return 'This medicine was discontinued. Remove it from the cart.';
    if (m.availableStock <= 0) return 'Out of stock (expired batches do not count). Remove it from the cart.';
    if (line.quantity > m.availableStock) return `Only ${fmtNumber(m.availableStock)} in stock. Lower the quantity.`;
    return null;
  }

  function addToCart(medicine, { how = 'scanned', quantity = 1 } = {}) {
    if (selling) return;
    const title = medicineTitle(medicine);
    if (!medicine.active) return say(`${title} is discontinued and cannot be sold.`, true);
    if (medicine.availableStock <= 0) return say(`${title} is out of stock (expired batches cannot be sold).`, true);
    const existing = cart.get(medicine.id);
    const wanted = (existing?.quantity ?? 0) + quantity;
    if (wanted > medicine.availableStock) {
      if (existing) existing.medicine = medicine; // keep the freshest stock number
      renderCart();
      return say(`${title}: only ${fmtNumber(medicine.availableStock)} in stock, and ${fmtNumber(existing?.quantity ?? 0)} already in the cart.`, true);
    }
    cart.set(medicine.id, { medicine, quantity: wanted });
    if (identify) stopIdentify(); // a QR code on the pack gave the medicine while its text was being read
    lastAdded = medicine.id;
    say(`${title} added. ${fmtNumber(wanted)} in the cart.`);
    renderCart();
    if (how === 'typed' && matchMedia('(pointer: fine)').matches) codeInput.focus();
    setTimeout(() => {
      if (lastAdded === medicine.id) {
        lastAdded = null;
        cartList.querySelector(`[data-id="${medicine.id}"]`)?.classList.remove('is-new');
      }
    }, 1500);
  }

  function setQuantity(id, value) {
    const line = cart.get(id);
    if (!line || selling) return;
    let q = Math.floor(Number(value));
    if (!Number.isFinite(q) || q < 1) q = 1;
    q = Math.min(q, MAX_QUANTITY);
    line.quantity = q; // a number above the stock is allowed here, but the line shows a problem and the sale is blocked
    renderCart();
  }

  function removeLine(id) {
    if (selling) return;
    cart.delete(id);
    renderCart();
  }

  async function clearCart() {
    if (!cart.size || selling) return;
    if (!(await confirmDialog({ title: 'Clear the cart', message: 'Remove every item from the cart? Nothing has been sold yet.', confirmText: 'Clear cart', danger: true }))) return;
    cart.clear();
    renderCart();
    say('The cart is empty.');
  }

  /* ------------------------------------------------------------- name search */
  const searchInput = el('input', { id: 'sell-search', type: 'search', maxlength: 100, autocomplete: 'off', placeholder: 'Search by name, generic name or manufacturer' });
  const searchResults = el('div', { class: 'sell-results', 'aria-live': 'polite' });
  let searchToken = 0;

  const runSearch = debounce(async () => {
    const text = searchInput.value.trim();
    const mine = ++searchToken;
    if (text.length < 2) return render(searchResults);
    try {
      const page = await api.get('/api/pharmacist/medicines', { search: text, active: true, size: 8 });
      if (mine !== searchToken) return; // a newer search is already running
      const rows = page.content ?? [];
      if (!rows.length) return render(searchResults, el('p', { class: 'muted', text: 'No medicine found.' }));
      render(
        searchResults,
        rows.map((m) =>
          el(
            'div',
            { class: 'sell-result' },
            el('div', { class: 'sell-result-text' }, el('strong', { text: medicineTitle(m) }), el('span', { class: 'muted', text: ` ${dosageLabel(m.dosageForm)}${m.manufacturer ? ` · ${m.manufacturer}` : ''}` })),
            el('span', { class: 'sell-result-price', text: fmtMoney(m.sellingPrice) }),
            stockBadge(m.stockStatus),
            el('span', { class: 'muted', text: `${fmtNumber(m.availableStock)} left` }),
            el('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: 'Add', disabled: m.availableStock <= 0 || selling, onClick: () => addToCart(m, { how: 'search' }) }),
          ),
        ),
      );
    } catch (error) {
      if (mine === searchToken && !error.redirecting) render(searchResults, el('p', { class: 'field-error', text: error.message }));
    }
  }, 300);
  searchInput.addEventListener('input', runSearch);

  /* ---------------------------------------------------------------- checkout */
  const cartList = el('div', { class: 'cart-list' });
  const cartNote = el('p', { class: 'cart-note muted' });
  const totals = el('dl', { class: 'cart-totals' });

  const customerInput = el('input', { id: 'sell-customer', type: 'text', maxlength: 120, autocomplete: 'off', placeholder: 'Optional' });
  const paymentSelect = el('select', { id: 'sell-payment' }, el('option', { value: 'CASH', text: 'Cash' }), el('option', { value: 'CARD', text: 'Card' }));
  const discountInput = el('input', { id: 'sell-discount', type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: '', placeholder: '0.00' });
  discountInput.addEventListener('input', renderTotals);
  const discountError = el('p', { class: 'field-error', hidden: true });
  const sellButton = el('button', { class: 'btn btn-primary', type: 'button', text: 'Complete sale', disabled: true, onClick: completeSale });
  const clearButton = el('button', { class: 'btn btn-ghost btn-ghost-danger', type: 'button', text: 'Clear cart', disabled: true, onClick: clearCart });

  const subtotalCents = () => [...cart.values()].reduce((sum, { medicine, quantity }) => sum + cents(medicine.sellingPrice) * quantity, 0);
  const discountCents = () => (discountInput.value.trim() === '' ? 0 : cents(discountInput.value));
  const problems = () => [...cart.values()].map(problemWith).filter(Boolean);

  function discountProblem() {
    if (discountInput.value.trim() === '') return null;
    const value = Number(discountInput.value);
    if (!Number.isFinite(value) || value < 0) return 'The discount must be zero or more.';
    if (Math.round(value * 100) !== value * 100 && Math.abs(Math.round(value * 100) - value * 100) > 1e-6) return 'Use at most two decimal places.';
    if (discountCents() > subtotalCents()) return 'The discount cannot be more than the subtotal.';
    return null;
  }

  function renderTotals() {
    const sub = subtotalCents();
    const bad = discountProblem();
    const discount = bad ? 0 : discountCents();
    const row = (label, value, strong = false) => [el('dt', { text: label }), el('dd', { class: strong ? 'is-total' : null, text: value })];
    render(
      totals,
      row('Items', fmtNumber([...cart.values()].reduce((n, l) => n + l.quantity, 0))),
      row('Subtotal', fmtMoney(sub / 100)),
      discount ? row('Discount', `− ${fmtMoney(discount / 100)}`) : null,
      row('Total', fmtMoney((sub - discount) / 100), true),
    );
    discountError.hidden = !bad;
    discountError.textContent = bad ?? '';
    discountInput.setAttribute('aria-invalid', bad ? 'true' : 'false');
    const blocked = !cart.size || selling || problems().length > 0 || Boolean(bad);
    sellButton.disabled = blocked;
    clearButton.disabled = !cart.size || selling;
  }

  function renderCart() {
    if (!cart.size) {
      render(cartList, el('div', { class: 'state', text: 'The cart is empty. Scan a pack, or search for a medicine, to start a bill.' }));
      cartNote.textContent = '';
    } else {
      render(
        cartList,
        [...cart.entries()].map(([id, line]) => {
          const m = line.medicine;
          const problem = problemWith(line);
          const qty = el('input', {
            class: 'qty-input',
            type: 'number',
            min: '1',
            max: String(MAX_QUANTITY),
            step: '1',
            inputmode: 'numeric',
            value: String(line.quantity),
            'aria-label': `Quantity of ${medicineTitle(m)}`,
            disabled: selling,
            onChange: (event) => setQuantity(id, event.target.value),
          });
          return el(
            'div',
            { class: `cart-line${problem ? ' has-problem' : ''}${lastAdded === id ? ' is-new' : ''}`, dataset: { id: String(id) } },
            el(
              'div',
              { class: 'cart-line-main' },
              el('strong', { text: medicineTitle(m) }),
              el('span', { class: 'muted', text: `${dosageLabel(m.dosageForm)} · ${fmtMoney(m.sellingPrice)} each · ${fmtNumber(m.availableStock)} in stock` }),
              problem ? el('span', { class: 'field-error', role: 'alert', text: problem }) : null,
            ),
            el(
              'div',
              { class: 'qty' },
              el('button', { class: 'btn btn-secondary btn-sm qty-button', type: 'button', 'aria-label': `One less ${medicineTitle(m)}`, text: '−', disabled: selling || line.quantity <= 1, onClick: () => setQuantity(id, line.quantity - 1) }),
              qty,
              el('button', { class: 'btn btn-secondary btn-sm qty-button', type: 'button', 'aria-label': `One more ${medicineTitle(m)}`, text: '+', disabled: selling || line.quantity >= Math.min(MAX_QUANTITY, m.availableStock), onClick: () => setQuantity(id, line.quantity + 1) }),
            ),
            el('div', { class: 'cart-line-total', text: fmtMoney((cents(m.sellingPrice) * line.quantity) / 100) }),
            el('button', { class: 'btn btn-ghost btn-ghost-danger btn-sm', type: 'button', 'aria-label': `Remove ${medicineTitle(m)}`, text: 'Remove', disabled: selling, onClick: () => removeLine(id) }),
          );
        }),
      );
      const n = problems().length;
      cartNote.textContent = n ? `${n === 1 ? 'One line needs' : `${n} lines need`} attention before the sale can be completed.` : 'Prices are the current selling prices. The bill takes stock from the batch that expires first.';
    }
    renderTotals();
  }

  async function completeSale() {
    if (selling || !cart.size) return;
    if (problems().length || discountProblem()) return renderCart();
    const sub = subtotalCents();
    const discount = discountCents();
    const lines = [...cart.values()];
    const customer = customerInput.value.trim();
    const confirmed = await confirmDialog({
      title: 'Complete this sale?',
      message: `${fmtNumber(lines.reduce((n, l) => n + l.quantity, 0))} items, total ${fmtMoney((sub - discount) / 100)}, paid by ${paymentLabel(paymentSelect.value).toLowerCase()}${customer ? ` for ${customer}` : ''}. A bill cannot be changed or cancelled afterwards.`,
      confirmText: 'Complete sale',
    });
    if (!confirmed) return;
    selling = true;
    sellButton.textContent = 'Saving the bill…';
    renderCart();
    const body = {
      customerName: customer || null,
      paymentMethod: paymentSelect.value,
      discountAmount: discount / 100,
      items: lines.map((l) => ({ medicineId: l.medicine.id, quantity: l.quantity })),
    };
    try {
      const bill = await api.post('/api/pharmacist/sales', body);
      cart.clear();
      cache.clear();
      customerInput.value = '';
      discountInput.value = '';
      paymentSelect.value = 'CASH';
      selling = false;
      sellButton.textContent = 'Complete sale';
      renderCart();
      say(`Sale saved: ${bill.invoiceNumber}, ${fmtMoney(bill.totalAmount)}. Ready for the next customer.`);
      toast(`Bill ${bill.invoiceNumber} saved`, 'success');
      showBillDetails(bill.id);
    } catch (error) {
      selling = false;
      sellButton.textContent = 'Complete sale';
      if (error.redirecting) return;
      if (!error.status) {
        // No answer at all: the bill may or may not have been saved. Never send it twice blindly.
        say('No answer from the server. The sale may or may not have been saved: open View bills and check before you try again.', true);
        toast('No answer from the server. Check View bills before selling again.', 'error');
      } else {
        say(error.message, true); // for example "Panadol: only 2 available" (the whole sale is refused, nothing is saved)
        showError(error);
      }
      await refreshCart(); // stock may have changed: show the true numbers
    }
  }

  /** Reloads every medicine in the cart (stock and price may have changed at another counter). */
  async function refreshCart() {
    cache.clear(); // stock or a price changed somewhere: scanned packs are looked up fresh again
    if (!cart.size || selling) return;
    const before = new Map([...cart.entries()].map(([id, line]) => [id, `${line.medicine.availableStock}|${line.medicine.sellingPrice}|${line.medicine.active}`]));
    await Promise.all(
      [...cart.keys()].map(async (id) => {
        try {
          const detail = await api.get(`/api/pharmacist/medicines/${id}`); // { medicine, batches }
          const line = cart.get(id);
          if (line && detail?.medicine) line.medicine = detail.medicine;
        } catch (error) {
          if (error.status === 404) cart.delete(id);
        }
      }),
    );
    if (selling) return;
    const changed = [...cart.entries()].some(([id, line]) => before.get(id) !== `${line.medicine.availableStock}|${line.medicine.sellingPrice}|${line.medicine.active}`) || cart.size !== before.size;
    renderCart();
    if (changed) say('Stock or prices changed at another counter. The cart shows the new numbers.', problems().length > 0);
  }

  const live = connectLive(refreshCart);

  /* -------------------------------------------------------------------- page */
  const checkout = el(
    'section',
    { class: 'card sell-cart' },
    el('div', { class: 'card-head' }, el('h2', { text: 'Cart' }), clearButton),
    cartList,
    cartNote,
    el(
      'div',
      { class: 'sell-form' },
      el('div', { class: 'field' }, el('label', { for: 'sell-customer', text: 'Customer name ' }, el('span', { class: 'optional', text: '(optional)' })), customerInput),
      el('div', { class: 'field' }, el('label', { for: 'sell-payment', text: 'Payment' }), paymentSelect),
      el('div', { class: 'field' }, el('label', { for: 'sell-discount', text: 'Discount ' }, el('span', { class: 'optional', text: '(amount, optional)' })), discountInput, discountError),
    ),
    totals,
    sellButton,
  );

  main.append(
    el('div', { class: 'toolbar' }, el('p', { class: 'page-intro', text: 'Scan each pack to add it to the cart, check the quantities, then complete the sale. The bill and its PDF invoice are made when you press Complete sale.' }), el('div', { class: 'toolbar-right' }, live)),
    el(
      'div',
      { class: 'sell-grid' },
      el(
        'div',
        { class: 'stack' },
        el(
          'section',
          { class: 'card scan-card' },
          el('div', { class: 'card-head' }, el('h2', { text: 'Scan the packs' })),
          scanBox,
          status,
          identifyPanel,
          el('div', { class: 'btn-row' }, cameraButton, torchButton, identifyButton, photoButton, photoInput),
          matches,
          soundLabel,
          codeForm,
        ),
        el(
          'section',
          { class: 'card scan-card' },
          el('div', { class: 'card-head' }, el('h2', { text: 'No barcode? Search by name' })),
          el('label', { class: 'lookup-label', for: 'sell-search', text: 'Medicine name' }),
          searchInput,
          searchResults,
        ),
      ),
      checkout,
    ),
  );

  renderCart();

  // A cart that was not sold would be lost by leaving the page: ask first.
  window.addEventListener('beforeunload', (event) => {
    if (cart.size && !selling) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  window.addEventListener('pagehide', () => {
    stopCamera();
    stopOcr();
  });
  // A camera that has seen nothing for a while: suggest reading the printed pack instead.
  setInterval(() => {
    if (!camera || identify || hintShown || selling || scanBox.hidden) return;
    if (performance.now() - lastActivity < 10000) return;
    hintShown = true;
    say('Barcode not reading? Press "Identify by pack text" and hold the printed side of the pack in front of the camera, or search by name.');
  }, 2000);
  preloadScanner();
  if (matchMedia('(pointer: fine)').matches) codeInput.focus();
}

if (main) start(main);
