// Reading the printed text on a pack (name, batch number, dates, strength) with Tesseract.js.
// The library and its language data (several MB) are downloaded the first time it is used,
// so pages that never scan do not pay for it.
import { scaleImage } from './image.js';
import { loadScript } from './scanner.js';

const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

let workerPromise = null;
let onProgress = () => {};

function describeProgress(message) {
  const percent = Math.round((message.progress ?? 0) * 100);
  if (message.status === 'recognizing text') return `Reading the text… ${percent}%`;
  return 'Getting the text reader ready (first time only)…';
}

const START_TIMEOUT_MS = 120000; // the first start downloads several MB
const START_FAILED = 'Could not start the text reader. Check the internet connection and try again.';

/**
 * Tesseract.js never settles its start-up promise when the language data cannot be downloaded
 * (it only reports the failure through errorHandler), so the start is raced against that and a timer.
 */
function createReader() {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The text reader took too long to start. Check the internet connection and try again.')), START_TIMEOUT_MS);
    window.Tesseract.createWorker('eng', 1, {
      logger: (message) => onProgress(describeProgress(message)),
      errorHandler: () => {
        clearTimeout(timer);
        reject(new Error(START_FAILED));
      },
    }).then(
      async (worker) => {
        // Automatic page layout. The reader's default treats the page as one block of text and then skips
        // the big brand name at the top of a pack, so it is switched to full layout analysis.
        try {
          await worker.setParameters({ tessedit_pageseg_mode: '3' });
        } catch {
          // keep the default layout: everything but the big brand line is still read
        }
        clearTimeout(timer);
        resolve(worker);
      },
      () => reject(new Error(START_FAILED)),
    );
  });
}

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript(TESSERACT_URL);
      return createReader();
    })().catch((error) => {
      workerPromise = null; // allow another try
      throw new Error(error?.message?.startsWith('Could not') || error?.message?.startsWith('The text reader') ? error.message : START_FAILED);
    });
  }
  return workerPromise;
}

/** The lines the reader found, with how tall each one is (a big line is usually the brand name). */
function linesFrom(data) {
  const raw = data.lines ?? (data.blocks ?? []).flatMap((b) => (b.paragraphs ?? []).flatMap((p) => p.lines ?? []));
  return raw
    .map((line) => ({
      text: String(line.text ?? '').trim(),
      confidence: Number(line.confidence ?? 0),
      height: line.bbox ? Math.max(0, line.bbox.y1 - line.bbox.y0) : 0,
    }))
    .filter((line) => line.text);
}

/** Reads the text in a photo. Returns { text, lines }. progress(text) is called with short status messages. */
export async function readPackLines(file, progress = () => {}) {
  onProgress = progress;
  progress('Preparing the photo…');
  const image = await scaleImage(file, 2000);
  const worker = await getWorker();
  try {
    const { data } = await worker.recognize(image);
    return { text: data.text ?? '', lines: linesFrom(data) };
  } catch {
    throw new Error('The text in this photo could not be read. Please try another photo.');
  }
}

/** Reads the text in a photo. progress(text) is called with short status messages. */
export async function readPackText(file, progress = () => {}) {
  return (await readPackLines(file, progress)).text;
}

/** Starts downloading and preparing the text reader in the background, so it is ready when a pack is shown. */
export function preloadOcr() {
  getWorker().catch(() => {});
}

/** Resolves when the text reader is ready (rejects if it could not be loaded). */
export async function ocrReady() {
  await getWorker();
}

/** Where the reader reports "getting ready" messages (used by the live pack reading). */
export function setOcrProgress(handler) {
  onProgress = handler ?? (() => {});
}

/** Reads one camera picture (a canvas). Returns { text, lines } like readPackLines. */
export async function readPackFrame(canvas) {
  const worker = await getWorker();
  try {
    const { data } = await worker.recognize(canvas);
    return { text: data.text ?? '', lines: linesFrom(data) };
  } catch {
    throw new Error('A camera picture could not be read.');
  }
}

/** Frees the memory used by the reader (called when the page is left). */
export function stopOcr() {
  const pending = workerPromise;
  workerPromise = null;
  pending?.then((worker) => worker.terminate()).catch(() => {});
}
