import { api } from '../api.js';
import { PAGE_SIZE } from '../config.js';
import { mountShell } from '../layout.js';
import { connectLive } from '../live.js';
import { readPage, readQuery, writeQuery } from '../nav.js';
import { batchBadge, dosageLabel, expiryCell, medicineTitle, receiveStock, showMedicineDetails, stockBadge } from '../medicine.js';
import { pagedList } from '../paged.js';
import { dataTable, el, fmtNumber, loadingBlock } from '../ui.js';

const main = mountShell({ role: 'PHARMACIST', active: 'alerts', title: 'Stock alerts' });

const TABS = [
  { key: 'low', label: 'Low stock', count: 'lowStockMedicines' },
  { key: 'near', label: 'Near expiry', count: 'nearExpiryBatches' },
  { key: 'expired', label: 'Expired', count: 'expiredBatches' },
];

function start(main) {
  // Tab, expiry window and page come from the address bar, so Back (or a reload) restores them.
  const saved = readQuery();
  const requested = saved.get('tab');
  let tab = TABS.some((t) => t.key === requested) ? requested : 'low';
  let days = ''; // near-expiry window; empty = the backend's default
  const savedDays = /^\d{1,3}$/.test(saved.get('days') ?? '') ? saved.get('days') : '';
  let currentPage = readPage(saved);
  const remember = () => writeQuery({ tab, days: tab === 'near' ? days : '', page: currentPage });

  const tabBar = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Kinds of stock alert' });
  const daysSelect = el('select', { 'aria-label': 'Expiring within' });
  const daysWrap = el('label', { class: 'inline-field' }, 'Expiring within ', daysSelect);
  const list = el('div', {}, loadingBlock());
  const live = connectLive(() => {
    loadCounts();
    paged.load();
  });

  /* ---- the three tables ---- */
  const lowColumns = [
    { header: 'Medicine', render: (m) => [el('strong', { text: medicineTitle(m) }), el('div', { class: 'muted', text: dosageLabel(m.dosageForm) })] },
    { header: 'In stock', render: (m) => fmtNumber(m.availableStock), className: 'num' },
    { header: 'Reorder level', render: (m) => fmtNumber(m.reorderLevel), className: 'num' },
    { header: 'Status', render: (m) => stockBadge(m.stockStatus) },
    {
      header: 'Actions', className: 'actions',
      render: (m) => el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Add stock', 'aria-label': `Add stock: ${medicineTitle(m)}`, onClick: async () => (await receiveStock(m)) && reloadAll() }),
    },
  ];
  const batchColumns = [
    { header: 'Medicine', render: (a) => [el('strong', { text: a.strength ? `${a.medicineName} ${a.strength}` : a.medicineName }), el('div', { class: 'muted', text: dosageLabel(a.dosageForm) })] },
    { header: 'Batch', render: (a) => el('span', { class: 'mono', text: a.batch.batchNumber }) },
    { header: 'Expiry', render: (a) => expiryCell(a.batch) },
    { header: 'Remaining', render: (a) => fmtNumber(a.batch.quantityRemaining), className: 'num' },
    { header: 'Status', render: (a) => batchBadge(a.batch.status) },
    {
      header: 'Actions', className: 'actions',
      render: (a) => el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Batches', 'aria-label': `Batches: ${a.medicineName}`, onClick: () => showMedicineDetails(a.medicineId, { canEdit: true, onChange: reloadAll }) }),
    },
  ];

  const paged = pagedList(list, {
    initialPage: currentPage,
    onPage: (page) => {
      currentPage = page;
      remember();
    },
    fetchPage: (page) => {
      if (tab === 'low') return api.get('/api/pharmacist/stock/low', { page, size: PAGE_SIZE });
      if (tab === 'near') return api.get('/api/pharmacist/stock/near-expiry', { days, page, size: PAGE_SIZE });
      return api.get('/api/pharmacist/stock/expired', { page, size: PAGE_SIZE });
    },
    renderPage: (data) =>
      dataTable({
        caption: TABS.find((t) => t.key === tab).label,
        rows: data.content,
        empty: { low: 'No medicine is low on stock.', near: 'No batch is close to expiring.', expired: 'No expired batch still holds stock.' }[tab],
        columns: tab === 'low' ? lowColumns : batchColumns,
      }),
  });

  /* ---- tabs and counts ---- */
  let counts = null;

  function drawTabs() {
    tabBar.replaceChildren(
      ...TABS.map((t) =>
        el('button', {
          class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(t.key === tab),
          onClick: () => selectTab(t.key),
        }, t.label, counts ? el('span', { class: 'tab-count', text: fmtNumber(counts[t.count]) }) : null)),
    );
    daysWrap.hidden = tab !== 'near';
  }

  function selectTab(key) {
    tab = key;
    currentPage = 0;
    remember();
    drawTabs();
    paged.reset();
  }

  async function loadCounts() {
    try {
      counts = await api.get('/api/pharmacist/stock/summary');
      if (!daysSelect.options.length) {
        const choices = [...new Set([30, 60, 90, 180, counts.nearExpiryDays])].sort((a, b) => a - b);
        days = choices.map(String).includes(savedDays) ? savedDays : String(counts.nearExpiryDays);
        daysSelect.replaceChildren(...choices.map((d) => el('option', { value: String(d), text: `${d} days`, selected: String(d) === days })));
      }
      drawTabs();
    } catch {
      /* the list shows its own error; the counts just stay hidden */
    }
  }

  const reloadAll = () => {
    loadCounts();
    paged.load();
  };

  daysSelect.addEventListener('change', () => {
    days = daysSelect.value;
    currentPage = 0;
    remember();
    paged.reset();
  });

  main.append(
    el('div', { class: 'toolbar' }, tabBar, el('div', { class: 'toolbar-right' }, daysWrap, live)),
    el('section', { class: 'card' }, list),
  );
  drawTabs();
  loadCounts().then(() => paged.load()); // opens on the saved page
}

if (main) start(main);
