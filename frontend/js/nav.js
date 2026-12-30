// Moving around: the Back button logic, and keeping a page's filters in the address bar
// so that Back (or a reload) brings the page back the way you left it.
import { ROOT_URL, pageUrl } from './config.js';

// Pages that are part of signing in or out. "Back" never returns to these from inside the
// app: from a signed-in page they would only bounce you straight back again.
const ENTRY_PAGES = new Set(['', 'index.html', 'login.html', 'admin-login.html', 'pharmacist-login.html', 'goodbye.html']);

/** True when the page we came from is another signed-in page of this application. */
function cameFromAppPage() {
  if (history.length <= 1 || !document.referrer) return false;
  let from;
  try {
    from = new URL(document.referrer);
  } catch {
    return false;
  }
  if (!from.href.startsWith(ROOT_URL.href)) return false; // another site, or another app on this server
  return !ENTRY_PAGES.has(from.pathname.slice(ROOT_URL.pathname.length));
}

/**
 * Goes back one step: to the page you came from when that was a page of this application
 * (so its filters, page number and tab are restored), otherwise to `fallback`, the parent
 * page. Pass { always: true } to always open the fallback (used on the dashboards, whose
 * previous history entry is only the login page).
 */
export function goBack(fallback, { always = false } = {}) {
  if (!always && cameFromAppPage()) history.back();
  else location.assign(pageUrl(fallback));
}

/** The filters saved in the address bar, e.g. new URLSearchParams('?search=panadol&page=2'). */
export function readQuery() {
  return new URLSearchParams(location.search);
}

/**
 * Saves a page's filters in the address bar without adding a history entry.
 * Empty values are left out. `page` is a zero-based number and is written 1-based, and only
 * when it is not the first page.
 */
export function writeQuery(values) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (key === 'page') {
      if (value > 0) query.set('page', String(value + 1));
    } else if (value !== '' && value !== null && value !== undefined) {
      query.set(key, String(value));
    }
  }
  const text = query.toString();
  history.replaceState(history.state, '', text ? `?${text}` : location.pathname);
}

/** The saved page number (zero-based) from the address bar. */
export function readPage(query = readQuery()) {
  const n = Number.parseInt(query.get('page') ?? '', 10);
  return Number.isInteger(n) && n > 1 ? n - 1 : 0;
}
