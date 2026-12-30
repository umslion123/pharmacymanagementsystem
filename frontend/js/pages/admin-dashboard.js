import { api } from '../api.js';
import { mountShell } from '../layout.js';
import { el, emptyState, errorBlock, fmtDateTime, fmtMoney, fmtNumber, fmtTime, humanize, loadingBlock, render, showError, statTile } from '../ui.js';

const main = mountShell({ role: 'ADMIN', active: 'dashboard', title: 'Dashboard' });
if (main) start(main);

function start(main) {
  const updated = el('span', { class: 'muted' });
  const refreshButton = el('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: 'Refresh' });
  const body = el('div', { class: 'stack' }, loadingBlock());
  main.append(el('div', { class: 'toolbar toolbar-end' }, updated, refreshButton), body);

  let loaded = false;

  async function load() {
    refreshButton.disabled = true;
    try {
      const data = await api.get('/api/admin/dashboard');
      render(body, view(data));
      updated.textContent = `Updated ${fmtTime()}`;
      loaded = true;
    } catch (error) {
      if (loaded) showError(error); // keep showing the last numbers
      else if (!error.redirecting) render(body, errorBlock(error, load));
    } finally {
      refreshButton.disabled = false;
    }
  }

  refreshButton.addEventListener('click', load);
  // Keep the numbers fresh while the tab is in front.
  const timer = setInterval(() => document.visibilityState === 'visible' && load(), 60000);
  window.addEventListener('pagehide', () => clearInterval(timer));
  load();
}

function view(d) {
  const stock = d.stock;
  const sales = d.todaySales;
  return [
    section('Users', [
      statTile({ label: 'Total users', value: fmtNumber(d.totalUsers), href: 'users.html' }),
      statTile({ label: 'Active', value: fmtNumber(d.activeUsers), href: 'users.html?active=true', tone: 'good' }),
      statTile({ label: 'Inactive', value: fmtNumber(d.inactiveUsers), href: 'users.html?active=false', tone: d.inactiveUsers > 0 ? 'warn' : 'neutral' }),
      statTile({ label: 'Admins', value: fmtNumber(d.adminCount), href: 'users.html?role=ADMIN' }),
      statTile({ label: 'Pharmacists', value: fmtNumber(d.pharmacistCount), href: 'users.html?role=PHARMACIST' }),
    ]),
    section('Inventory', [
      statTile({ label: 'Active medicines', value: fmtNumber(stock.activeMedicines) }),
      statTile({ label: 'Low stock', value: fmtNumber(stock.lowStockMedicines), hint: 'includes out of stock', tone: stock.lowStockMedicines > 0 ? 'warn' : 'neutral' }),
      statTile({ label: 'Out of stock', value: fmtNumber(stock.outOfStockMedicines), tone: stock.outOfStockMedicines > 0 ? 'bad' : 'neutral' }),
      statTile({ label: 'Near expiry', value: fmtNumber(stock.nearExpiryBatches), hint: `batches, within ${stock.nearExpiryDays} days`, tone: stock.nearExpiryBatches > 0 ? 'warn' : 'neutral' }),
      statTile({ label: 'Expired', value: fmtNumber(stock.expiredBatches), hint: 'batches still holding stock', tone: stock.expiredBatches > 0 ? 'bad' : 'neutral' }),
    ]),
    section("Today's sales", [
      statTile({ label: 'Bills', value: fmtNumber(sales.salesCount) }),
      statTile({ label: 'Revenue', value: fmtMoney(sales.revenue), tone: 'good', wide: true }),
    ]),
    el(
      'section',
      { class: 'card' },
      el('div', { class: 'card-head' }, el('h2', { text: 'Recent activity' }), el('a', { href: 'activity.html', text: 'View all' })),
      activityList(d.recentActivity),
    ),
  ];
}

function section(title, tiles) {
  return el('section', {}, el('h2', { class: 'section-title', text: title }), el('div', { class: 'tiles' }, tiles));
}

function activityList(items) {
  if (!items.length) return emptyState('No activity yet.');
  return el(
    'ul',
    { class: 'feed' },
    items.map((a) =>
      el(
        'li',
        {},
        el('span', { class: 'feed-main', text: a.description || humanize(a.action) }),
        el('span', { class: 'feed-meta', text: `${a.userName ?? 'System'} · ${fmtDateTime(a.createdAt)}` }),
      ),
    ),
  );
}
