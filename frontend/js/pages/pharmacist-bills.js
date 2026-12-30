import { api } from '../api.js';
import { PAGE_SIZE } from '../config.js';
import { openInvoice, paymentLabel, showBillDetails } from '../bill.js';
import { mountShell } from '../layout.js';
import { connectLive } from '../live.js';
import { readPage, readQuery, writeQuery } from '../nav.js';
import { pagedList } from '../paged.js';
import { badge, dataTable, debounce, el, fmtDateTime, fmtMoney, fmtNumber, loadingBlock, toast, todayIso } from '../ui.js';

const main = mountShell({ role: 'PHARMACIST', active: 'bills', title: 'View bills' });
if (main) start(main);

function start(main) {
  // Filters and page come from the address bar, so Back (or a reload) restores them.
  const saved = readQuery();
  const day = (name) => (/^\d{4}-\d{2}-\d{2}$/.test(saved.get(name) ?? '') && saved.get(name) <= todayIso() ? saved.get(name) : '');
  const state = { search: (saved.get('search') ?? '').slice(0, 100), from: day('from'), to: day('to') };
  if (state.from && state.to && state.from > state.to) state.from = state.to = ''; // the backend refuses from > to
  let currentPage = readPage(saved);
  const remember = () => writeQuery({ search: state.search, from: state.from, to: state.to, page: currentPage });

  const searchBox = el('input', { type: 'search', placeholder: 'Search invoice number or customer', maxlength: 100, autocomplete: 'off', 'aria-label': 'Search bills', value: state.search });
  const fromInput = el('input', { type: 'date', id: 'bill-from', max: todayIso(), value: state.from });
  const toInput = el('input', { type: 'date', id: 'bill-to', max: todayIso(), value: state.to });
  const todayButton = el('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: 'Today' });
  const clearButton = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Clear dates' });
  const summary = el('p', { class: 'summary-line', 'aria-live': 'polite' });
  const list = el('div', {}, loadingBlock());

  const paged = pagedList(list, {
    initialPage: currentPage,
    onPage: (page) => {
      currentPage = page;
      remember();
    },
    fetchPage: (page) => api.get('/api/pharmacist/sales', { search: state.search, from: state.from, to: state.to, page, size: PAGE_SIZE }),
    renderPage: (data) =>
      dataTable({
        caption: 'Bills',
        rows: data.content,
        empty: state.search || state.from || state.to ? 'No bills match these filters.' : 'No bills yet.',
        columns: [
          { header: 'Invoice', render: (s) => el('strong', { class: 'mono', text: s.invoiceNumber }) },
          { header: 'Date', render: (s) => fmtDateTime(s.soldAt), className: 'nowrap' },
          { header: 'Customer', render: (s) => s.customerName || el('span', { class: 'muted', text: 'Walk-in customer' }) },
          { header: 'Served by', render: (s) => s.pharmacistName || '—' },
          { header: 'Packs', render: (s) => fmtNumber(s.unitsSold), className: 'num' },
          { header: 'Payment', render: (s) => badge(paymentLabel(s.paymentMethod), 'neutral') },
          { header: 'Total', render: (s) => fmtMoney(s.totalAmount), className: 'num' },
          {
            header: 'Actions', className: 'actions',
            render: (s) =>
              el('div', { class: 'row-actions' },
                el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'View', 'aria-label': `View bill ${s.invoiceNumber}`, onClick: () => showBillDetails(s.id) }),
                el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Invoice PDF', 'aria-label': `Open invoice PDF ${s.invoiceNumber}`, onClick: () => openInvoice(s.id) })),
          },
        ],
      }),
  });

  async function loadToday() {
    try {
      const t = await api.get('/api/pharmacist/sales/today');
      summary.textContent = `Today: ${fmtNumber(t.salesCount)} ${t.salesCount === 1 ? 'bill' : 'bills'}, ${fmtMoney(t.revenue)}`;
    } catch {
      summary.textContent = '';
    }
  }

  function filtersChanged() {
    state.search = searchBox.value.trim();
    state.from = fromInput.value;
    state.to = toInput.value;
    if (state.from && state.to && state.from > state.to) {
      toast('The "from" date is after the "to" date.', 'error');
      return;
    }
    currentPage = 0;
    remember();
    paged.reset();
  }

  searchBox.addEventListener('input', debounce(filtersChanged, 350));
  fromInput.addEventListener('change', filtersChanged);
  toInput.addEventListener('change', filtersChanged);
  todayButton.addEventListener('click', () => {
    fromInput.value = toInput.value = todayIso();
    filtersChanged();
  });
  clearButton.addEventListener('click', () => {
    fromInput.value = toInput.value = '';
    filtersChanged();
  });

  const live = connectLive(() => {
    loadToday();
    paged.load();
  });

  main.append(
    summary,
    el('div', { class: 'toolbar' },
      el('div', { class: 'toolbar-filters' },
        searchBox,
        el('label', { class: 'inline-field', for: 'bill-from' }, 'From ', fromInput),
        el('label', { class: 'inline-field', for: 'bill-to' }, 'To ', toInput),
        todayButton, clearButton),
      el('div', { class: 'toolbar-right' }, live)),
    el('section', { class: 'card' }, list),
  );

  loadToday();
  paged.load();
}
