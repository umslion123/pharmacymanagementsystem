// The pharmacist home page: exactly eight tiles, plus a small strip that shows
// what needs attention (kept up to date by the live stock stream).
import { api } from '../api.js';
import { pageUrl } from '../config.js';
import { icon, logout, mountShell } from '../layout.js';
import { connectLive } from '../live.js';
import { clearSession, getUser } from '../session.js';
import { confirmDialog, el, fmtMoney, fmtNumber } from '../ui.js';

const main = mountShell({ role: 'PHARMACIST', active: 'dashboard', title: 'Dashboard' });

async function exitApplication() {
  const ok = await confirmDialog({
    title: 'Exit',
    message: 'Log out and leave the application?',
    confirmText: 'Exit',
  });
  if (!ok) return;
  clearSession();
  location.replace(pageUrl('goodbye.html'));
}

const TILES = [
  { title: 'Scan to Add Medicine', text: 'Scan a pack to add new stock', icon: 'scan', href: 'scan-add.html' },
  { title: 'Scan to Sell Medicine', text: 'Scan packs and make a bill', icon: 'sell', href: 'scan-sell.html' },
  { title: 'View Medicine', text: 'Search medicines and check stock', icon: 'medicine', href: 'medicines.html' },
  { title: 'View Bill', text: 'Bill history and PDF invoices', icon: 'bill', href: 'bills.html' },
  { title: 'Update Medicine', text: 'Edit details, add stock, fix batches', icon: 'edit', href: 'update-medicine.html' },
  { title: 'Profile', text: 'Your details and password', icon: 'account', href: 'profile.html' },
  { title: 'Logout', text: 'End your session', icon: 'logout', action: logout },
  { title: 'Exit', text: 'Log out and close the application', icon: 'power', action: exitApplication },
];

function tile(t) {
  const body = [
    el('span', { class: 'action-icon' }, icon(t.icon)),
    el('span', { class: 'action-title', text: t.title }),
    el('span', { class: 'action-text', text: t.text }),
    t.soon ? el('span', { class: 'action-soon', text: 'Coming next' }) : null,
  ];
  if (t.soon) return el('div', { class: 'action-tile is-soon', 'aria-disabled': 'true' }, body);
  if (t.href) return el('a', { class: 'action-tile', href: t.href }, body);
  return el('button', { class: 'action-tile', type: 'button', onClick: t.action }, body);
}

function start(main) {
  const user = getUser();
  const status = el('div', { class: 'pills', 'aria-label': 'What needs attention' });

  async function loadStatus() {
    try {
      const [stock, today] = await Promise.all([api.get('/api/pharmacist/stock/summary'), api.get('/api/pharmacist/sales/today')]);
      const pill = (label, value, tone, href) =>
        el('a', { class: `pill pill-${value > 0 ? tone : 'none'}`, href }, el('strong', { text: fmtNumber(value) }), ` ${label}`);
      status.replaceChildren(
        pill('low on stock', stock.lowStockMedicines, 'warn', 'stock-alerts.html?tab=low'),
        pill('out of stock', stock.outOfStockMedicines, 'bad', 'stock-alerts.html?tab=low'),
        pill(stock.nearExpiryBatches === 1 ? 'batch near expiry' : 'batches near expiry', stock.nearExpiryBatches, 'warn', 'stock-alerts.html?tab=near'),
        pill(stock.expiredBatches === 1 ? 'batch expired' : 'batches expired', stock.expiredBatches, 'bad', 'stock-alerts.html?tab=expired'),
        el('a', { class: 'pill pill-info', href: 'bills.html' }, el('strong', { text: fmtNumber(today.salesCount) }), ` ${today.salesCount === 1 ? 'bill' : 'bills'} today · ${fmtMoney(today.revenue)}`),
      );
    } catch (error) {
      if (!error.redirecting) status.replaceChildren(el('span', { class: 'muted', text: error.message }));
    }
  }

  const live = connectLive(loadStatus);
  main.append(
    el('div', { class: 'toolbar' }, el('p', { class: 'page-intro greeting', text: `Welcome, ${user?.fullName ?? ''}` }), el('div', { class: 'toolbar-right' }, live)),
    status,
    el('div', { class: 'action-tiles' }, TILES.map(tile)),
  );
  loadStatus();
}

if (main) start(main);
