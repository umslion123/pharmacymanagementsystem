// Turns what a scanner or the text reader saw on a medicine pack into suggestions for the forms.
// Pure functions only (no browser, no server), so they are easy to test and cannot change anything.
// Everything here is a SUGGESTION: the pharmacist always checks it against the pack before saving.

/* ---------------------------------------------------------------- barcodes */

/**
 * The different ways the same barcode number may be stored: the same digits padded with zeros to
 * EAN-8, UPC-A (12), EAN-13 or GTIN-14 length. The scanned form comes first.
 */
export function barcodeCandidates(code) {
  const text = String(code ?? '').trim();
  if (!text) return [];
  const list = [text];
  if (/^\d{8,14}$/.test(text)) {
    const digits = text.replace(/^0+/, '');
    for (const length of [13, 12, 14, 8]) {
      if (digits.length <= length) list.push(digits.padStart(length, '0'));
    }
  }
  return [...new Set(list)];
}

/** The 13-digit form of a GTIN-14 (a leading 0 means it is just an EAN-13), else the GTIN itself. */
export const gtinToBarcode = (gtin) => (/^0\d{13}$/.test(gtin) ? gtin.slice(1) : gtin);

/* ------------------------------------------------------------------- dates */

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad2 = (n) => String(n).padStart(2, '0');
const lastDayOfMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function monthFromName(word) {
  const w = word.toLowerCase();
  if (w.length < 3) return null;
  const index = MONTH_NAMES.findIndex((name) => name.startsWith(w) || (w === 'sept' && name === 'september'));
  return index === -1 ? null : index + 1;
}

function fullYear(text) {
  const n = Number(text);
  return text.length === 2 ? 2000 + n : n;
}

/** Day 0 means "end of the month", which is how packs print a month-only date. Returns YYYY-MM-DD or null. */
function makeIso(year, month, day) {
  if (!(year >= 2000 && year <= 2100) || !(month >= 1 && month <= 12)) return null;
  const last = lastDayOfMonth(year, month);
  const d = day === 0 ? last : day;
  if (!(d >= 1 && d <= last)) return null;
  return `${year}-${pad2(month)}-${pad2(d)}`;
}

/**
 * Reads a date the way it is printed on packs: 05/2027, 05-27, MAR 2027, 12/03/2026 (day first),
 * 12 MAR 2026 or 2027-03-31. A month without a day means the last day of that month.
 * Returns YYYY-MM-DD or null.
 */
export function parseDateText(raw) {
  const s = String(raw ?? '')
    .toUpperCase()
    .replace(/(?<=\d)O|O(?=\d)/g, '0') // the text reader often sees a zero as the letter O
    .replace(/\s*([/.\-])\s*/g, '$1')
    .trim();

  let m = /^(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})(?!\d)/.exec(s);
  if (m) {
    const iso = makeIso(Number(m[1]), Number(m[2]), Number(m[3]));
    if (iso) return iso;
  }
  m = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) {
    const iso = makeIso(fullYear(m[3]), Number(m[2]), Number(m[1]));
    if (iso) return iso;
  }
  m = /^(\d{1,2})[/.\-\s]?([A-Z]{3,9})[/.\-\s,]*(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m && monthFromName(m[2])) {
    const iso = makeIso(fullYear(m[3]), monthFromName(m[2]), Number(m[1]));
    if (iso) return iso;
  }
  m = /^([A-Z]{3,9})[/.\-\s,]*(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m && monthFromName(m[1])) {
    const iso = makeIso(fullYear(m[2]), monthFromName(m[1]), 0);
    if (iso) return iso;
  }
  m = /^(\d{1,2})[/.\-\s](\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) {
    const iso = makeIso(fullYear(m[2]), Number(m[1]), 0);
    if (iso) return iso;
  }
  return null;
}

/* -------------------------------------------------------- GS1 (2D barcodes) */

// Many packs carry a 2D code (DataMatrix or QR) with the product number, expiry and batch inside.
// Fixed-length fields are listed with their length; variable ones end at a separator or the end.
const GS1_FIXED = { '00': 18, '01': 14, '02': 14, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6, '20': 2 };
const GS1_VARIABLE = ['10', '21', '22', '240', '241', '250', '30', '37', '91', '92', '93', '94', '95', '96', '97', '98', '99'];
const GS = '\u001d';

/**
 * Reads a GS1 string such as "(01)09506000134352(17)271231(10)AB123" or its raw form.
 * Returns { gtin, expiryDate?, manufactureDate?, batchNumber? } or null when it is not GS1 data.
 */
export function parseGs1(text) {
  let s = String(text ?? '').trim();
  if (!s) return null;
  if (s.startsWith(']')) s = s.slice(3); // symbology identifier such as ]d2
  s = s.replace(/^\u001d+|\u001d+$/g, ''); // readers put a separator (FNC1) at the start of a GS1 code

  const fields = {};
  if (s.startsWith('(')) {
    for (const part of s.matchAll(/\((\d{2,4})\)([^(]*)/g)) fields[part[1]] = part[2].replaceAll(GS, '');
  } else {
    if (!/^01\d{14}/.test(s)) return null;
    let i = 0;
    while (i < s.length) {
      if (s[i] === GS) {
        i += 1;
        continue;
      }
      const ai = [s.slice(i, i + 2), s.slice(i, i + 3)].find((a) => a in GS1_FIXED || GS1_VARIABLE.includes(a));
      if (!ai) break;
      i += ai.length;
      if (ai in GS1_FIXED) {
        fields[ai] = s.slice(i, i + GS1_FIXED[ai]);
        i += GS1_FIXED[ai];
      } else {
        let end = s.indexOf(GS, i);
        if (end === -1) end = s.length;
        fields[ai] = s.slice(i, end);
        i = end;
      }
    }
  }

  if (!/^\d{14}$/.test(fields['01'] ?? '')) return null;
  const result = { gtin: fields['01'] };
  const date = (value) => (/^\d{6}$/.test(value ?? '') ? makeIso(2000 + Number(value.slice(0, 2)), Number(value.slice(2, 4)), Number(value.slice(4, 6))) : null);
  const expiry = date(fields['17']) ?? date(fields['15']);
  const made = date(fields['11']);
  if (expiry) result.expiryDate = expiry;
  if (made) result.manufactureDate = made;
  if (fields['10']) result.batchNumber = fields['10'].toUpperCase().slice(0, 50);
  return result;
}

/* ---------------------------------------------------------- printed pack text */

const FORM_WORDS = [
  ['TABLET', /\b(?:tablets?|tabs?)\b/i],
  ['CAPSULE', /\b(?:capsules?|caps)\b/i],
  ['SYRUP', /\b(?:syrup|suspension|elixir|oral solution)\b/i],
  ['INJECTION', /\b(?:injection|inj|ampoules?|vials?)\b/i],
  ['CREAM_OINTMENT', /\b(?:cream|ointment|gel)\b/i],
  ['DROPS', /\bdrops?\b/i],
];

const EXPIRY_LABEL = /\b(?:EXP(?:IRY|IRES)?|USE\s*BY|BEST\s*BEFORE)\b\.?\s*(?:DATE|DT)?\s*[:.\-=]*\s*(.{0,24})/gi;
const MANUFACTURE_LABEL = /\b(?:MFG|MFD|MANUF(?:ACTURING|ACTURED)?|PROD(?:UCTION)?)\b\.?\s*(?:DATE|DT|ON)?\s*[:.\-=]*\s*(.{0,24})/gi;
const BATCH_LABEL = /\b(?:BATCH|B\.?\s?NO|LOT)\b\.?\s*(?:NO\b|NUMBER|NUM\b|#)?\.?\s*[:.\-=#]*\s*([A-Z0-9][A-Z0-9\-/]{1,19})/gi;
const LABEL_WORDS = new Set(['EXP', 'MFG', 'MFD', 'DATE', 'NO', 'NUMBER']);

function dateAfterLabel(text, pattern) {
  for (const match of text.matchAll(pattern)) {
    const iso = parseDateText(match[1]);
    if (iso) return iso;
  }
  return null;
}

function batchFrom(text) {
  for (const match of text.matchAll(BATCH_LABEL)) {
    const candidate = match[1].toUpperCase().replace(/^[-/]+|[-/]+$/g, '');
    if (/\d/.test(candidate) && !LABEL_WORDS.has(candidate)) return candidate;
  }
  return null;
}

const normUnit = (unit) => {
  const u = unit.toLowerCase();
  return u === 'µg' || u === 'ug' ? 'mcg' : u === 'iu' ? 'IU' : u;
};

export function strengthFrom(text) {
  const combo = /(\d+(?:\.\d+)?)\s*(mg|mcg|µg|ug|g)\s*\/\s*(\d+(?:\.\d+)?)\s*(ml)\b/i.exec(text);
  if (combo) return `${combo[1]} ${normUnit(combo[2])}/${combo[3]} ml`;
  const single = /(\d+(?:\.\d+)?)\s*(mg|mcg|µg|iu|%)(?![a-z])/i.exec(text);
  if (!single) return null;
  const unit = normUnit(single[2]);
  return unit === '%' ? `${single[1]}%` : `${single[1]} ${unit}`;
}

export function dosageFormFrom(text) {
  let best = null;
  for (const [value, pattern] of FORM_WORDS) {
    const hit = pattern.exec(text);
    if (hit && (best === null || hit.index < best.index)) best = { value, index: hit.index };
  }
  return best?.value ?? null;
}

/* ------------------------------------------- generic name, maker, printed price */

const PHARMACOPOEIA = '(?:B\\.?\\s?P\\.?|U\\.?\\s?S\\.?\\s?P\\.?|I\\.?\\s?P\\.?|Ph\\.?\\s?Eur\\.?|N\\.?F\\.?)';
const INGREDIENT = new RegExp(
  `([A-Za-z][A-Za-z\\- ]{2,40}?)\\s*(?:${PHARMACOPOEIA}\\b\\.?)?\\s*\\d+(?:\\.\\d+)?\\s*(?:mg|mcg|µg|ug|g|iu|ml|%)(?![a-z])`,
  'gi',
);
const NOT_AN_INGREDIENT = /^(?:each|every|film|coated|sugar|tablet|tablets|capsule|capsules|caplet|ml|per|contains?|composition|equivalent|eq|to|and|the|of|in|or)$/i;

/** "Each film coated tablet contains: Paracetamol BP 500 mg" gives "Paracetamol". Combinations are joined with " + ". */
export function genericFrom(text) {
  const start = /\b(?:contains?|composition|each[^\n]{0,40}contains?)\b\s*[:.\-]?/i.exec(text);
  if (!start) return null;
  const region = text.slice(start.index + start[0].length, start.index + start[0].length + 220).replace(/\n/g, ' ');
  const names = [];
  for (const match of region.matchAll(INGREDIENT)) {
    const words = match[1].trim().split(/\s+/).filter((w) => !NOT_AN_INGREDIENT.test(w));
    const name = words.join(' ').replace(/^[\-\s]+|[\-\s]+$/g, '');
    if (name.length >= 3 && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
    if (names.length === 4) break;
  }
  return names.length ? names.map(titleCase).join(' + ') : null;
}

/** "Manufactured by: Getz Pharma (Pvt) Ltd, Karachi" gives the company. Needs the word "by" or "for", so "Mfg. Date" is never taken. */
const MAKER_LABEL = /\b(?:manufactured|marketed|distributed|mfd\.?|mfg\.?|made)\s+(?:by|for)\b\s*[:\-]?\s*([^\n]{3,90})/i;
const MAKER_END = /\s{2,}|\s(?:batch|b\.?\s?no|mfg|mfd|exp|tel|ph|phone|www|website|made in|reg|dr\.?\s?no)\b|[|;]/i;

export function manufacturerFrom(text) {
  const match = MAKER_LABEL.exec(text);
  if (!match) return null;
  let name = match[1];
  const end = MAKER_END.exec(name);
  if (end) name = name.slice(0, end.index);
  name = name.replace(/[\s,.\-:]+$/g, '').replace(/^[\s,.\-:]+/g, '').trim();
  return name.length >= 3 && (name.match(/[A-Za-z]/g) ?? []).length >= 3 ? name : null;
}

const MONEY = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,6}(?:[.,]\\d{1,2})?)';
const PRICE_LABELLED = new RegExp(`\\b(?:M\\.?\\s?R\\.?\\s?P\\.?|(?:MAX(?:IMUM)?\\.?\\s*)?RETAIL\\s*PRICE)\\b[^\\n\\d]{0,30}?(?:RS\\.?|PKR|₹)?\\s*[:.\\-=]*\\s*${MONEY}`, 'i');
const PRICE_WITH_CURRENCY = new RegExp(`\\bPRICE\\b\\s*[:.\\-=]?\\s*(?:RS\\.?|PKR)\\s*[:.\\-=]?\\s*${MONEY}`, 'i');

function moneyValue(text) {
  let t = text;
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  const n = Number(t);
  return n > 0 && n <= 100000 ? Math.round(n * 100) / 100 : null;
}

/** The retail price printed on the pack ("MRP Rs. 85.00"). Only ever a suggestion for the selling price. */
export function printedPriceFrom(text) {
  const match = PRICE_LABELLED.exec(text) ?? PRICE_WITH_CURRENCY.exec(text);
  return match ? moneyValue(match[1]) : null;
}

/* --------------------------------------------------------------- the name */

export function titleCase(text) {
  const t = String(text ?? '').trim();
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (!letters || letters !== letters.toUpperCase()) return t; // already mixed case: keep it as printed
  return t.toLowerCase().replace(/(^|[\s\-(/])([a-z])/g, (_, before, ch) => before + ch.toUpperCase());
}

const NAME_STOP = /\b(?:batch|b\.?\s?no|lot|mfg|mfd|exp|expiry|date|price|mrp|rs|pkr|manufactured|marketed|distributed|made|each|contains?|composition|store|keep|protect|dosage|directions?|warnings?|rx|schedule|usp|bp|ip|ltd|limited|pvt|private|pharma|pharmaceuticals?|laborator(?:y|ies)|children|doctor|physician|prescription|reg|registration|net|pack|strips?|blister|tel|www|only|use|reach|light|moisture|below|above|temperature|degrees?)\b/i;
// Address lines are printed in large letters on some packs but are never the brand: a country, a big city or "made in".
const NAME_PLACE = /\b(?:pakistan|karachi|lahore|islamabad|rawalpindi|peshawar|quetta|faisalabad|multan|sialkot|hyderabad|india|china|uk|u\.?s\.?a|germany|switzerland|england|made\s+in|product\s+of|country|city|sindh|punjab|khyber|balochistan|kpk)\b/i;
const NAME_STRENGTH = /\b\d+(?:\.\d+)?\s*(?:mg|mcg|µg|ug|g|iu|ml|%)(?:\s*\/\s*\d+(?:\.\d+)?\s*(?:ml|mg|g))?/gi;
const NAME_FORM = /\b(?:film[-\s]?coated|sugar[-\s]?coated|enteric[-\s]?coated|tablets?|tabs?|capsules?|caps|syrup|suspension|elixir|injection|inj|ampoules?|vials?|cream|ointment|gel|drops?|oral|solution)\b/gi;

/**
 * The brand is normally the biggest readable line on the front of the pack.
 * lines: [{ text, height, confidence }] from the text reader. Returns a name or null.
 */
export function nameFromLines(lines) {
  let best = null;
  for (const line of lines ?? []) {
    if ((line.confidence ?? 0) < 55) continue;
    const stripped = String(line.text ?? '').replace(NAME_STRENGTH, ' ').replace(NAME_FORM, ' ').replace(/[^A-Za-z0-9\-&' ]/g, ' ').replace(/\s+/g, ' ').trim();
    const letters = (stripped.match(/[A-Za-z]/g) ?? []).length;
    if (letters < 3 || stripped.length > 40 || letters / stripped.replace(/ /g, '').length < 0.75) continue;
    if (stripped.split(' ').length > 4 || NAME_STOP.test(stripped) || NAME_PLACE.test(stripped)) continue;
    const height = line.height ?? 0;
    if (!best || height > best.height) best = { text: stripped, height };
  }
  return best ? titleCase(best.text) : null;
}

/**
 * Looks through the text the reader found on a pack.
 * Returns only what it could find: { batchNumber, expiryDate, manufactureDate, strength, dosageForm,
 * genericName, manufacturer, printedPrice }. The medicine name needs the position of the text, see nameFromLines.
 */
export function parsePackText(text) {
  const clean = String(text ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const found = {
    batchNumber: batchFrom(clean),
    expiryDate: dateAfterLabel(clean, EXPIRY_LABEL),
    manufactureDate: dateAfterLabel(clean, MANUFACTURE_LABEL),
    strength: strengthFrom(clean),
    dosageForm: dosageFormFrom(clean),
    genericName: genericFrom(clean),
    manufacturer: manufacturerFrom(clean),
    printedPrice: printedPriceFrom(clean),
  };
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value));
}
