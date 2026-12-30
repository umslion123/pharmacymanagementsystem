// Works out what a scanned code (barcode, QR code, Data Matrix) actually is, and takes medicine details out of it.
// A QR code can hold anything: a GS1 string, a web link, JSON, "Name: ... Batch: ..." text, a Wi-Fi password.
// So nothing here trusts the content: every value is cleaned and checked, a link is only READ (never opened or
// fetched), and a code that is not about medicine is reported as such and ignored.
// Pure functions only (no browser, no server).
import { dosageFormFrom, gtinToBarcode, parseDateText, parseGs1, strengthFrom, titleCase } from './pack-text.js';

const MAX_TEXT = 4000; // a longer code is not a medicine label
const MAX_JSON_DEPTH = 3;

/** Which label means which field. Labels are compared in lower case, with only letters and digits kept. */
const ALIASES = {
  name: ['name', 'medicine', 'medicinename', 'drug', 'drugname', 'product', 'productname', 'brand', 'brandname', 'tradename', 'item', 'itemname'],
  genericName: ['generic', 'genericname', 'activeingredient', 'ingredient', 'ingredients', 'inn', 'composition', 'salt'],
  manufacturer: ['manufacturer', 'manufacturedby', 'mfr', 'mfgby', 'mfdby', 'maker', 'company', 'marketedby', 'marketer', 'mah'],
  strength: ['strength', 'potency'],
  dosageForm: ['form', 'dosageform'],
  batchNumber: ['batch', 'batchno', 'batchnumber', 'lot', 'lotno', 'lotnumber', 'bno', 'bn'],
  expiryDate: ['exp', 'expiry', 'expirydate', 'expdate', 'expiration', 'expirationdate', 'useby', 'bestbefore'],
  manufactureDate: ['mfg', 'mfgdate', 'mfd', 'mfddate', 'manufacturedate', 'manufacturingdate', 'dom', 'productiondate'],
  printedPrice: ['mrp', 'price', 'retailprice', 'rrp'],
  barcode: ['gtin', 'barcode', 'ean', 'upc', 'ean13', 'gs1'],
};
const FIELD_OF = new Map(Object.entries(ALIASES).flatMap(([field, names]) => names.map((n) => [n, field])));
// GS1 application identifiers, as used in GS1 Digital Link addresses and in "(01)...(17)..." text.
const AI_FIELD = { 1: 'barcode', 10: 'batchNumber', 11: 'manufactureDate', 15: 'expiryDate', 17: 'expiryDate' };

export const FIELD_NAMES = {
  name: 'medicine name', genericName: 'generic name', manufacturer: 'manufacturer', strength: 'strength', dosageForm: 'dosage form',
  batchNumber: 'batch number', expiryDate: 'expiry date', manufactureDate: 'manufacture date', printedPrice: 'printed price', barcode: 'barcode',
};

const NOT_MEDICINE_START = /^(BEGIN:V|WIFI:|mailto:|tel:|sms:|smsto:|geo:|MATMSG:|MECARD:|BEGIN:)/i;

const squash = (text) => String(text ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
const labelKey = (label) => String(label ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function plainDate(value) {
  const text = squash(value);
  if (/^\d{8}$/.test(text)) return parseDateText(`${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`); // 20290228
  if (/^\d{6}$/.test(text)) return parseDateText(`${text.slice(4, 6)}/${text.slice(2, 4)}/20${text.slice(0, 2)}`); // GS1 style YYMMDD
  const ym = /^(\d{4})[/.-](\d{1,2})$/.exec(text); // 2029-02: the whole month
  if (ym) return parseDateText(`${ym[2]}/${ym[1]}`);
  return parseDateText(text);
}

/** One value, cleaned and checked for its field. Returns { value } or { reason }. */
export function cleanField(field, raw, today = new Date()) {
  const text = squash(raw);
  if (!text) return { reason: 'empty' };
  switch (field) {
    case 'name':
    case 'genericName':
    case 'manufacturer': {
      if (text.length > 150) return { reason: 'too long' };
      if (!/[A-Za-z\u0600-\u06ff]/.test(text)) return { reason: 'no letters' };
      return { value: field === 'name' ? titleCase(text) : text };
    }
    case 'strength': {
      const found = strengthFrom(text);
      if (found) return { value: found };
      return /^[\d.,]+\s?[A-Za-z%\u00b5]{1,12}(\s?\/\s?[\d.,]*\s?[A-Za-z]{1,6})?$/.test(text) && text.length <= 50 ? { value: text } : { reason: 'not a strength' };
    }
    case 'dosageForm': {
      const found = dosageFormFrom(text);
      return found ? { value: found } : { reason: 'unknown form' };
    }
    case 'batchNumber': {
      const batch = text.toUpperCase();
      return /^[A-Z0-9][A-Z0-9 ./_-]{0,49}$/.test(batch) ? { value: batch } : { reason: 'not a batch number' };
    }
    case 'expiryDate':
    case 'manufactureDate': {
      const iso = plainDate(text);
      if (!iso) return { reason: 'not a date' };
      const year = Number(iso.slice(0, 4));
      const thisYear = today.getFullYear();
      if (field === 'expiryDate' && (year < 2000 || year > thisYear + 30)) return { reason: 'implausible date' };
      if (field === 'manufactureDate' && (year < 1990 || year > thisYear + 1)) return { reason: 'implausible date' };
      return { value: iso };
    }
    case 'printedPrice': {
      if (/-\s*\d/.test(text)) return { reason: 'not a price' };
      const number = Number(text.replace(/[^\d.]/g, ''));
      return Number.isFinite(number) && number > 0 && number < 1_000_000 ? { value: number } : { reason: 'not a price' };
    }
    case 'barcode': {
      if (/^\d{8,14}$/.test(text)) return { value: gtinToBarcode(text) };
      return /^[A-Za-z0-9._-]{3,64}$/.test(text) ? { value: text } : { reason: 'not a barcode number' };
    }
    default:
      return { reason: 'unknown field' };
  }
}

/** Puts raw { label: value } pairs through the aliases and the checks. */
function fromPairs(pairs, details, rejected) {
  for (const [label, raw] of pairs) {
    const key = labelKey(label);
    const field = FIELD_OF.get(key) ?? (/^\d{2}$/.test(key) ? AI_FIELD[Number(key)] : null);
    if (!field || details[field] !== undefined || typeof raw === 'object') continue; // the first value for a field wins
    const clean = cleanField(field, raw);
    if (clean.reason) rejected.push({ field, reason: clean.reason });
    else details[field] = clean.value;
  }
}

function flattenJson(value, depth = 0, out = []) {
  if (!value || typeof value !== 'object' || depth > MAX_JSON_DEPTH) return out;
  for (const [key, item] of Object.entries(value)) {
    if (item && typeof item === 'object') flattenJson(item, depth + 1, out);
    else if (item !== null && item !== undefined) out.push([key, String(item)]);
  }
  return out;
}

/** "Name: Panadol | Batch: GP2406 | Exp: 02/2029", one pair per line, or separated by ; | */
function labelledPairs(text) {
  let parts = text.split(/[\r\n|;]+/);
  if (parts.length === 1 && (text.match(/[:=]/g) ?? []).length > 1) parts = text.split(/,(?=\s*[A-Za-z][A-Za-z .#_/-]{0,30}\s*[:=])/);
  const pairs = [];
  for (const part of parts) {
    const m = /^\s*([A-Za-z0-9][A-Za-z0-9 .#_/-]{0,30}?)\s*[:=]\s*(.+?)\s*$/.exec(part);
    if (m) pairs.push([m[1], m[2]]);
  }
  return pairs;
}

/** A web address: the GS1 Digital Link pattern (/01/<gtin>/10/<batch>/17/<expiry>) and labelled query values. The page is never opened. */
function fromLink(url, details, rejected) {
  const segments = url.pathname.split('/').filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  const pairs = [];
  for (let i = 0; i + 1 < segments.length; i++) if (/^(01|10|11|15|17)$/.test(segments[i])) pairs.push([segments[i], segments[i + 1]]);
  for (const [key, value] of url.searchParams) pairs.push([key, value]);
  fromPairs(pairs, details, rejected);
}

/**
 * Says what a scanned text is.
 *   twoD: true when it came from a QR code or Data Matrix (a 1D barcode may hold any short text as a code).
 * Returns { kind, barcode, details, rejected, host, usable }
 *   kind: 'barcode' (just a number) | 'gs1' | 'medicine' (labelled details) | 'link' | 'other' | 'empty'
 *   barcode: the product number to look up in your own records, or null
 *   details: cleaned values { name, genericName, manufacturer, strength, dosageForm, batchNumber, expiryDate, manufactureDate, printedPrice }
 *   rejected: [{ field, reason }] values that were in the code but failed the checks and were left out
 *   host: for a link, its host name (for the message only)
 *   usable: true when the code gives a barcode or at least one detail
 */
export function classifyCode(raw, { twoD = false } = {}) {
  const result = { kind: 'other', barcode: null, details: {}, rejected: [], host: null, usable: false };
  const finish = () => {
    result.usable = Boolean(result.barcode || Object.keys(result.details).length);
    return result;
  };
  const text = String(raw ?? '').replace(/^\ufeff/, '').trim();
  if (!text) return { ...result, kind: 'empty' };
  if (text.length > MAX_TEXT) return result;

  // GS1 element string, for example (01)09506000134352(17)271231(10)AB123
  const gs1 = parseGs1(text);
  if (gs1) {
    const { gtin, ...rest } = gs1;
    result.kind = 'gs1';
    result.barcode = gtinToBarcode(gtin);
    result.details = rest;
    return finish();
  }

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^www\./i.test(text)) {
    let url = null;
    try {
      url = new URL(/^www\./i.test(text) ? `https://${text}` : text);
    } catch {
      return result;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return result; // javascript:, data:, file: ... are never medicine data
    result.host = url.hostname.slice(0, 60);
    result.kind = 'link';
    const found = {};
    fromLink(url, found, result.rejected);
    const { barcode, ...rest } = found;
    if (barcode || Object.keys(rest).length) {
      result.kind = 'gs1';
      result.barcode = barcode ?? null;
      result.details = rest;
    }
    return finish();
  }
  if (NOT_MEDICINE_START.test(text)) return result;

  // JSON such as {"name":"Panadol","batch":"GP2406","exp":"2029-02"}
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const found = {};
      fromPairs(flattenJson(JSON.parse(text)), found, result.rejected);
      const { barcode, ...rest } = found;
      if (barcode || Object.keys(rest).length) {
        result.kind = 'medicine';
        result.barcode = barcode ?? null;
        result.details = rest;
      }
    } catch {
      // not JSON: handled below as ordinary text
    }
    if (result.kind === 'medicine') return finish();
  }

  const pairs = labelledPairs(text);
  if (pairs.length) {
    const found = {};
    fromPairs(pairs, found, result.rejected);
    const { barcode, ...rest } = found;
    if (barcode || Object.keys(rest).length) {
      result.kind = 'medicine';
      result.barcode = barcode ?? null;
      result.details = rest;
      return finish();
    }
  }

  // A plain number or short code: a product barcode (a QR code may hold one too).
  const one = squash(text);
  if (/^\d{8,14}$/.test(one)) {
    result.kind = 'barcode';
    result.barcode = one;
    return finish();
  }
  if (!twoD && one.length <= 64 && /^[A-Za-z0-9._ \/+-]{1,64}$/.test(one)) {
    result.kind = 'barcode'; // a 1D barcode holding an in-house code: used as the code, as before
    result.barcode = one;
    return finish();
  }
  result.rejected = [];
  return result;
}

/** Plain words about what was found in a code, for the status line. */
export function describeCode(info) {
  const names = Object.keys(info.details).map((field) => FIELD_NAMES[field]);
  if (info.kind === 'link' && !info.usable) {
    return `That QR code is a web link${info.host ? ` (${info.host})` : ''}, not medicine data. It was not opened. Keep the barcode in view.`;
  }
  if (!info.usable) return 'That code has no medicine details, so it was ignored. Keep the barcode in view.';
  const skipped = info.rejected.length ? ` Left out because they did not look right: ${[...new Set(info.rejected.map((r) => FIELD_NAMES[r.field]))].join(', ')}.` : '';
  if (!names.length) return `Barcode ${info.barcode} read.${skipped}`;
  return `QR code read: ${names.join(', ')}${info.barcode ? ' and the barcode' : ''}.${skipped}`;
}
