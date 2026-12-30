// Scan to Add Medicine. One continuous flow with the camera:
//   1. the barcode is read (camera, photo, typed or USB reader) and looked up in YOUR OWN records;
//   2. the same camera then reads the printed side of the pack by itself (Tesseract.js, picture after picture,
//      several pictures vote) for the name, generic name, strength, maker, batch number and expiry date;
//   3. when enough is read, the review dialog opens already filled in. The pharmacist checks and corrects it
//      against the pack, ticks "I checked", and only then is anything saved.
// No public database is used. Prices and quantity are always typed by the pharmacist.
import { api } from '../api.js';
import { mountShell } from '../layout.js';
import { dosageLabel, medicineTitle, showMedicineDetails, stockBadge } from '../medicine.js';
import { preloadOcr, readPackLines, stopOcr } from '../ocr.js';
import { startPackReading } from '../pack-reader.js';
import { classifyCode, describeCode } from '../code-text.js';
import { barcodeCandidates } from '../pack-text.js';
import { FIELD_LABEL, NEEDED_FOR_NEW, NEEDED_FOR_STOCK, PackVotes } from '../pack-vote.js';
import { reviewAndSave } from '../review.js';
import { beep, cameraSupported, decodeImageFile, preloadScanner, primeBeep, startCamera } from '../scanner.js';
import { SOURCE_LABEL, buildSuggestions } from '../suggest.js';
import { badge, confirmDialog, el, fmtDate, fmtMoney, fmtNumber, render, showError, toast } from '../ui.js';

const main = mountShell({ role: 'PHARMACIST', active: 'scan-add', title: 'Scan to add medicine' });

const PACK_FIELDS = [
  ['name', 'Medicine name', (v) => v],
  ['genericName', 'Generic name', (v) => v],
  ['manufacturer', 'Manufacturer', (v) => v],
  ['printedPrice', 'Printed retail price', (v) => fmtMoney(v)],
  ['batchNumber', 'Batch number', (v) => v],
  ['expiryDate', 'Expiry date', fmtDate],
  ['manufactureDate', 'Manufacture date', fmtDate],
  ['strength', 'Strength', (v) => v],
  ['dosageForm', 'Dosage form', dosageLabel],
];

const fact = (label, value) =>
  el('div', { class: 'fact' }, el('span', { class: 'fact-label', text: label }), el('span', { class: 'fact-value' }, value));

/** Finds the medicine for a scanned number. The same number can be stored with or without leading zeros. */
async function findMedicine(code) {
  for (const candidate of barcodeCandidates(code)) {
    try {
      return await api.get('/api/pharmacist/medicines/by-barcode', { code: candidate });
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  return null;
}

/** A QR code without a barcode number: finds a saved medicine with exactly the same name (and strength, if both are known). */
async function findByDetails(details) {
  const name = String(details.name ?? '').trim();
  if (name.length < 2) return null;
  const page = await api.get('/api/pharmacist/medicines', { search: name, active: true, size: 10 });
  const same = (page.content ?? []).filter((m) => m.active && m.name.trim().toLowerCase() === name.toLowerCase() && (!details.strength || !m.strength || m.strength.toLowerCase().replace(/\s/g, '') === String(details.strength).toLowerCase().replace(/\s/g, '')));
  return same.length === 1 ? same[0] : null;
}

function start(main) {
  let camera = null; // the running camera
  let wantCamera = false; // keep scanning the next pack after this one is done
  let busy = false; // a lookup is running
  let packData = {}; // suggestions from a 2D code or from the text on the pack
  let packSource = {}; // for each of those: 'code' (the 2D code) or 'pack' (read text)
  let packAlt = {}; // where the printed text disagrees with the 2D code: what the text said
  let packText = null; // the raw text the reader found (shown so it can be checked)
  let packLive = false; // the pack details above came from the live camera reading of the previous pack
  let current = null; // { code, medicine, similar, similarFor } for the pack in hand
  let reader = null; // the live pack reading, while it runs: { mine, needed, handle }
  const added = []; // stock saved during this visit

  /* ---------------------------------------------------------- the barcode card */
  const video = el('video', { class: 'scan-video', playsinline: '', 'aria-label': 'Camera view' });
  video.muted = true;
  const scanFrame = el('div', { class: 'scan-frame', 'aria-hidden': 'true' }); // only what is inside it is read
  const scanBox = el('div', { class: 'scan-box', hidden: true }, video, scanFrame);

  const status = el('p', { class: 'scan-status', role: 'status', 'aria-live': 'polite' });
  const say = (node, text, isError = false) => {
    node.textContent = text;
    node.classList.toggle('is-error', isError);
  };

  const cameraButton = el('button', { class: 'btn btn-primary', type: 'button', text: 'Start camera', onClick: () => (camera ? stopCamera() : startCameraNow()) });
  // The camera light, for dark rooms. Only shown when the camera has one.
  const torchButton = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Light on', hidden: true, 'aria-pressed': 'false', onClick: toggleTorch });
  let torchOn = false;
  const photoInput = el('input', { type: 'file', accept: 'image/*', hidden: true, onChange: onBarcodePhoto });
  const photoButton = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Scan from photo', onClick: () => photoInput.click() });

  const codeInput = el('input', { id: 'barcode-input', type: 'text', maxlength: 64, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', required: true, placeholder: 'Barcode number' });
  const lookupForm = el(
    'form',
    {
      class: 'lookup-form',
      onSubmit: (event) => {
        event.preventDefault();
        const text = codeInput.value.trim();
        if (text) handleCode(text);
      },
    },
    el('label', { for: 'barcode-input', class: 'lookup-label', text: 'Or type the number (a USB barcode reader types it for you)' }),
    el('div', { class: 'lookup-row' }, codeInput, el('button', { class: 'btn btn-secondary', type: 'submit', text: 'Look up' })),
  );

  // A beep when a code is read (people look at the pack, not the screen). Remembered on this device.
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
    id: 'scan-sound',
    checked: soundWanted(),
    onChange: () => {
      try {
        localStorage.setItem(SOUND_KEY, soundBox.checked ? 'on' : 'off');
      } catch {
        // not remembered: fine
      }
    },
  });
  const soundLabel = el('label', { class: 'scan-sound', for: 'scan-sound' }, soundBox, ' Beep when a barcode is read');

  if (!cameraSupported()) {
    cameraButton.disabled = true;
    cameraButton.title = 'The camera needs https or localhost';
    say(status, 'The camera is not available on this page (it needs https or localhost). You can still scan from a photo or type the number.');
  } else {
    say(status, 'Start the camera and hold the pack\'s barcode in front of it.');
  }

  /* ------------------------------------------------------------ the text card */
  const ocrInput = el('input', { type: 'file', accept: 'image/*', hidden: true, onChange: onPackPhoto });
  const ocrButton = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Read text from a photo', onClick: () => ocrInput.click() });
  const ocrStatus = el('p', { class: 'scan-status', role: 'status', 'aria-live': 'polite' });
  const packPanel = el('div', { class: 'pack-panel', hidden: true });

  /* ------------------------------------------------- live reading of the pack */
  // Shown under the camera picture while the pack is read: the advice line, what has been read so far, two buttons.
  const adviceLine = el('p', { class: 'read-advice', role: 'status', 'aria-live': 'polite' });
  const readList = el('ul', { class: 'read-list', 'aria-label': 'What has been read from the pack' });
  const useButton = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Use what was read', onClick: () => reader?.handle.finish() });
  const skipButton = el('button', { class: 'btn btn-ghost', type: 'button', text: 'Skip reading, I will type the details', onClick: skipReading });
  const readPanel = el('div', { class: 'read-panel', hidden: true }, adviceLine, readList, el('div', { class: 'btn-row' }, useButton, skipButton));

  /* --------------------------------------------------------- result and history */
  const resultCard = el('section', { class: 'card', 'aria-label': 'Scan result', hidden: true });
  const addedCard = el('section', { class: 'card', 'aria-label': 'Added in this visit', hidden: true });

  /* ------------------------------------------------------------------ camera */
  /** readPack=true opens the camera only to read the printed pack (the barcode was typed, or read from a photo). */
  async function startCameraNow({ readPack = false } = {}) {
    cameraButton.disabled = true;
    primeBeep(); // sound is only allowed after a tap, and this runs from one
    preloadOcr(); // the text reader downloads while the barcode is being looked for
    say(status, 'Starting the camera…');
    scanBox.classList.remove('is-reading');
    scanBox.hidden = false;
    try {
      camera = await startCamera(video, (code, info) => handleCode(code, { scanned: true, fromCamera: true, twoD: info?.twoD }), { frame: scanFrame, onEnd: cameraLost, decode: !readPack, filter: wantedCode, onIgnored: codeIgnored, onHint: cameraHint });
      if (!readPack) wantCamera = true;
      cameraButton.textContent = 'Stop camera';
      torchButton.hidden = !camera.torchSupported;
      if (readPack) {
        beginReading(current);
      } else say(status, 'Hold the barcode inside the frame, about 15 cm from the camera, in good light.');
    } catch (error) {
      scanBox.hidden = true;
      if (!readPack) wantCamera = false;
      say(status, error.message, true);
    } finally {
      cameraButton.disabled = false;
    }
  }

  /** The camera says why it cannot see a barcode (too dark, glare): the status line tells the person what to do about it. */
  function cameraHint(kind) {
    if (scanBox.hidden || scanBox.classList.contains('is-reading')) return; // reading the pack has its own advice
    if (kind === 'dark') say(status, `It is too dark to see the barcode. Move to better light${camera?.torchSupported ? ' or press "Light on".' : '.'}`);
    else if (kind === 'glare') say(status, 'Glare is hiding the barcode. Tilt the pack a little, or move the light.');
    else say(status, 'Hold the barcode inside the frame, about 15 cm from the camera, in good light.');
  }

  /** forget=false keeps "scan the next pack with the camera" switched on. */
  function stopCamera({ forget = true } = {}) {
    stopReading();
    camera?.stop();
    camera = null;
    video.srcObject = null;
    scanBox.hidden = true;
    torchButton.hidden = true;
    torchOn = false;
    torchButton.textContent = 'Light on';
    torchButton.setAttribute('aria-pressed', 'false');
    cameraButton.textContent = 'Start camera';
    if (forget) {
      wantCamera = false;
      say(status, 'The camera is off.');
    }
  }

  async function toggleTorch() {
    if (!camera) return;
    const wanted = !torchOn;
    if (await camera.setTorch(wanted)) {
      torchOn = wanted;
      torchButton.textContent = torchOn ? 'Light off' : 'Light on';
      torchButton.setAttribute('aria-pressed', String(torchOn));
    } else {
      say(status, 'The camera light could not be switched on.', true);
    }
  }

  /** The camera stopped by itself (unplugged, or another program took it). */
  function cameraLost() {
    stopCamera();
    say(status, 'The camera stopped. Press Start camera to continue.', true);
  }

  /* ---------------------------------------------------- QR codes and other 2D codes */
  /** Camera filter: a code is wanted when it gives a barcode number or medicine details. A web link or a Wi-Fi code is not. */
  const wantedCode = (text, { twoD } = {}) => classifyCode(text, { twoD }).usable;
  const codeIgnored = (text, { twoD } = {}) => say(status, describeCode(classifyCode(text, { twoD })), true);

  /** Takes details from a QR code into the pack details. The code is exact, so it wins over text read from the print. */
  function mergeCode(details) {
    const taken = [];
    for (const [key, value] of Object.entries(details)) {
      if (packData[key] !== undefined && packSource[key] === 'pack' && String(packData[key]).toLowerCase() !== String(value).toLowerCase()) packAlt[key] = packData[key];
      if (packData[key] !== undefined && packSource[key] === 'code') continue; // the first code read wins
      packData[key] = value;
      packSource[key] = 'code';
      taken.push(key);
    }
    return taken;
  }

  /** A QR code or Data Matrix seen WHILE the pack is being read (or after a typed barcode). */
  async function lateCode(text, info) {
    const mine = current;
    if (!mine || busy) return;
    const parsed = classifyCode(text, { twoD: true });
    if (!parsed.usable) return;
    if (soundBox.checked) beep();
    mergeCode(parsed.details);
    say(status, describeCode(parsed));
    if (parsed.barcode && !mine.code) {
      mine.code = parsed.barcode; // the QR code supplied the barcode number: look it up now
      try {
        const known = await findMedicine(parsed.barcode);
        if (current === mine && known) mine.medicine = known;
      } catch {
        // the lookup is only a convenience here: the form still opens
      }
    } else if (parsed.barcode && mine.code && parsed.barcode !== mine.code && !barcodeCandidates(mine.code).includes(parsed.barcode)) {
      say(status, `The QR code holds a different barcode number (${parsed.barcode}) than the barcode you scanned (${mine.code}). Check that both belong to this pack.`, true);
    }
    if (current !== mine) return;
    renderPack();
    renderResult({ focus: false });
    reader?.handle?.setNeeded(neededFor(mine));
    if (reader) paintReading(lastUpdate, neededFor(mine));
    else if (camera && Object.keys(parsed.details).length) {
      // the pack could not be read earlier and the camera was waiting: the QR code gave details, so open the form
      stopCamera({ forget: false });
      await openReview();
    }
  }

  /** The fields that must still come from the printed text, before reading can stop by itself. */
  const neededFor = (mine) => (mine.medicine ? NEEDED_FOR_STOCK : NEEDED_FOR_NEW).filter((key) => !packData[key]);

  /* ------------------------------------------------- reading the printed pack */
  const READ_ROWS = ['name', 'genericName', 'strength', 'manufacturer', 'batchNumber', 'expiryDate'];

  /** Takes what the reader found into the pack details. A value from the pack's 2D code is exact, so it is kept. */
  function mergePack(values) {
    for (const [key, value] of Object.entries(values)) {
      if (packSource[key] === 'code') {
        if (String(packData[key]).toLowerCase() !== String(value).toLowerCase()) packAlt[key] = value; // the code wins; the text is shown as a warning
        continue;
      }
      packData[key] = value;
      packSource[key] = 'pack';
    }
  }

  /** Starts reading the pack with the camera that is already open (or opens it, if the barcode came another way). */
  function beginReading(mine) {
    if (!mine || !camera) return;
    stopReading();
    mine.tried = true;
    const needed = neededFor(mine); // a 2D code may already have given some of them
    if (!needed.length && Object.keys(packData).length) {
      // the QR / 2D code already gave everything that is needed: no need to read the print
      say(status, 'The code on the pack gave all the details that are needed.');
      finishReading(mine, { reason: 'complete', values: {} });
      return;
    }
    scanBox.classList.add('is-reading');
    camera.resume({ onCode: lateCode, filter: wantedCode, onIgnored: codeIgnored, only2D: true }); // a QR code on the pack can still add its details
    readPanel.hidden = false;
    useButton.disabled = true;
    paintReading({ values: {}, confirmed: {}, advice: { kind: 'info', text: 'Hold the printed side of the pack in front of the camera.' }, loading: true }, needed);
    say(status, mine.medicine ? `Found ${medicineTitle(mine.medicine)}. Now reading the batch number and expiry date from the pack.` : 'New barcode. Now reading the pack: hold its printed side in front of the camera.');
    reader = { mine, needed, handle: null };
    lastUpdate = { values: {}, confirmed: {}, advice: { kind: 'info', text: '' }, loading: true };
    const handle = startPackReading(video, {
      needed,
      onUpdate: (update) => {
        lastUpdate = update;
        if (reader?.handle === handle || (reader && !reader.handle)) paintReading(update, needed);
      },
      onFinish: (result) => finishReading(mine, result),
    });
    reader.handle = handle;
  }

  /** The live list under the camera picture: what has been read so far and what still has to be found. */
  let lastUpdate = { values: {}, confirmed: {}, advice: { kind: 'info', text: '' }, loading: false };
  function paintReading(update, needed) {
    update = { ...update, values: { ...update.values }, confirmed: { ...update.confirmed } };
    const fromCode = new Set();
    for (const key of READ_ROWS) {
      if (packSource[key] === 'code' && packData[key] !== undefined) {
        update.values[key] = packData[key]; // a QR code beats the pictures
        update.confirmed[key] = true;
        fromCode.add(key);
      }
    }
    const found = Object.keys(update.values).filter((key) => READ_ROWS.includes(key)).length;
    useButton.disabled = found === 0;
    const advice = update.loading ? { kind: 'info', text: 'Getting the text reader ready… the first time this needs the internet.' } : update.advice;
    if (adviceLine.textContent !== advice.text) adviceLine.textContent = advice.text; // only a change is announced to a screen reader
    adviceLine.className = `read-advice is-${advice.kind}`;
    render(
      readList,
      READ_ROWS.map((key) => {
        const value = update.values[key];
        const state = !value ? (needed.includes(key) ? 'Looking…' : 'Not found yet') : fromCode.has(key) ? 'From QR code' : update.confirmed[key] ? 'Confirmed' : 'Seen once';
        const kind = !value ? 'missing' : update.confirmed[key] ? 'confirmed' : 'seen';
        return el('li', { class: `read-row is-${kind}` },
          el('span', { class: 'read-label', text: FIELD_LABEL[key] }),
          el('span', { class: 'read-value', text: value ? (key === 'expiryDate' ? fmtDate(value) : value) : '—' }),
          el('span', { class: 'read-state', text: state }),
        );
      }),
    );
  }

  /** Stops the reader without reporting anything (the camera is left as it is). */
  function stopReading() {
    reader?.handle?.cancel();
    reader = null;
    readPanel.hidden = true;
    scanBox.classList.remove('is-reading');
  }

  /** "Skip": forget what was read so far and type the details in the form. */
  function skipReading() {
    const mine = reader?.mine;
    if (!mine) return;
    stopReading();
    stopCamera({ forget: false });
    openReview();
  }

  /** The reader is done. When something was read the camera goes off and the review form opens by itself. */
  async function finishReading(mine, { reason, values, message, advice }) {
    reader = null;
    readPanel.hidden = true;
    scanBox.classList.remove('is-reading');
    if (current !== mine) return;
    const found = Object.keys(values).length || Object.keys(packData).length ? [1] : [];
    if (reason === 'failed') {
      stopCamera({ forget: false });
      say(status, `${message || 'The text reader could not start.'} It needs the internet the first time it is used. You can still type the details yourself.`, true);
      renderResult();
      return;
    }
    if (!found.length && reason !== 'manual') {
      // Nothing readable: the camera stays on so the pack can be moved and read again, with no new photo.
      const why = advice?.kind === 'problem' ? `${advice.text} ` : 'Move the pack a little closer, keep it still, tilt it away from any glare and add light. ';
      say(status, `The pack could not be read clearly. ${why}Then press the button to read it again.`, true);
      renderResult({ focus: false });
      return;
    }
    mergePack(values);
    packLive = true;
    stopCamera({ forget: false });
    renderPack();
    const complete = reason === 'complete';
    say(status, complete ? 'The pack was read. Check the details in the form against the pack.' : 'Part of the pack was read. Check the form, and type what is missing.');
    if (!mine.medicine) await refreshSimilar(mine);
    if (current !== mine) return;
    if (!mine.medicine && mine.similar.length) {
      // The same medicine may already be in the system without a barcode. Do not create a duplicate by accident.
      say(status, 'A medicine like this is already in your system without a barcode. Link the barcode to it below, or add this as a new medicine.');
      renderResult();
      return;
    }
    renderResult({ focus: false });
    await openReview();
  }

  /** Opens the review form (add stock, or add a new medicine) filled in with everything read so far. */
  async function openReview() {
    if (!current) return;
    if (reader) {
      reader.handle.finish(); // the reader reports back and opens the form itself
      return;
    }
    const mine = current;
    stopCamera({ forget: false }); // the camera is not needed while the form is open
    if (mine.medicine) await addStock();
    else await addNew();
    if (current === mine) {
      say(status, 'Nothing was saved. Press the button below to open the form again, or read the pack again.');
    }
  }

  /** "Read the pack again": the camera opens (or stays) with no barcode search and reads the printed side. */
  async function readPackAgain() {
    if (!current) return;
    for (const key of Object.keys(packData)) {
      if (packSource[key] !== 'code') { // what the pack's 2D code gave is exact and stays
        delete packData[key];
        delete packSource[key];
      }
    }
    packText = null;
    renderPack();
    if (camera) beginReading(current);
    else await startCameraNow({ readPack: true });
  }

  /* ---------------------------------------------------------- reading a code */
  /**
   * `scanned` is true for a code read from the camera or a photo: those get a beep. Typed numbers do not.
   * `fromCamera` is true when the live camera read it: that camera then stays on to read the pack.
   */
  async function handleCode(raw, { scanned = false, fromCamera = false, twoD = false } = {}) {
    if (busy) return;
    const info = classifyCode(raw, { twoD });
    if (!info.usable) {
      // Not a barcode number and no medicine details (for example a web link typed into the box). Nothing is looked up.
      say(status, describeCode(info), true);
      return;
    }
    busy = true;
    if (scanned) {
      if (soundBox.checked) beep(); // first, so the person knows at once
      navigator.vibrate?.(60);
    }
    if (!(fromCamera && camera)) stopCamera({ forget: false });
    else stopReading(); // a barcode on the pack while an earlier pack was being read: start over
    current = null; // never leave the previous pack's result on screen while (or after failing) to look up a new one
    if (fromCamera || packLive) {
      packData = {}; // what the camera read from the previous pack must never leak into this one
      packSource = {};
      packAlt = {};
      packText = null;
      packLive = false;
      renderPack();
    } // (text from a photo that was read BEFORE this barcode stays: that is how it was asked for)
    renderResult();
    try {
      packAlt = {};
      if (Object.keys(info.details).length) {
        mergeCode(info.details); // what the QR / 2D code says: exact, and it wins over the printed text
        renderPack();
      }
      const code = info.barcode;
      const note = describeCode(info);
      say(status, code ? `${info.kind === 'barcode' ? `Barcode ${code} read.` : note} Looking it up…` : `${note} Looking for this medicine in your system…`);
      const medicine = code ? await findMedicine(code) : await findByDetails(packData);
      const mine = { code, medicine, similar: [], similarFor: null };
      current = mine;
      renderResult();
      if (fromCamera && camera) {
        beginReading(mine); // the same camera now reads the pack (and watches for a QR code), no button needed
      } else {
        const where = code ? `the barcode ${code}` : 'these details';
        say(status, medicine ? `Found ${medicineTitle(medicine)}.` : `No medicine has ${where} in your system yet.`);
        if (!medicine) refreshSimilar(mine);
      }
    } catch (error) {
      say(status, error.message || 'The lookup failed. Please try again.', true);
      showError(error);
      if (wantCamera) startCameraNow();
    } finally {
      busy = false;
    }
  }

  async function onBarcodePhoto() {
    const file = photoInput.files[0];
    photoInput.value = '';
    if (!file || busy) return;
    photoButton.disabled = true;
    say(status, 'Reading the photo…');
    try {
      const text = await decodeImageFile(file);
      if (text) await handleCode(text, { scanned: true });
      else say(status, 'No barcode could be found in that photo. Try again closer and in good light, or type the number.', true);
    } catch (error) {
      say(status, error.message, true);
    } finally {
      photoButton.disabled = false;
    }
  }

  /* ------------------------------------------------------------- pack text */
  async function onPackPhoto() {
    const file = ocrInput.files[0];
    ocrInput.value = '';
    if (!file) return;
    ocrButton.disabled = true;
    try {
      const { text, lines } = await readPackLines(file, (message) => say(ocrStatus, message));
      packText = text;
      const votes = new PackVotes();
      votes.add({ text, lines }); // the same reading and parsing as the live camera, for one picture
      const parsed = votes.values();
      mergePack(parsed);
      say(ocrStatus, 'Finished reading the photo.');
      renderPack();
      packChanged();
    } catch (error) {
      say(ocrStatus, error.message, true);
    } finally {
      ocrButton.disabled = false;
    }
  }

  function clearPack() {
    packData = {};
    packSource = {};
    packAlt = {};
    packText = null;
    packLive = false;
    say(ocrStatus, '');
    renderPack();
    packChanged();
  }

  /** The pack text changed, so what is suggested for the pack in hand may have changed too. */
  function packChanged() {
    if (!current) return;
    renderResult({ focus: false });
    if (!current.medicine) refreshSimilar(current);
  }

  function renderPack() {
    const found = PACK_FIELDS.filter(([key]) => packData[key]);
    if (!found.length && packText === null) {
      packPanel.hidden = true;
      return;
    }
    packPanel.hidden = false;
    render(
      packPanel,
      found.length
        ? [
            el('div', { class: 'facts' }, found.map(([key, label, format]) => fact(label, format(packData[key])))),
            el('p', { class: 'muted', text: 'These are only suggestions. They fill in the review form for you, so check each one against the pack before saving.' }),
          ]
        : el('p', { class: 'form-alert form-alert-info', text: 'No name, batch number, date or strength could be read. Try a closer, sharper photo of the printed text, or type them in the review form.' }),
      packText ? el('details', { class: 'raw-text' }, el('summary', { text: 'Show the text that was read' }), el('pre', { text: packText })) : null,
      el('div', { class: 'btn-row' }, el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Clear', onClick: clearPack })),
    );
  }

  /* ------------------------------------------------------------------ result */
  const suggestionsFor = (mine) => buildSuggestions({ barcode: mine?.code ?? null, pack: packData, packSource, alternatives: packAlt });

  const sourceTag = (suggestion) => el('span', { class: `source-tag source-${suggestion.source}`, text: SOURCE_LABEL[suggestion.source] });
  const SHOWN = [
    ['name', 'Medicine name', (v) => v],
    ['genericName', 'Generic name', (v) => v],
    ['manufacturer', 'Manufacturer', (v) => v],
    ['strength', 'Strength', (v) => v],
    ['dosageForm', 'Dosage form', dosageLabel],
    ['batchNumber', 'Batch number', (v) => v],
    ['expiryDate', 'Expiry date', fmtDate],
    ['manufactureDate', 'Manufacture date', fmtDate],
    ['sellingPrice', 'Printed retail price', (v) => fmtMoney(Number(v))],
  ];

  /** A barcode that is not in the system: what the camera has read from the pack so far. */
  function newMedicineBody(mine) {
    const found = suggestionsFor(mine);
    const rows = SHOWN.filter(([key]) => found[key]);
    return [
      el('p', { class: 'found-title mono', text: mine.code ?? 'No barcode number in the QR code' }),
      rows.length
        ? el('div', { class: 'facts' }, rows.map(([key, label, format]) => fact(label, [format(found[key].value), ' ', sourceTag(found[key])])))
        : el('p', { class: 'muted', text: 'Nothing has been read from this pack yet. The camera reads the printed side by itself, or you can type the details.' }),
      mine.code && mine.similar.length
        ? el(
            'div',
            { class: 'similar' },
            el('h3', { class: 'modal-section-title', text: 'Already in your system without a barcode?' }),
            el('p', { class: 'muted', text: 'If one of these is the same medicine, link the barcode to it instead of adding it twice.' }),
            el('ul', { class: 'added-list' }, mine.similar.map((m) =>
              el('li', { class: 'similar-row' },
                el('span', {}, el('strong', { text: medicineTitle(m) }), el('span', { class: 'muted', text: ` · ${dosageLabel(m.dosageForm)}${m.manufacturer ? ` · ${m.manufacturer}` : ''}` })),
                el('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: 'Link barcode to this', 'aria-label': `Link barcode to ${medicineTitle(m)}`, onClick: () => linkBarcode(mine, m) }),
              ))),
          )
        : null,
      el('p', { class: 'muted', text: 'Purchase price, selling price and quantity are typed by you in the review form.' }),
    ];
  }

  function renderResult({ focus = true } = {}) {
    if (!current) {
      resultCard.hidden = true;
      render(resultCard);
      return;
    }
    resultCard.hidden = false;
    const { code, medicine: m } = current;
    const nextButton = el('button', { class: 'btn btn-secondary', type: 'button', text: 'Scan next pack', onClick: scanNext });
    const readButton = cameraSupported() ? el('button', { class: 'btn btn-secondary', type: 'button', text: reader ? 'Reading the pack…' : current.tried ? 'Read the pack again' : 'Read the pack with the camera', disabled: Boolean(reader), onClick: readPackAgain }) : null;
    let primary;
    if (m) {
      primary = el('button', { class: 'btn btn-primary', type: 'button', text: 'Add stock', disabled: !m.active, onClick: openReview });
      render(
        resultCard,
        el('div', { class: 'card-head' }, el('h2', { text: 'Medicine found' }), m.active ? badge('Active', 'good') : badge('Discontinued', 'bad')),
        el('p', { class: 'found-title', text: medicineTitle(m) }),
        el('div', { class: 'facts' },
          fact('Barcode', m.barcode ?? code ?? '—'),
          fact('Generic name', m.genericName || '—'),
          fact('Manufacturer', m.manufacturer || '—'),
          fact('Dosage form', dosageLabel(m.dosageForm)),
          fact('Selling price', fmtMoney(m.sellingPrice)),
          fact('Available stock', [`${fmtNumber(m.availableStock)} `, stockBadge(m.stockStatus)]),
        ),
        m.active ? null : el('p', { class: 'form-alert', text: 'This medicine is discontinued, so stock cannot be added. Reactivate it first (Update medicine, then Edit).' }),
        el('div', { class: 'btn-row' }, primary, el('button', { class: 'btn btn-secondary', type: 'button', text: 'View details', onClick: () => showMedicineDetails(m.id) }), readButton, nextButton),
      );
    } else {
      primary = el('button', { class: 'btn btn-primary', type: 'button', text: 'Add new medicine', onClick: openReview });
      render(
        resultCard,
        el('div', { class: 'card-head' }, el('h2', { text: 'New medicine' }), badge('Not in the system yet', 'warn')),
        newMedicineBody(current),
        el('div', { class: 'btn-row' }, primary, readButton, nextButton),
      );
    }
    if (focus && !primary.disabled) primary.focus({ preventScroll: true });
    if (focus) resultCard.scrollIntoView({ block: 'nearest' }); // the result can be below the visible part of a small screen
  }

  /** Medicines already saved WITHOUT a barcode that look like this one (same name or generic name). */
  async function refreshSimilar(mine) {
    if (current !== mine || mine.medicine || !mine.code) return; // a barcode is needed to link
    const found = suggestionsFor(mine);
    const term = (found.name?.value ?? found.genericName?.value ?? '').trim();
    if (term.length < 3 || mine.similarFor === term) return;
    mine.similarFor = term;
    try {
      const page = await api.get('/api/pharmacist/medicines', { search: term, active: true, size: 8 });
      if (current !== mine) return;
      mine.similar = (page.content ?? []).filter((m) => m.active && !m.barcode).slice(0, 5);
      renderResult({ focus: false });
    } catch {
      // the list is only a convenience: the pharmacist can still add the medicine
    }
  }

  /** Saves the scanned barcode on a medicine that already exists, so the next scan finds it. */
  async function linkBarcode(mine, m) {
    const ok = await confirmDialog({
      title: 'Link this barcode',
      message: `Save the barcode ${mine.code} on ${medicineTitle(m)}? Next time this pack is scanned it will be found straight away.`,
      confirmText: 'Link barcode',
    });
    if (!ok || current !== mine) return;
    try {
      const updated = await api.put(`/api/pharmacist/medicines/${m.id}`, {
        name: m.name, genericName: m.genericName, manufacturer: m.manufacturer, barcode: mine.code,
        dosageForm: m.dosageForm, strength: m.strength, sellingPrice: m.sellingPrice, reorderLevel: m.reorderLevel,
      });
      toast(`Barcode saved on ${medicineTitle(updated)}.`, 'success');
      current = { code: mine.code, medicine: updated, similar: [], similarFor: null };
      say(status, `Found ${medicineTitle(updated)}.`);
      renderResult();
    } catch (error) {
      showError(error);
    }
  }

  function scanNext() {
    stopCamera({ forget: false }); // also stops any reading that is still running
    current = null;
    packData = {}; // the details read from the last pack must not leak into the next one
    packSource = {};
    packAlt = {};
    packText = null;
    packLive = false;
    say(ocrStatus, '');
    renderPack();
    renderResult();
    codeInput.value = '';
    if (wantCamera) startCameraNow();
    else if (matchMedia('(pointer: fine)').matches) codeInput.focus();
  }

  function saved(medicine, batch) {
    added.unshift({ title: medicineTitle(medicine), batch: batch.batchNumber, quantity: batch.quantityReceived, expiry: batch.expiryDate });
    renderAdded();
    scanNext();
    if (!wantCamera) say(status, `Stock added to ${medicineTitle(medicine)}. Ready for the next pack.`);
  }

  async function addStock() {
    const m = current.medicine;
    const { batch } = await reviewAndSave({ medicine: m, suggestions: suggestionsFor(current), packFacts: packData });
    if (batch) saved(m, batch);
  }

  async function addNew() {
    const mine = current;
    const { medicine, batch } = await reviewAndSave({ suggestions: suggestionsFor(mine), packFacts: packData });
    if (!medicine) return; // cancelled before anything was saved
    if (batch) {
      saved(medicine, batch);
      return;
    }
    // The medicine exists but its first batch was not saved. Show it so stock can be added from here.
    toast('The medicine was saved without stock. You can add stock below.', 'info');
    current = { code: mine.code, medicine, similar: [], similarFor: null };
    renderResult();
  }

  function renderAdded() {
    addedCard.hidden = added.length === 0;
    render(
      addedCard,
      el('div', { class: 'card-head' }, el('h2', { text: 'Added in this visit' }), badge(String(added.length), 'info')),
      el('ul', { class: 'added-list' }, added.map((a) => el('li', {}, el('strong', { text: a.title }), el('span', { class: 'muted', text: ` · batch ${a.batch} · ${fmtNumber(a.quantity)} ${a.quantity === 1 ? 'pack' : 'packs'} · expires ${fmtDate(a.expiry)}` })))),
    );
  }

  /* ------------------------------------------------------------------- page */
  main.append(
    el(
      'div',
      { class: 'stack' },
      el('p', { class: 'page-intro', text: 'Hold the barcode in front of the camera. The same camera then reads the printed side of the pack by itself: the medicine name, strength, maker, batch number and expiry date. The review form opens already filled in. You check it against the pack, correct anything, type the prices and quantity, and save.' }),
      el(
        'section',
        { class: 'card scan-card' },
        el('div', { class: 'card-head' }, el('h2', { text: '1. Scan the barcode, then show the pack' })),
        scanBox,
        status,
        readPanel,
        el('div', { class: 'btn-row' }, cameraButton, torchButton, photoButton, photoInput),
        soundLabel,
        lookupForm,
      ),
      el(
        'section',
        { class: 'card scan-card' },
        el('div', { class: 'card-head' }, el('h2', { text: 'Pack text from a photo (only if the camera cannot read it)' })),
        el('p', { class: 'muted', text: 'Normally you do not need this: the camera reads the pack on its own. If the printed text will not read live, for example because the camera is poor, take a clear photo of the printed side and it is read the same way.' }),
        ocrStatus,
        el('div', { class: 'btn-row' }, ocrButton, ocrInput),
        packPanel,
      ),
      resultCard,
      addedCard,
    ),
  );

  window.addEventListener('pagehide', () => {
    stopCamera();
    stopOcr();
  });
  preloadScanner(); // the barcode library downloads while the page is read
  if (matchMedia('(pointer: fine)').matches) codeInput.focus();
}

if (main) start(main);
