// Barcode reading with ZXing (loaded from a CDN only when the scanner is used).
// Three ways in: the live camera, a photo of the pack, and (in the page) typing or a USB barcode reader.
//
// The live camera is tuned for speed and reliability:
//  - The camera is asked for a sharp picture (up to 1080p), continuous focus/exposure when the device has them,
//    and a torch button is offered when the device has a light.
//  - Only the area inside the on-screen frame is looked at, so other text or barcodes on the pack (or on the
//    shelf) cannot confuse the reader, and less has to be processed.
//  - Each picture is read the cheap way first (frame-decoder.js). Hard pictures (dim, glare, a little out of
//    focus, small, tilted or sideways codes) get one extra kind of help per picture, in turn. A picture that is
//    the same as the last one is not read again, a covered lens is skipped, and after a long time with nothing in
//    view the scanner only watches. It also paces itself so it never keeps a phone's processor busy.
//  - A reading that is not rock solid (a short code, a code with no real check digit, anything read only after the
//    picture was brightened or flattened) must be seen twice before it counts, so a wrong number is never
//    looked up or saved.
//  - It reports why it cannot see a code (too dark, glare) and nudges the camera: exposure and a fresh focus.
//  - When the browser has a built-in barcode detector it is tried first; ZXing is always the fallback.
//  - A code is reported once. Codes with no real check digit (ITF, Code 39) must be read twice before they count.
import { FrameDecoder, NOT_FOUND } from './frame-decoder.js';
import { scaleImage } from './image.js';

// Pinned version: the page always gets exactly the code that was tested.
const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';

const scripts = new Map();

/** Loads a <script> once. A failed load can be retried. */
export function loadScript(url) {
  if (!scripts.has(url)) {
    const promise = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = url;
      tag.async = true;
      tag.onload = resolve;
      tag.onerror = () => {
        scripts.delete(url);
        tag.remove();
        reject(new Error('Could not load the scanner. Check the internet connection and try again.'));
      };
      document.head.append(tag);
    });
    scripts.set(url, promise);
  }
  return scripts.get(url);
}

async function zxing() {
  await loadScript(ZXING_URL);
  if (!window.ZXing) throw new Error('Could not load the scanner. Check the internet connection and try again.');
  return window.ZXing;
}

/** Starts downloading the barcode library quietly, so the first press of Start camera has nothing to wait for. */
export function preloadScanner() {
  const go = () => zxing().catch(() => {}); // a failed download is simply tried again when the scanner is used
  if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 2000 });
  else setTimeout(go, 500);
}

/** Reader for photos: slower and more thorough, because there is only one picture to get right. */
function newReader(ZXing) {
  const { BarcodeFormat, DecodeHintType } = ZXing;
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.DATA_MATRIX, BarcodeFormat.QR_CODE,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new ZXing.BrowserMultiFormatReader(hints);
}

/** The camera needs https or localhost, and a browser that has one. */
export const cameraSupported = () => Boolean(navigator.mediaDevices?.getUserMedia) && window.isSecureContext;

export function cameraErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'The camera is blocked. Allow camera access for this site in the browser, then try again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is being used by another program. Close it and try again.';
    default:
      return error?.message || 'The camera could not be started.';
  }
}

/* ------------------------------------------------------------------------------------------ sound */

let audio = null;

/** Call from a click (browsers only allow sound after a tap) so the beep is ready when a code is read. */
export function primeBeep() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
  } catch {
    audio = null;
  }
}

/** A short scanner-style beep. Silent if sound is not available. */
export function beep() {
  try {
    if (!audio) return;
    if (audio.state === 'suspended') audio.resume();
    const now = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = 1760;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.12);
  } catch {
    // no sound: the status text and vibration still tell the person
  }
}

/* ------------------------------------------------------------------------------------ the decoder */

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'data_matrix', 'qr_code'];
const NATIVE_WEAK = new Set(['itf', 'code_39']);
const NATIVE_2D = new Set(['qr_code', 'data_matrix', 'pdf417', 'aztec']);
const IGNORE_REPEAT_MS = 4000; // a rejected code is announced again only after it has been out of view this long

const MIN_GAP_MS = 60; // never start a new picture sooner than this after the last one began
const BUSY_SHARE = 2; // ...and wait at least this many times as long as the last picture took (about one third busy)
const COLD_SHARE = 4; // ...and this many times when nothing has been in view for a long time (about one fifth busy)
const CONFIRM_MS = 1500; // a weak code must be read twice within this time
const SAFETY_MS = 250; // if the browser stops announcing new pictures, look anyway at this pace

/** Asks the browser for its own barcode detector. Null when it has none (or it fails to start). */
async function nativeDetector() {
  try {
    if (!('BarcodeDetector' in window)) return null;
    const supported = await window.BarcodeDetector.getSupportedFormats();
    const formats = NATIVE_FORMATS.filter((format) => supported.includes(format));
    return formats.length ? new window.BarcodeDetector({ formats }) : null;
  } catch {
    return null;
  }
}

/**
 * Where the barcode has to be, in the video's own pixels: the area inside the on-screen frame.
 * (The video fills its box with object-fit: cover, so part of the picture is cropped off on screen.)
 */
function scanRegion(video, frame) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  let x = vw * 0.2;
  let y = vh * 0.22;
  let w = vw * 0.6;
  let h = vh * 0.56;
  const box = video.getBoundingClientRect();
  const marked = frame?.getBoundingClientRect();
  if (marked && marked.width > 0 && box.width > 0 && box.height > 0) {
    const scale = Math.max(box.width / vw, box.height / vh);
    const left = (box.width - vw * scale) / 2;
    const top = (box.height - vh * scale) / 2;
    x = (marked.left - box.left - left) / scale;
    y = (marked.top - box.top - top) / scale;
    w = marked.width / scale;
    h = marked.height / scale;
  }
  const padX = w * 0.06;
  const padY = h * 0.06;
  const x0 = Math.max(0, Math.floor(x - padX));
  const y0 = Math.max(0, Math.floor(y - padY));
  const x1 = Math.min(vw, Math.ceil(x + w + padX));
  const y1 = Math.min(vh, Math.ceil(y + h + padY));
  return { x: x0, y: y0, w: Math.max(40, x1 - x0), h: Math.max(40, y1 - y0) };
}

/**
 * Starts the camera inside the <video> element and calls onCode(text, { format, engine }) when a code is read.
 * Resolves with { stop(), torchSupported, setTorch(on), stats } once the camera is running.
 * Rejects with a message that is safe to show.
 *
 * Options:
 *   frame          the element drawn over the video; only the area inside it is read
 *   continuous     keep reading after the first code (for scanning many items). The same code is not reported
 *                  again until it has been out of view for repeatDelayMs
 *   repeatDelayMs  see above (default 1500)
 *   onEnd          called if the camera stops by itself (unplugged, taken by another program)
 *   decode         false = only open the camera (used when the pack text is read instead of a barcode)
 *   filter         filter(text, { format, engine, twoD }) -> false means "this code is not wanted" (for example a QR code
 *                  that is a web link): it is not reported as a code, the scanner keeps looking, and the same code is
 *                  not announced again while it stays in view
 *   onIgnored      onIgnored(text, info) is called once when a filtered-out code first appears
 *   onHint         onHint('dark' | 'glare' | 'focus' | null) says why nothing is being read (null = fine again)
 *
 * The handle also has resume({ onCode, filter, onIgnored, only2D }): starts looking again after a code was read.
 * With only2D the scanner looks for QR codes and Data Matrix only (used while the pack text is being read, so a
 * QR code on the pack can still add its details).
 *
 * The camera is opened here and pictures are taken from it, instead of using the library's own video loop:
 * that loop never pauses (it keeps a phone's processor busy) and in testing it missed barcodes in plain view.
 */
export async function startCamera(video, onCode, options = {}) {
  const { frame = null, continuous = false, repeatDelayMs = 1500, onEnd = null, decode = true } = options;
  let handler = onCode;
  let filter = options.filter ?? null;
  let onIgnored = options.onIgnored ?? null;
  const onHint = options.onHint ?? null;
  let only2D = false;
  const ignoredAt = new Map(); // filtered-out code -> when it was last seen
  if (!cameraSupported()) throw new Error('The camera needs a secure page (https or localhost) and a browser that supports it.');

  // Download the library while the browser shows its camera permission question, instead of after it.
  const libraryReady = zxing();
  libraryReady.catch(() => {});
  const detectorReady = nativeDetector();

  let stream;
  try {
    const request = { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } };
    try {
      stream = await navigator.mediaDevices.getUserMedia(request);
    } catch (error) {
      if (error?.name !== 'OverconstrainedError') throw error;
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
  } catch (error) {
    throw new Error(cameraErrorMessage(error));
  }
  const track = stream.getVideoTracks()[0];
  const release = () => {
    stream.getTracks().forEach((each) => each.stop());
    video.srcObject = null;
  };

  let ZXing;
  try {
    ZXing = await libraryReady;
  } catch (error) {
    release();
    throw error;
  }

  // Sharper, steadier pictures where the device allows it. Every one of these is optional.
  const capabilities = track?.getCapabilities?.() ?? {};
  const wanted = {};
  for (const mode of ['focusMode', 'exposureMode', 'whiteBalanceMode']) {
    if (capabilities[mode]?.includes?.('continuous')) wanted[mode] = 'continuous';
  }
  if (Object.keys(wanted).length) await track.applyConstraints({ advanced: [wanted] }).catch(() => {});
  const torchSupported = Boolean(capabilities.torch);

  video.srcObject = stream;
  try {
    await video.play();
  } catch (error) {
    release();
    throw new Error(cameraErrorMessage(error));
  }

  const decoder = new FrameDecoder(ZXing);

  let detector = await detectorReady;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });

  const stats = { engine: detector ? 'native+zxing' : 'zxing', cycles: 0, skipped: 0, repeated: 0, decodes: 0, errors: 0, lastError: null, width: video.videoWidth, height: video.videoHeight, region: null, torchSupported };
  let stopped = false;
  let done = false;
  let waiting = null; // { cancel() } for the next scheduled picture
  let interval = MIN_GAP_MS;
  let lastStart = 0;
  let lastFrameTime = -1;
  let pending = null; // a weak code read once, waiting for its second reading
  const lastSeen = new Map(); // continuous mode: when each code was last read

  /** Decides whether a read counts, and reports it if so. Returns true when it was reported. */
  function accept(text, format, confirm, engine, twoD, read = null) {
    if (!text || stopped || done) return false;
    if (only2D && !twoD) return false;
    const now = performance.now();
    if (confirm) {
      const again = pending && now - pending.at < CONFIRM_MS && (read && pending.read ? decoder.confirms(pending.read, read) : pending.text === text);
      if (!again) {
        pending = { text, at: now, read };
        return false;
      }
      pending = null;
    }
    if (filter) {
      let wanted = true;
      try {
        wanted = filter(text, { format, engine, twoD }) !== false;
      } catch {
        wanted = true;
      }
      if (!wanted) {
        const before = ignoredAt.get(text);
        ignoredAt.set(text, now);
        if (before === undefined || now - before > IGNORE_REPEAT_MS) {
          try {
            onIgnored?.(text, { format, engine, twoD });
          } catch (error) {
            console.error(error);
          }
        }
        return false;
      }
    }
    if (continuous) {
      const before = lastSeen.get(text);
      lastSeen.set(text, now);
      if (before !== undefined && now - before < repeatDelayMs) return false;
    } else {
      done = true;
    }
    lastRead = now;
    try {
      handler(text, { format, engine, twoD });
    } catch (error) {
      console.error(error);
    }
    return true;
  }

  /* ---- what the camera sees: too dark, glare, out of focus. Reported after it has lasted a moment, and acted on. */
  const exposure = capabilities.exposureCompensation; // { min, max, step } on some phones
  const canRefocus = capabilities.focusMode?.includes?.('single-shot') && capabilities.focusMode?.includes?.('continuous');
  let condition = null; // what is being reported now
  let candidate = null;
  let candidateSince = 0;
  let lastRead = performance.now();
  let lastRefocus = 0;
  const HINT_AFTER_MS = 1200;
  const CLEAR_AFTER_MS = 700;
  const REFOCUS_AFTER_MS = 3000;
  const REFOCUS_EVERY_MS = 4000;

  const adjustExposure = (kind) => {
    if (!exposure || !track) return;
    const value = kind === 'dark' ? exposure.max * 0.6 : kind === 'glare' ? exposure.min * 0.6 : 0;
    track.applyConstraints({ advanced: [{ exposureCompensation: value }] }).catch(() => {});
  };

  function watchConditions(gray, now) {
    if (!decode) return;
    let seen = null;
    if (gray.mean < 55 && gray.contrast < 120) seen = 'dark';
    else if (gray.saturated > 0.1) seen = 'glare';
    if (seen !== candidate) {
      candidate = seen;
      candidateSince = now;
    }
    const wait = seen ? HINT_AFTER_MS : CLEAR_AFTER_MS;
    if (candidate !== condition && now - candidateSince >= wait) {
      condition = candidate;
      adjustExposure(condition);
      try {
        onHint?.(condition);
      } catch (error) {
        console.error(error);
      }
    }
    // Nothing read for a while although the picture is fine: ask the camera to focus again (now and then).
    if (canRefocus && !condition && now - lastRead > REFOCUS_AFTER_MS && now - lastRefocus > REFOCUS_EVERY_MS) {
      lastRefocus = now;
      track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] })
        .then(() => new Promise((resolve) => setTimeout(resolve, 800)))
        .then(() => track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }))
        .catch(() => {});
    }
  }

  async function cycle() {
    const region = scanRegion(video, frame);
    stats.region = region;
    stats.width = video.videoWidth;
    stats.height = video.videoHeight;
    // Never process more than about 1100 pixels across: sharper than that does not help, and it costs time.
    const shrink = Math.min(1, 1100 / Math.max(region.w, region.h));
    const cw = Math.max(40, Math.round(region.w * shrink));
    const ch = Math.max(40, Math.round(region.h * shrink));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    context.drawImage(video, region.x, region.y, region.w, region.h, 0, 0, cw, ch);
    stats.cycles++;

    if (detector) {
      try {
        const found = await detector.detect(canvas);
        if (stopped || done) return;
        for (const item of found) {
          if (accept(item.rawValue, item.format, NATIVE_WEAK.has(item.format), 'native', NATIVE_2D.has(item.format))) return;
        }
      } catch {
        detector = null; // this browser's detector does not work here: ZXing carries on alone
        stats.engine = 'zxing';
      }
    }

    const read = decoder.decode(context.getImageData(0, 0, cw, ch), { only2D });
    stats.decodes = decoder.stats.decodes;
    stats.skipped = decoder.stats.skipped;
    stats.repeated = decoder.stats.repeated;
    stats.errors += decoder.stats.errors;
    decoder.stats.errors = 0;
    stats.lastError = decoder.stats.lastError ?? stats.lastError;
    watchConditions(decoder.gray, performance.now());
    if (read) accept(read.text, read.format, decoder.needsConfirmation(read), 'zxing', read.twoD, read);
  }

  async function tick() {
    waiting = null;
    if (stopped || done) return;
    const now = performance.now();
    if (document.hidden) return schedule(SAFETY_MS * 2); // a hidden tab does no work
    if (video.readyState < 2 || !video.videoWidth || now - lastStart < interval) return schedule(0);
    if (!video.requestVideoFrameCallback && video.currentTime === lastFrameTime) return schedule(30); // same picture as last time
    lastStart = now;
    lastFrameTime = video.currentTime;
    try {
      await cycle();
    } catch (error) {
      stats.errors++;
      stats.lastError = String(error?.message ?? error);
    }
    interval = Math.max(MIN_GAP_MS, (performance.now() - now) * (decoder.cold ? COLD_SHARE : BUSY_SHARE));
    schedule(0);
  }

  /** Waits for the next new camera picture (or delayMs), then looks at it. */
  function schedule(delayMs) {
    if (stopped || done) return;
    let fired = false;
    let frameId = null;
    let timer = null;
    const cancel = () => {
      fired = true;
      clearTimeout(timer);
      if (frameId !== null) video.cancelVideoFrameCallback?.(frameId);
    };
    const run = () => {
      if (fired) return;
      cancel();
      tick();
    };
    if (!delayMs && video.requestVideoFrameCallback) {
      frameId = video.requestVideoFrameCallback(run);
      timer = setTimeout(run, SAFETY_MS); // safety net, in case the browser is not presenting pictures
    } else {
      timer = setTimeout(run, delayMs || 30);
    }
    waiting = { cancel };
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    waiting?.cancel();
    track?.removeEventListener?.('ended', cameraEnded);
    release();
  }

  function cameraEnded() {
    if (stopped) return;
    stop();
    onEnd?.();
  }
  track?.addEventListener?.('ended', cameraEnded);

  // The first look is taken as soon as the caller has the handle back (never before: a code read this early
  // must be able to stop the camera), without waiting for another camera picture.
  if (decode) schedule(1);
  else done = true;

  return {
    stop,
    torchSupported,
    /** Starts looking again after a code was read (see the options above). */
    resume(next = {}) {
      if (stopped) return;
      handler = next.onCode ?? handler;
      filter = next.filter ?? null;
      onIgnored = next.onIgnored ?? null;
      only2D = Boolean(next.only2D);
      ignoredAt.clear();
      pending = null;
      const wasDone = done;
      done = false;
      if (wasDone) schedule(1);
    },
    /** Stops looking for codes but keeps the camera open. */
    pause() {
      done = true;
      waiting?.cancel();
    },
    /** Switches the camera light on or off. Resolves true if the device accepted it. */
    async setTorch(on) {
      try {
        await track.applyConstraints({ advanced: [{ torch: Boolean(on) }] });
        return true;
      } catch {
        return false;
      }
    },
    get stats() {
      return { ...stats };
    },
  };
}

async function decodeBlob(ZXing, blob) {
  const reader = newReader(ZXing);
  const url = URL.createObjectURL(blob);
  try {
    return (await reader.decodeFromImageUrl(url)).getText();
  } catch (error) {
    // "Nothing readable in this picture" is a normal answer, not a failure. The minified library
    // renames its error classes, so the kind is asked with getKind() instead of reading the name.
    const kind = error?.getKind?.() ?? error?.name;
    if (NOT_FOUND.has(kind)) return null;
    throw error;
  } finally {
    URL.revokeObjectURL(url);
    reader.reset();
  }
}

/** Reads a barcode from a photo. Returns the text, or null when no barcode could be found. */
export async function decodeImageFile(file) {
  const ZXing = await zxing();
  // A large photo first; a smaller copy second (it sometimes reads blurry barcodes better).
  for (const size of [2000, 1000]) {
    const text = await decodeBlob(ZXing, await scaleImage(file, size));
    if (text) return text;
  }
  return null;
}
