// Live stock updates. The backend keeps one connection open (Server-Sent Events) and
// announces every stock change. The browser's EventSource cannot send the login
// header, so we read the stream ourselves with fetch().
//
// If the connection drops we reconnect (waiting 1s, 2s, 4s ... up to 30s), and after a
// reconnect we tell the page to reload, because changes may have been missed meanwhile.
import { api } from './api.js';
import { debounce, el } from './ui.js';

const STREAM_PATH = '/api/pharmacist/stock/stream';
const SILENCE_LIMIT_MS = 70000; // the server sends a keep-alive every 25s; silence this long means a dead connection
const MAX_DELAY_MS = 30000;

/** Turns one block of stream text ("event: x\ndata: y") into { event, data }; null for comment-only blocks. */
export function parseBlock(block) {
  let event = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  if (!data.length && event === 'message') return null;
  return { event, data: data.join('\n') };
}

/** Reads a byte stream and calls onEvent for each complete event. Returns when the stream ends. */
export async function readEvents(body, onEvent, onActivity = () => {}) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    onActivity();
    buffer = (buffer + value).replaceAll('\r\n', '\n'); // done on the whole buffer: a \r\n may be split between chunks
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const parsed = parseBlock(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (parsed) onEvent(parsed);
    }
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts listening. onChange({ reason, medicineIds }) is called for every stock change.
 * onStatus gets 'connecting' | 'live' | 'reconnecting'. Returns { stop }.
 */
export function watchStock({ onChange, onStatus = () => {} }) {
  let stopped = false;
  let controller = null;
  let connectedBefore = false;

  (async () => {
    let delay = 1000;
    while (!stopped) {
      controller = new AbortController();
      const mine = controller;
      let watchdog;
      const arm = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => mine.abort(), SILENCE_LIMIT_MS);
      };
      try {
        onStatus(connectedBefore ? 'reconnecting' : 'connecting');
        const response = await api.stream(STREAM_PATH, mine.signal);
        onStatus('live');
        delay = 1000;
        if (connectedBefore) onChange({ reason: 'RECONNECTED', medicineIds: [] });
        connectedBefore = true;
        arm();
        await readEvents(
          response.body,
          (event) => {
            if (event.event !== 'stock-changed') return;
            try {
              onChange(JSON.parse(event.data));
            } catch {
              onChange({ reason: 'UNKNOWN', medicineIds: [] });
            }
          },
          arm,
        );
      } catch (error) {
        if (stopped || error?.redirecting) return;
        if (error?.status === 403) return; // not allowed to listen: do not keep trying
      } finally {
        clearTimeout(watchdog);
      }
      if (stopped) return;
      onStatus('reconnecting');
      await sleep(delay);
      delay = Math.min(delay * 2, MAX_DELAY_MS);
    }
  })();

  return {
    stop() {
      stopped = true;
      controller?.abort();
    },
  };
}

const STATUS_TEXT = { live: 'Live', connecting: 'Connecting…', reconnecting: 'Reconnecting…' };

/**
 * One call for a page: start listening, reload through onChange (debounced so a burst of
 * changes causes one reload), stop when the page closes. Returns the small "Live" badge to place on the page.
 */
export function connectLive(onChange, { delay = 400 } = {}) {
  const text = el('span', { text: STATUS_TEXT.connecting });
  const badge = el('span', { class: 'live live-connecting', title: 'Stock changes appear here automatically' }, el('span', { class: 'live-dot', 'aria-hidden': 'true' }), text);
  const watcher = watchStock({
    onChange: debounce(onChange, delay),
    onStatus: (status) => {
      badge.className = `live live-${status}`;
      text.textContent = STATUS_TEXT[status];
    },
  });
  window.addEventListener('pagehide', watcher.stop);
  return badge;
}
