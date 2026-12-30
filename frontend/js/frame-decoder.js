// The barcode / QR decoder for one camera picture. No browser needed: it works on plain pixel arrays, so it can be
// tested and measured on its own (see the README). scanner.js owns the camera and the timing; this file owns
// "what is in this picture?".

/**
 * The picture as one gray value per pixel, with the helpers that make a hard picture easier to read.
 * Buffers are reused from one picture to the next so the scanner does not create garbage 15 times a second.
 */
const SHARPEN_CORING = 8;
const SHARPEN_RADIUS = 3;
const SHARPEN_GAIN = 3;
const THUMB_W = 32;
const THUMB_H = 18;

export class Gray {
  constructor() {
    this.w = 0;
    this.h = 0;
    this.raw = new Uint8ClampedArray(0);
    this.one = new Uint8ClampedArray(0);
    this.two = new Uint8ClampedArray(0);
    this.sums = new Uint32Array(0);
    this.lo = 0;
    this.hi = 255;
    this.mean = 0;
    this.edgeMean = 0;
    this.unevenness = 0;
    this.saturated = 0;
    this.thumb = new Uint8Array(THUMB_W * THUMB_H);
  }

  /** Takes an ImageData (RGBA) and measures how much contrast the picture has (1st to 99th percentile). */
  load({ data, width, height }) {
    const size = width * height;
    if (size !== this.raw.length) {
      this.raw = new Uint8ClampedArray(size);
      this.one = new Uint8ClampedArray(size);
      this.two = new Uint8ClampedArray(size);
      this.sums = new Uint32Array((width + 1) * (height + 1));
    }
    this.w = width;
    this.h = height;
    const gray = this.raw;
    const histogram = new Uint32Array(256);
    for (let i = 0, j = 0; j < size; i += 4, j++) {
      const value = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      gray[j] = value;
      if ((j & 3) === 0) histogram[value]++;
    }
    this.#measure();
    const total = Math.ceil(size / 4);
    let seen = 0;
    this.lo = 0;
    for (let v = 0; v < 256; v++) {
      seen += histogram[v];
      if (seen >= total * 0.01) { this.lo = v; break; }
    }
    seen = 0;
    this.hi = 255;
    for (let v = 255; v >= 0; v--) {
      seen += histogram[v];
      if (seen >= total * 0.01) { this.hi = v; break; }
    }
  }

  get contrast() {
    return this.hi - this.lo;
  }

  /** Edge strength relative to the contrast: high for a sharp picture, low for an out-of-focus one. */
  get sharpness() {
    return this.contrast > 0 ? this.edgeMean / this.contrast : 0;
  }

  /**
   * Cheap measurements on a sample of the picture: the average brightness, how sharp the edges are (1 = a
   * hard black/white edge, about 0.1 or less = out of focus) and a tiny copy used to tell whether the picture changed.
   */
  #measure() {
    const { w, h, raw } = this;
    let sum = 0;
    let edge = 0;
    let n = 0;
    let bright = 0;
    const stepY = Math.max(1, h >> 6);
    for (let y = 2; y < h - 2; y += stepY) {
      const o = y * w;
      for (let x = 2; x < w - 2; x += 3) {
        const v = raw[o + x];
        sum += v;
        if (v >= 250) bright++;
        edge += Math.abs(raw[o + x + 2] - raw[o + x - 2]);
        n++;
      }
    }
    this.mean = n ? sum / n : 0;
    this.saturated = n ? bright / n : 0;
    const quarter = [0, 0, 0, 0];
    const count = [0, 0, 0, 0];
    for (let y = 0; y < h; y += 8) {
      for (let x = 0; x < w; x += 8) {
        const k = (y < h / 2 ? 0 : 2) + (x < w / 2 ? 0 : 1);
        quarter[k] += raw[y * w + x];
        count[k]++;
      }
    }
    const means = quarter.map((total, k) => (count[k] ? total / count[k] : 0));
    this.unevenness = Math.max(...means) - Math.min(...means);
    // The sharpest quarter of the sample says more than the average: most of a pack is blank paper.
    this.edgeMean = n ? edge / n : 0;
    const cell = Math.max(1, Math.floor(w / THUMB_W));
    const cellH = Math.max(1, Math.floor(h / THUMB_H));
    for (let ty = 0; ty < THUMB_H; ty++) {
      for (let tx = 0; tx < THUMB_W; tx++) {
        let acc = 0;
        let count = 0;
        for (let y = ty * cellH; y < Math.min(h, (ty + 1) * cellH); y += 2) {
          for (let x = tx * cell; x < Math.min(w, (tx + 1) * cell); x += 2) {
            acc += raw[y * w + x];
            count++;
          }
        }
        this.thumb[ty * THUMB_W + tx] = count ? acc / count : 0;
      }
    }
  }

  /** The picture after the given steps. [] is the picture as it is. The result is only valid until the next call. */
  view(steps) {
    let w = this.w;
    let h = this.h;
    if (steps.length === 0) return { data: this.raw, w, h };
    let cur = this.one;
    let other = this.two;
    cur.set(this.raw);
    const swap = () => { [cur, other] = [other, cur]; };

    for (const step of steps) {
      if (step === 'stretch') {
        // Dim light: spread the few gray levels that are used over the whole range.
        const range = this.hi - this.lo;
        if (range > 8) {
          const k = 255 / range;
          const lo = this.lo;
          for (let j = 0; j < cur.length; j++) cur[j] = (cur[j] - lo) * k;
        }
      } else if (step === 'smooth') {
        // Noise (dim light makes the camera grainy): a light [1 2 1] blur across and down.
        for (let y = 0; y < h; y++) {
          const o = y * w;
          other[o] = cur[o];
          other[o + w - 1] = cur[o + w - 1];
          for (let x = 1; x < w - 1; x++) other[o + x] = (cur[o + x - 1] + 2 * cur[o + x] + cur[o + x + 1]) >> 2;
        }
        for (let y = 1; y < h - 1; y++) {
          const o = y * w;
          for (let x = 0; x < w; x++) cur[o + x] = (other[o - w + x] + 2 * other[o + x] + other[o + w + x]) >> 2;
        }
      } else if (step === 'flat') {
        // Glare, or one side lit more than the other: subtract the local average brightness.
        const radius = Math.max(8, Math.round(w / 12));
        const stride = w + 1;
        const sums = this.sums;
        for (let x = 0; x <= w; x++) sums[x] = 0;
        for (let y = 0; y < h; y++) {
          let row = 0;
          sums[(y + 1) * stride] = 0;
          for (let x = 0; x < w; x++) {
            row += cur[y * w + x];
            sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
          }
        }
        for (let y = 0; y < h; y++) {
          const y0 = Math.max(0, y - radius);
          const y1 = Math.min(h, y + radius + 1);
          for (let x = 0; x < w; x++) {
            const x0 = Math.max(0, x - radius);
            const x1 = Math.min(w, x + radius + 1);
            const sum = sums[y1 * stride + x1] - sums[y0 * stride + x1] - sums[y1 * stride + x0] + sums[y0 * stride + x0];
            other[y * w + x] = 128 + (cur[y * w + x] - sum / ((x1 - x0) * (y1 - y0))) * 3;
          }
        }
        swap();
      } else if (step === 'half') {
        // Blurry or very small: look at the picture at half size, where the blur is only half as wide.
        const nw = w >> 1;
        const nh = h >> 1;
        for (let y = 0; y < nh; y++) {
          const o = y * 2 * w;
          for (let x = 0; x < nw; x++) {
            const i = o + x * 2;
            other[y * nw + x] = (cur[i] + cur[i + 1] + cur[i + w] + cur[i + w + 1]) >> 2;
          }
        }
        swap();
        w = nw;
        h = nh;
      } else if (step === 'third') {
        const nw = Math.floor(w / 3);
        const nh = Math.floor(h / 3);
        for (let y = 0; y < nh; y++) {
          const o = y * 3 * w;
          for (let x = 0; x < nw; x++) {
            const i = o + x * 3;
            other[y * nw + x] = (cur[i] + cur[i + 1] + cur[i + 2] + cur[i + w] + cur[i + w + 1] + cur[i + w + 2] + cur[i + 2 * w] + cur[i + 2 * w + 1] + cur[i + 2 * w + 2]) / 9;
          }
        }
        swap();
        w = nw;
        h = nh;
      } else if (step === 'sharpen') {
        // Slightly out of focus: add back the difference between the picture and a wider blurred copy (unsharp mask along
        // the rows, where the bars are). Only clear edges are strengthened: small differences are noise or paper grain and
        // would otherwise be amplified into fake bars.
        const radius = SHARPEN_RADIUS;
        for (let y = 0; y < h; y++) {
          const o = y * w;
          let sum = 0;
          for (let x = 0; x <= radius && x < w; x++) sum += cur[o + x];
          for (let x = 0; x < w; x++) {
            const lo = Math.max(0, x - radius);
            const hi = Math.min(w - 1, x + radius);
            if (x > 0) {
              if (x + radius < w) sum += cur[o + x + radius];
              if (x - radius - 1 >= 0) sum -= cur[o + x - radius - 1];
            }
            const difference = cur[o + x] - sum / (hi - lo + 1);
            other[o + x] = Math.abs(difference) < SHARPEN_CORING ? cur[o + x] : cur[o + x] + SHARPEN_GAIN * difference;
          }
        }
        swap();
      } else if (step === 'rotate') {
        // A barcode lying on its side: turn the picture a quarter turn.
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) other[x * h + (h - 1 - y)] = cur[y * w + x];
        swap();
        [w, h] = [h, w];
      }
    }
    return { data: cur, w, h };
  }
}

/* ------------------------------------------------------------------------------------ the decoder */

export const NOT_FOUND = new Set(['NotFoundException', 'ChecksumException', 'FormatException']);

/**
 * What is tried on every picture: the two cheap plain reads. A picture that holds a clear code is read by one of these
 * in a few milliseconds.
 */
const BASIC = [
  { readers: ['oneD'], steps: [], name: 'plain-1d' },
  { readers: ['twoD'], steps: [], name: 'plain-2d' },
];

/**
 * Extra help for hard pictures. Only ONE of these is tried per picture, in turn, so a picture with no code in it
 * (a pack, a shelf) never costs more than a few reads, and the main thread is never blocked for long. `when` skips
 * one that cannot help this picture.
 */
export const EXTRAS = [
  { readers: ['oneD'], steps: ['rotate'], name: 'sideways' }, // a code lying on its side
  { readers: ['oneD', 'twoD'], steps: ['sharpen'], when: (gray) => gray.contrast >= 100, name: 'sharpen' }, // a little out of focus
  { readers: ['oneD', 'twoD'], steps: ['half'], name: 'half' }, // more out of focus, or a very small code
  { readers: ['oneD', 'twoD'], steps: ['stretch', 'smooth'], when: (gray) => gray.contrast < 120, name: 'dim' },
  { readers: ['oneD', 'twoD'], steps: ['flat'], name: 'flat' }, // glare, or one side in shadow
];

/** A second, different way of reading the same picture, used to check a read that needed help (see verify()). */
const CHECKS = [
  { readers: ['oneD'], steps: ['half'], name: 'check-half' },
  { readers: ['oneD'], steps: ['smooth'], name: 'check-smooth' },
  { readers: ['oneD'], steps: ['stretch', 'half'], when: (gray) => gray.contrast < 120, name: 'check-dim-half' }, // a dim picture needs its brightness stretched in the check too
];
export const ATTEMPTS = [...BASIC, ...EXTRAS];

// A picture with less contrast than this (glare, a faded print, a dim room) can produce a wrong read that still passes the check digit,
// so even a plain read from it must be seen twice.
const WASHED_BELOW = 190;
const WARM_PICTURES = 8; // right after something new comes into view, hard pictures get several kinds of help in the very first picture
const WARM_BUDGET_MS = 80;
const BUDGET_MS = 15; // after the first extra, more are tried in the same picture only while the picture has cost less than this
const COLD_AFTER = 14; // after this many pictures in a row with nothing read, extras are tried less often
const COLD_EVERY = 3;
const NEW_SCENE = 12; // a difference this big means something new came into view
const CHANGED = 1.5; // average difference (0-255) between two pictures' small copies that counts as "a different picture"
const REPEAT_EVERY = 4; // a picture that looks the same as the last one is still read every this many pictures

/** Reads one picture at a time with the ZXing library (passed in, so this file never loads anything itself). */
export class FrameDecoder {
  constructor(ZXing, attempts = null) {
    this.ZXing = ZXing;
    this.attempts = attempts;
    this.turn = 0;
    this.repeats = 0;
    this.lastThumb = null;
    this.triedSinceChange = 0;
    this.misses = 0;
    this.lastDiff = 0;
    this.changes = 0; // how many different pictures have been seen
    this.cueTried = false;
    const { BarcodeFormat } = ZXing;
    const make = (formats) => {
      // No TRY_HARDER here: reading many more rows also finds many more patterns that only look like a code
      // (text, shadows), and a wrong number is worse than a slow one.
      const hints = new Map();
      hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, formats);
      const reader = new ZXing.MultiFormatReader();
      reader.setHints(hints);
      return reader;
    };
    this.readers = {
      oneD: make([BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF]),
      twoD: make([BarcodeFormat.DATA_MATRIX, BarcodeFormat.QR_CODE]),
    };
    this.weakFormats = new Set([BarcodeFormat.ITF, BarcodeFormat.CODE_39]);
    this.twoDFormats = new Set([BarcodeFormat.QR_CODE, BarcodeFormat.DATA_MATRIX]);
    this.gray = new Gray();
    this.stats = { decodes: 0, skipped: 0, repeated: 0, errors: 0, lastError: null };
  }

  decodeWith(reader, view) {
    try {
      const source = new this.ZXing.RGBLuminanceSource(view.data, view.w, view.h);
      const result = reader.decodeWithState(new this.ZXing.BinaryBitmap(new this.ZXing.HybridBinarizer(source)));
      return { text: result.getText(), format: result.getBarcodeFormat() };
    } catch (error) {
      // "Nothing readable in this picture" is the normal answer. The minified library renames its error
      // classes, so the kind is asked with getKind() instead of reading the name.
      const kind = error?.getKind?.() ?? error?.name;
      if (!NOT_FOUND.has(kind)) {
        this.stats.errors++;
        this.stats.lastError = String(error?.message ?? error);
      }
      return null;
    }
  }

  /** True when nothing has been read for a long time: the scanner may then look less often. */
  get cold() {
    return this.misses > COLD_AFTER;
  }

  /**
   * Should this read be seen a second time before it counts? A wrong read is worse than a slow one (it would look up
   * or save the wrong medicine), so a read is trusted at once only when it is solid: a 2D code (they carry their own
   * error correction), or a long, check-digit-protected 1D code (EAN-13, UPC-A, a longer Code 128) from an unprocessed
   * picture. Everything else (short codes, codes with no real check digit, anything read only after the picture was
   * brightened, flattened or shrunk, or read from a washed-out picture) must be read twice.
   */
  needsConfirmation(read) {
    if (!read) return false;
    if (read.twoD) return false;
    if (read.verified) return false;
    if (read.weak) return true;
    if (read.enhanced || read.retouched || read.washed) return true;
    const { BarcodeFormat } = this.ZXing;
    if (read.format === BarcodeFormat.EAN_13 || read.format === BarcodeFormat.UPC_A) return false;
    if (read.format === BarcodeFormat.CODE_128) return read.text.length < 8;
    return true; // EAN-8, UPC-E
  }

  /**
   * Is this read a real second look at an earlier one? The same text again counts only if it came by another route
   * (a different kind of picture clean-up) or from a picture that is not the same as before: a pattern in the print that fools one
   * kind of help in one picture would fool it again in the very same picture.
   */
  confirms(earlier, read) {
    if (!earlier || !read || earlier.text !== read.text) return false;
    if (!read.attempt || !earlier.attempt) return true; // a read from the browser's own detector
    if (!read.enhanced && !earlier.enhanced) return true; // untouched pictures: the same text again is fine
    return read.route !== earlier.route || read.change !== earlier.change;
  }

  /**
   * A read that needed help (a brightened, flattened or sharpened picture), or that came from a washed-out one, is checked at once by reading the same
   * picture another way. Two different routes finding the same text is strong evidence; a fake code that only appears
   * in one kind of clean-up is not found by the other. Without this the read would have to wait for later pictures.
   */
  #verify(gray, read, run) {
    if (read.twoD || !(read.enhanced || read.retouched || read.washed)) return read;
    for (const check of CHECKS) {
      if (check.when && !check.when(gray)) continue;
      const again = run(check);
      if (again && again.text === read.text) {
        read.verified = true;
        break;
      }
    }
    return read;
  }

  /** Has the picture changed since the last one that was read? (A held-still camera sees the same thing again and again.) */
  #changed() {
    const now = this.gray.thumb;
    const before = this.lastThumb;
    if (!before) {
      this.lastThumb = new Uint8Array(now);
      return true;
    }
    let diff = 0;
    for (let i = 0; i < now.length; i++) diff += Math.abs(now[i] - before[i]);
    this.lastThumb.set(now);
    const average = diff / now.length;
    this.lastDiff = average;
    if (average > CHANGED) this.changes++;
    return average > CHANGED;
  }

  /**
   * image: ImageData-like { data (RGBA), width, height }. Returns { text, format, weak, twoD, attempt } or null.
   * `attempts` (for tests) replaces the built-in plan with a fixed list that is tried in full on every picture.
   */
  decode(image, { only2D = false } = {}) {
    const gray = this.gray;
    gray.load(image);
    if (gray.contrast < 8) {
      this.stats.skipped++; // a covered lens or a blank wall: nothing to read
      return null;
    }
    const started = performance.now();
    const run = (attempt) => {
      const readers = only2D ? attempt.readers.filter((name) => name === 'twoD') : attempt.readers;
      if (!readers.length) return null;
      const view = gray.view(attempt.steps);
      for (const name of readers) {
        this.stats.decodes++;
        const read = this.decodeWith(this.readers[name], view);
        if (read) return { ...read, attempt: attempt.name, route: attempt.steps.filter((step) => step === 'stretch' || step === 'smooth' || step === 'flat').join('+'), change: this.changes, enhanced: attempt.steps.some((step) => step === 'stretch' || step === 'smooth' || step === 'flat'), retouched: attempt.steps.includes('sharpen'), weak: this.weakFormats.has(read.format), twoD: this.twoDFormats.has(read.format), washed: gray.contrast < WASHED_BELOW };
      }
      return null;
    };
    if (this.attempts) {
      for (const attempt of this.attempts) {
        if (attempt.when && !attempt.when(gray)) continue;
        const read = run(attempt);
        if (read) return read;
      }
      return null;
    }
    const changed = this.#changed();
    if (changed) this.triedSinceChange = 0;
    if (this.lastDiff > NEW_SCENE) this.misses = 0; // something new came into view: look hard again
    this.misses++;
    const cold = this.misses > COLD_AFTER;
    // The very same picture again after a failed read: the plain reads would only repeat themselves, and once every
    // extra has been tried on it there is nothing new to learn (until it changes, or every few pictures anyway).
    const sameAgain = !changed;
    if (sameAgain && this.triedSinceChange >= EXTRAS.length && this.repeats < REPEAT_EVERY - 1) {
      this.repeats++;
      this.stats.repeated++;
      return null;
    }
    this.repeats = 0;
    if (!sameAgain || this.triedSinceChange === 0) {
      for (const attempt of BASIC) {
        const read = run(attempt);
        if (read) {
          this.misses = 0;
          return this.#verify(gray, read, run);
        }
      }
    }
    // Nothing has been read for a long time: keep watching with the plain reads, and give the extra help only now and then.
    if (cold && this.misses % COLD_EVERY !== 0) return null;
    // Extra help for hard pictures, one at a time, in turn: always one, more while the picture has been cheap to read.
    // A picture that is plainly dim or lit unevenly starts with the extra made for that.
    const cue = gray.contrast < 110 ? 'dim' : gray.unevenness > 40 ? 'flat' : null;
    if (cue && !this.cueTried) this.turn = EXTRAS.findIndex((e) => e.name === cue);
    this.cueTried = Boolean(cue);
    for (let i = 0, tried = 0; i < EXTRAS.length; i++) {
      const extra = EXTRAS[this.turn];
      this.turn = (this.turn + 1) % EXTRAS.length;
      if (extra.when && !extra.when(gray)) continue;
      this.triedSinceChange++;
      tried++;
      const read = run(extra);
      if (read) {
        this.misses = 0;
        return this.#verify(gray, read, run);
      }
      if (cold || performance.now() - started > (this.misses <= WARM_PICTURES ? WARM_BUDGET_MS : BUDGET_MS)) break;
    }
    return null;
  }
}
