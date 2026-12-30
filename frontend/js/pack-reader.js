// Reads the printed side of a medicine pack straight from the live camera, picture after picture, and stops by
// itself when everything needed has been read (or after a time limit). The pictures vote (see pack-vote.js), so a
// misreading in one picture does not win. Nothing here saves anything: it only reports what it read.
import { ocrReady, readPackFrame, setOcrProgress } from './ocr.js';
import { stretchCanvas } from './pack-image.js';
import { FIELD_LABEL, PackVotes, adviceFor, classifyFrame, measureFrame } from './pack-vote.js';

const MAX_SIDE = 1600;      // pictures are shrunk to this many pixels on the long side before reading
const QUALITY_WIDTH = 320;  // and to this width for the quick brightness/sharpness check
const PAUSE_MS = 150;       // a short rest between pictures, so the phone is not kept at full load
const TIMEOUT_MS = 30000;   // gives up waiting for the missing fields after this long
const MAX_BLURRY_SKIPS = 3; // a blurry picture is skipped, but every fourth is read anyway

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts reading. Options:
 *   needed     the fields that must be confirmed before reading stops by itself
 *   onUpdate   called after every picture with { values, confirmed, advice, frames, ocrFrames, elapsedMs, loading }
 *   onFinish   called once with { reason: 'complete' | 'timeout' | 'manual' | 'failed', values, message? }
 *   timeoutMs  how long to keep trying (default 30 s)
 * Returns { finish() (stop now and report what was read), cancel() (stop and report nothing),
 *   setNeeded(fields) (the list changed, for example a QR code supplied some of the fields) }.
 */
export function startPackReading(video, { needed: neededAtStart, onUpdate = () => {}, onFinish = () => {}, timeoutMs = TIMEOUT_MS } = {}) {
  let needed = [...neededAtStart];
  const votes = new PackVotes();
  let started = performance.now();
  const full = document.createElement('canvas');
  const small = document.createElement('canvas');
  const fullContext = full.getContext('2d', { willReadFrequently: true });
  const smallContext = small.getContext('2d', { willReadFrequently: true });
  const recent = [];
  let stopped = false;
  let ocrFrames = 0;
  let lineCount = 0;
  let blurrySkips = 0;
  let loading = true;

  const snapshot = () => ({
    values: votes.values(),
    confirmed: Object.fromEntries(Object.keys(votes.values()).map((field) => [field, votes.confirmed(field)])),
    frames: votes.frames,
    ocrFrames,
    elapsedMs: performance.now() - started,
    loading,
  });

  function advice() {
    const found = Object.keys(votes.values()).length;
    const missing = votes.missing(needed).map((field) => FIELD_LABEL[field].toLowerCase());
    return adviceFor({ elapsedMs: performance.now() - started, ocrFrames, recent, lineCount, found, missing });
  }

  function end(reason, extra = {}) {
    if (stopped) return;
    stopped = true;
    setOcrProgress(null);
    onFinish({ reason, values: votes.values(), advice: advice(), ...extra });
  }

  /** Takes the current camera picture. Returns { quality } or null when there is no picture yet. */
  function capture() {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (video.readyState < 2 || !vw || !vh) return null;
    const scale = Math.min(1, MAX_SIDE / Math.max(vw, vh));
    full.width = Math.round(vw * scale);
    full.height = Math.round(vh * scale);
    fullContext.drawImage(video, 0, 0, full.width, full.height);
    small.width = QUALITY_WIDTH;
    small.height = Math.max(1, Math.round((QUALITY_WIDTH * vh) / vw));
    smallContext.drawImage(video, 0, 0, small.width, small.height);
    return measureFrame(smallContext.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
  }

  async function loop() {
    setOcrProgress(() => {}); // "getting ready" is shown through `loading`, not through the reader's own text
    try {
      await ocrReady(); // the first time, a few MB are downloaded: this can take a while on a slow connection
    } catch (error) {
      end('failed', { message: 'The text reader could not be loaded.' });
      return;
    }
    loading = false;
    started = performance.now(); // the time limit counts from when reading really begins, not from the download
    while (!stopped) {
      if (performance.now() - started > timeoutMs) return end('timeout');
      if (document.hidden) {
        await sleep(500);
        continue;
      }
      const quality = capture();
      if (!quality) {
        await sleep(100);
        continue;
      }
      const blurry = quality.problem === 'blurry' && blurrySkips < MAX_BLURRY_SKIPS;
      const skip = quality.problem === 'dark' || quality.problem === 'empty' || blurry;
      if (skip) {
        if (blurry) blurrySkips++;
        recent.push(quality.problem);
        if (recent.length > 8) recent.shift();
        onUpdate({ ...snapshot(), advice: advice() });
        await sleep(250);
        continue;
      }
      blurrySkips = 0;
      try {
        // Every other picture is read with its contrast stretched. The two readings of the same pack differ a little,
        // which makes them better evidence for each other, and the stretched one reads dim, washed-out and small print.
        if (ocrFrames % 2 === 0) stretchCanvas(full);
        const result = await readPackFrame(full);
        if (stopped) return;
        ocrFrames++;
        lineCount = result.lines.filter((line) => line.confidence >= 55).length;
        votes.add(result);
        recent.push(classifyFrame(quality, lineCount >= 2));
        if (recent.length > 8) recent.shift();
      } catch {
        // one picture could not be read: try the next
      }
      if (stopped) return;
      onUpdate({ ...snapshot(), advice: advice() });
      if (votes.allConfirmed(needed)) return end('complete');
      await sleep(PAUSE_MS);
    }
  }

  loop().catch((error) => end('failed', { message: error?.message || 'The text reader stopped.' }));

  return {
    finish: () => end('manual'),
    setNeeded: (fields) => {
      needed = [...fields];
    },
    cancel: () => {
      stopped = true;
      setOcrProgress(null);
    },
  };
}
