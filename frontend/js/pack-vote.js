// Live reading of a pack looks at many camera pictures, and the text reader makes a different small mistake in
// each. This collects what every picture said and lets the pictures VOTE: a value seen in several pictures wins
// over a one-off misreading. Pure functions and classes only (no browser), so they are easy to test.
import { nameFromLines, parsePackText } from './pack-text.js';

export const FIELDS = ['name', 'genericName', 'strength', 'manufacturer', 'batchNumber', 'expiryDate', 'manufactureDate', 'dosageForm', 'printedPrice'];
/** What must be read before reading stops by itself. */
export const NEEDED_FOR_NEW = ['name', 'batchNumber', 'expiryDate'];
export const NEEDED_FOR_STOCK = ['batchNumber', 'expiryDate'];

export const FIELD_LABEL = {
  name: 'Medicine name', genericName: 'Generic name', strength: 'Strength', manufacturer: 'Manufacturer',
  batchNumber: 'Batch number', expiryDate: 'Expiry date', manufactureDate: 'Manufacture date', dosageForm: 'Dosage form', printedPrice: 'Printed price',
};

// Letters and digits that look alike in print: a batch number differing only by these is the same batch.
const LOOKALIKE = [['0', 'O'], ['0', 'D'], ['1', 'I'], ['1', 'L'], ['5', 'S'], ['8', 'B'], ['2', 'Z']];
const confusable = (a, b) => a === b || LOOKALIKE.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

/** True when two batch numbers have the same length and differ only in look-alike characters. */
export function sameBatch(a, b) {
  if (a.length !== b.length) return false;
  let differences = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (!confusable(a[i], b[i])) return false;
    differences++;
  }
  return differences <= 1;
}

const keyOf = (field, value) => {
  const text = String(value);
  if (field === 'batchNumber') return text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
};

export class PackVotes {
  constructor() {
    this.frames = 0;
    this.votes = new Map(); // field -> Map(key -> { value, count, last })
  }

  /** One picture's reading: { text, lines }. Returns what that picture alone contained. */
  add({ text = '', lines = [] } = {}) {
    this.frames++;
    const found = parsePackText(text);
    const name = nameFromLines(lines);
    if (name) found.name = name;
    for (const [field, value] of Object.entries(found)) this.#vote(field, value);
    return found;
  }

  #vote(field, value) {
    if (!FIELDS.includes(field) || value === undefined || value === null || value === '') return;
    if (!this.votes.has(field)) this.votes.set(field, new Map());
    const table = this.votes.get(field);
    let key = keyOf(field, value);
    if (field === 'batchNumber' && !table.has(key)) {
      const near = [...table.keys()].find((existing) => sameBatch(existing, key));
      if (near) key = near; // a one-character misreading counts for the batch already seen
    }
    const entry = table.get(key) ?? { value, count: 0, last: 0 };
    entry.count++;
    entry.last = this.frames;
    table.set(key, entry);
  }

  /** The value with the most votes ({ value, votes }), or null. A tie goes to the more recent. */
  leader(field) {
    const table = this.votes.get(field);
    if (!table) return null;
    let best = null;
    for (const entry of table.values()) if (!best || entry.count > best.count || (entry.count === best.count && entry.last > best.last)) best = entry;
    return best ? { value: best.value, votes: best.count } : null;
  }

  /** A field counts as confirmed when at least `min` pictures agree on it. */
  confirmed(field, min = 2) {
    return (this.leader(field)?.votes ?? 0) >= min;
  }

  allConfirmed(fields, min = 2) {
    return fields.every((field) => this.confirmed(field, min));
  }

  /** Every field that has been seen at all: { field: value }. */
  values() {
    const out = {};
    for (const field of FIELDS) {
      const leader = this.leader(field);
      if (leader) out[field] = leader.value;
    }
    return out;
  }

  missing(fields) {
    return fields.filter((field) => !this.leader(field));
  }
}

/* ------------------------------------------------------- picture quality */

/**
 * Looks at one camera picture (RGBA pixels, already shrunk) and says if it is worth reading.
 * Returns { brightness (0-255), contrast (spread of brightness), sharpness, glare (share of blown-out pixels),
 * problem: null | 'empty' | 'dark' | 'blurry' }.
 * `sharpness` is the strength of small-scale detail RELATIVE to the contrast, so a dim picture that is in focus
 * is not mistaken for a blurry one (the text reader copes well with dim pictures, but not with blurry ones).
 * A bright, glaring or dim picture is NOT thrown away here: the text reader gets to try it, and the advice
 * ("too dark", "glare") is given only when nothing could be read from it (see classifyFrame).
 */
export function measureFrame(rgba, width, height) {
  const n = width * height;
  const gray = new Float32Array(n);
  let sum = 0;
  let blown = 0;
  for (let i = 0, p = 0; p < n; i += 4, p++) {
    const g = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    gray[p] = g;
    sum += g;
    if (g >= 253) blown++;
  }
  const brightness = sum / n;
  let variance = 0;
  for (let p = 0; p < n; p++) variance += (gray[p] - brightness) ** 2;
  const contrast = Math.sqrt(variance / n);

  // Detail strength: variance of the Laplacian, divided by the picture's own variance.
  let lapSum = 0;
  let lapSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      const lap = 4 * gray[p] - gray[p - 1] - gray[p + 1] - gray[p - width] - gray[p + width];
      lapSum += lap;
      lapSq += lap * lap;
      count++;
    }
  }
  const lapVariance = count ? lapSq / count - (lapSum / count) ** 2 : 0;
  const sharpness = contrast > 1 ? lapVariance / (contrast * contrast) : 0;
  const glare = blown / n;

  let problem = null;
  if (brightness < QUALITY.minBrightness) problem = 'dark'; // practically black: a dark room or a covered lens
  else if (contrast < QUALITY.minContrast) problem = 'empty'; // a plain surface: nothing to read
  else if (sharpness < QUALITY.minSharpness) problem = 'blurry';
  return { brightness, contrast, sharpness, glare, problem };
}

/** Calibrated on test pictures with growing blur: from 0.28 (reads everything) to 0.07 (reads one word) to 0.01 (nothing). */
export const QUALITY = { minBrightness: 20, minContrast: 4, minSharpness: 0.1, dimBrightness: 70, glareShare: 0.08 };

/**
 * What kind of picture was this, once the text reader has had its try? `quality` is from measureFrame.
 * `useful` is true when the text reader found real text in it.
 * Returns 'ok' | 'empty' | 'dark' | 'blurry' | 'glare' | 'unclear'.
 */
export function classifyFrame(quality, useful) {
  if (useful) return 'ok';
  if (quality.problem) return quality.problem;
  if (quality.brightness < QUALITY.dimBrightness) return 'dark';
  if (quality.glare > QUALITY.glareShare) return 'glare';
  return 'unclear';
}

/* ------------------------------------------------------------- the advice */

/**
 * Plain advice for the person holding the pack.
 * state: { elapsedMs, ocrFrames, recent: ['ok'|'dark'|'glare'|'blurry'|'empty', ...], lineCount (in the last read),
 *          found: number of fields found so far, missing: [field names still needed] }
 */
export function adviceFor({ elapsedMs = 0, ocrFrames = 0, recent = [], lineCount = 0, found = 0, missing = [] } = {}) {
  const last = recent.slice(-6);
  const bad = (kind) => last.filter((q) => q === kind).length >= 3;
  if (bad('dark')) return { kind: 'problem', text: 'It is too dark (or the camera is covered). Add more light, or switch on the camera light.' };
  if (bad('glare')) return { kind: 'problem', text: 'There is glare on the pack. Tilt it slightly so the light does not reflect into the camera.' };
  if (bad('blurry')) return { kind: 'problem', text: 'The picture is blurry. Hold the pack still, and move it a little further away so the camera can focus.' };
  if (bad('empty') && elapsedMs > 3000) return { kind: 'problem', text: 'The camera cannot see the pack. Hold the printed side of the pack in front of it.' };
  if (ocrFrames >= 2 && lineCount < 2 && found === 0 && elapsedMs > 6000) return { kind: 'problem', text: 'No printed text can be seen. Show the printed side of the pack, close enough that the text fills most of the picture.' };
  if (ocrFrames >= 3 && found === 0 && elapsedMs > 10000) return { kind: 'problem', text: 'The text is unclear. Move the pack a little closer, keep it flat and still, and make sure it is well lit.' };
  if (found > 0 && missing.length && elapsedMs > 8000) return { kind: 'hint', text: `Still looking for: ${missing.join(', ')}. Turn the pack to the side where they are printed.` };
  return { kind: 'info', text: 'Reading the pack… hold the printed side steady in front of the camera.' };
}
