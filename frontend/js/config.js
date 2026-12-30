// The only place that knows where the backend lives.
//
// On your own computer (localhost / 127.0.0.1) the backend is http://localhost:8080.
// When the site is deployed, it uses PRODUCTION_API below: paste the address of your
// deployed backend there (https, no slash at the end). See DEPLOY.md.
const PRODUCTION_API = 'https://YOUR-BACKEND-NAME.onrender.com';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const isLocal = typeof location === 'undefined' || LOCAL_HOSTS.includes(location.hostname);

export const API_BASE = isLocal ? 'http://localhost:8080' : PRODUCTION_API;

// True when the deployed site still has the placeholder address above.
export const API_NOT_SET = !isLocal && PRODUCTION_API.includes('YOUR-BACKEND-NAME');

if (API_NOT_SET && typeof document !== 'undefined') {
  console.error('js/config.js: PRODUCTION_API is not set yet. See DEPLOY.md, step 5.');
  addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.setAttribute('role', 'alert');
    bar.textContent = 'This site is not connected to a backend yet: set PRODUCTION_API in js/config.js (see DEPLOY.md).';
    bar.style.cssText = 'position:sticky;top:0;z-index:9999;padding:10px 14px;background:#b91c1c;color:#fff;font:600 14px system-ui,sans-serif;text-align:center';
    document.body.prepend(bar);
  });
}

export const PAGE_SIZE = 20;      // rows per page in lists
export const CURRENCY = 'Rs';     // shown in front of money amounts

// The folder that holds login.html, so links work wherever the site is served from.
export const ROOT_URL = new URL('../', import.meta.url);

/** Absolute address of a page, e.g. pageUrl('admin/users.html'). */
export function pageUrl(path) {
  return new URL(path, ROOT_URL).href;
}
