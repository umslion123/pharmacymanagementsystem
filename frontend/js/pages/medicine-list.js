// The medicine list. mode 'view' is read-only ("View Medicine"); mode 'update' adds the
// buttons that change things ("Update Medicine").
import { api } from '../api.js';
import { PAGE_SIZE } from '../config.js';
import { connectLive } from '../live.js';
import { addMedicine, deleteMedicine, DOSAGE_FORMS, dosageLabel, editMedicine, medicineTitle, receiveStock, showMedicineDetails, stockBadge } from '../medicine.js';
import { readPage, readQuery, writeQuery } from '../nav.js';
import { pagedList } from '../paged.js';
import { badge, dataTable, debounce, el, fmtMoney, fmtNumber, loadingBlock } from '../ui.js';

export function mountMedicineList(main, { mode }) {
  const canEdit = mode === 'update';
  // Filters and page come from the address bar, so Back (or a reload) restores them.
  const saved = readQuery();
  const STATUS_FROM_URL = { all: '', discontinued: 'false' }; // no "status" in the address means active medicines
  const STATUS_TO_URL = { '': 'all', false: 'discontinued', true: '' };
  const state = {
    search: (saved.get('search') ?? '').slice(0, 100),
    dosageForm: DOSAGE_FORMS.some((f) => f.value === saved.get('form')) ? saved.get('form') : '',
    active: Object.hasOwn(STATUS_FROM_URL, saved.get('status')) ? STATUS_FROM_URL[saved.get('status')] : 'true',
  };
  let currentPage = readPage(saved);
  const remember = () =>
    writeQuery({ search: state.search, form: state.dosageForm, status: STATUS_TO_URL[state.active], page: currentPage });

  /* ---- toolbar ---- */
  const searchBox = el('input', { type: 'search', placeholder: 'Search name, generic name, manufacturer or barcode', maxlength: 100, autocomplete: 'off', 'aria-label': 'Search medicines', value: state.search });
  const formSelect = el('select', { 'aria-label': 'Filter by dosage form' },
    el('option', { value: '', text: 'All forms' }),
    DOSAGE_FORMS.map((f) => el('option', { value: f.value, text: f.label, selected: f.value === state.dosageForm })));
  const statusSelect = el('select', { 'aria-label': 'Filter by status' },
    el('option', { value: 'true', text: 'Active medicines', selected: state.active === 'true' }),
    el('option', { value: 'false', text: 'Discontinued', selected: state.active === 'false' }),
    el('option', { value: '', text: 'All medicines', selected: state.active === '' }));
  const list = el('div', {}, loadingBlock());

  const paged = pagedList(list, {
    initialPage: currentPage,
    onPage: (page) => {
      currentPage = page;
      remember();
    },
    fetchPage: (page) => api.get('/api/pharmacist/medicines', { search: state.search, dosageForm: state.dosageForm, active: state.active, page, size: PAGE_SIZE }),
    renderPage: (data) =>
      dataTable({
        caption: 'Medicines',
        rows: data.content,
        empty: state.search || state.dosageForm || state.active !== 'true' ? 'No medicines match these filters.' : 'No medicines yet.',
        columns: [
          {
            header: 'Medicine',
            render: (m) => [
              el('strong', { text: medicineTitle(m) }),
              el('div', { class: 'muted', text: [dosageLabel(m.dosageForm), m.genericName].filter(Boolean).join(' · ') }),
            ],
          },
          { header: 'Barcode', render: (m) => (m.barcode ? el('span', { class: 'mono', text: m.barcode }) : '—') },
          { header: 'Price', render: (m) => fmtMoney(m.sellingPrice), className: 'num' },
          { header: 'In stock', render: (m) => fmtNumber(m.availableStock), className: 'num' },
          { header: 'Status', render: (m) => [stockBadge(m.stockStatus), m.active ? null : [' ', badge('Discontinued', 'bad')]] },
          { header: 'Actions', render: actions, className: 'actions' },
        ],
      }),
  });

  const filtersChanged = () => {
    state.search = searchBox.value.trim();
    state.dosageForm = formSelect.value;
    state.active = statusSelect.value;
    currentPage = 0;
    remember();
    paged.reset();
  };
  searchBox.addEventListener('input', debounce(filtersChanged, 350));
  formSelect.addEventListener('change', filtersChanged);
  statusSelect.addEventListener('change', filtersChanged);

  const live = connectLive(() => paged.load());
  main.append(
    el('div', { class: 'toolbar' },
      el('div', { class: 'toolbar-filters' }, searchBox, formSelect, statusSelect),
      el('div', { class: 'toolbar-right' }, live, canEdit ? el('button', { class: 'btn btn-primary', type: 'button', text: 'Add medicine', onClick: async () => (await addMedicine()) && paged.load() }) : null)),
    el('section', { class: 'card' }, list),
  );

  /* ---- row buttons ---- */
  function actions(m) {
    const button = (text, onClick, { danger = false, disabled = false, title } = {}) =>
      el('button', { class: danger ? 'btn btn-ghost btn-sm btn-ghost-danger' : 'btn btn-ghost btn-sm', type: 'button', text, disabled, title, 'aria-label': `${text}: ${medicineTitle(m)}`, onClick });
    const reload = (saved) => saved && paged.load();
    if (!canEdit) return button('Details', () => showMedicineDetails(m.id));
    return el('div', { class: 'row-actions' },
      button('Edit', async () => reload(await editMedicine(m))),
      button('Add stock', async () => reload(await receiveStock(m)), { disabled: !m.active, title: m.active ? undefined : 'Reactivate this medicine before adding stock' }),
      button('Batches', () => showMedicineDetails(m.id, { canEdit: true, onChange: () => paged.load() })),
      button('Delete', async () => reload(await deleteMedicine(m)), { danger: true }));
  }

  paged.load();
}
