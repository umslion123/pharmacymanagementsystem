// Combines everything that is known about a pack into one list of suggestions for the review dialog,
// and remembers WHERE each value came from so the pharmacist can see how much to trust it.
// Pure functions (no browser, no server). Nothing here ever makes up a value: a field that no source
// knew stays empty and is marked "enter manually".

export const SOURCE = {
  SCAN: 'scan',         // the barcode that was scanned or typed
  PACK: 'pack',         // text read from the pack by the camera (or from a photo of it)
  CODE: 'code',         // the 2D code on the pack (GS1 DataMatrix)
  DEFAULT: 'default',   // a normal starting value, such as the reorder level
};

/** Short words for the little tags next to each field. */
export const SOURCE_LABEL = {
  [SOURCE.SCAN]: 'Scanned',
  [SOURCE.PACK]: 'Read from pack',
  [SOURCE.CODE]: 'From 2D code',
  [SOURCE.DEFAULT]: 'Default value',
};

const same = (a, b) => String(a ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') === String(b ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * pack:     what the pack gave ({ name, genericName, manufacturer, strength, dosageForm, printedPrice,
 *           batchNumber, manufactureDate, expiryDate })
 * packSource: { key: 'code' | 'pack' } for the pack fields (a 2D code is more exact than read text)
 * alternatives: { key: value } what the printed text said where it disagrees with the 2D code (the code wins)
 * Returns { [field]: { value, source, alternative? } }. No outside database is used: every value comes from the pack in hand.
 */
export function buildSuggestions({ barcode = null, pack = {}, packSource = {}, alternatives = {} } = {}) {
  const fields = {};
  const put = (key, value, source) => {
    if (value === undefined || value === null || value === '') return;
    fields[key] = { value, source };
    const other = alternatives[key];
    if (source === SOURCE.CODE && other !== undefined && other !== null && other !== '' && !same(other, value)) fields[key].alternative = { value: other, source: SOURCE.PACK };
  };
  const from = (key) => (packSource[key] === 'code' ? SOURCE.CODE : SOURCE.PACK); // a 2D code is exact, read text is a guess

  if (barcode) put('barcode', barcode, SOURCE.SCAN);

  for (const key of ['name', 'genericName', 'manufacturer', 'strength', 'dosageForm']) put(key, pack[key], from(key));

  // Batch and dates only ever come from the pack itself.
  for (const key of ['batchNumber', 'manufactureDate', 'expiryDate']) {
    put(key, pack[key], from(key));
  }

  // A printed retail price may be offered as the selling price. Purchase price and quantity are never on a pack.
  if (pack.printedPrice) put('sellingPrice', String(pack.printedPrice), from('printedPrice'));

  return fields;
}

/** What a field will say next to its label: the source, or a request to type it (or "Not found" when it is optional). */
export function tagFor(suggestion, required = true) {
  if (suggestion) return { kind: suggestion.source, text: SOURCE_LABEL[suggestion.source] };
  return { kind: 'manual', text: required ? 'Enter manually' : 'Not found' };
}

/**
 * Warnings for adding stock to a medicine that is already in the system: the pack text should describe
 * the same medicine. Returns a list of plain sentences (empty when nothing looks wrong).
 */
export function mismatchWarnings(medicine, pack = {}) {
  const warnings = [];
  const mine = [medicine.name, medicine.genericName].filter(Boolean).map((v) => v.toLowerCase());
  if (pack.name) {
    const theirs = pack.name.toLowerCase();
    if (!mine.some((m) => m.includes(theirs) || theirs.includes(m))) {
      warnings.push(`The text on the pack looks like "${pack.name}", but you are adding stock to "${medicine.name}". Check this is the right medicine.`);
    }
  }
  if (pack.strength && medicine.strength && !same(pack.strength, medicine.strength)) {
    warnings.push(`The pack says ${pack.strength}, but this medicine is saved as ${medicine.strength}. A different strength should be a separate medicine.`);
  }
  return warnings;
}

/** Whole days from today (YYYY-MM-DD) to a date, negative when it is in the past. */
export function daysUntil(isoDate, today = new Date()) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  if (!y || !m || !d) return null;
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(y, m - 1, d) - start) / 86400000);
}
