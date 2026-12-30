import { api } from '../api.js';
import { PAGE_SIZE } from '../config.js';
import { mountShell } from '../layout.js';
import { readPage } from '../nav.js';
import { getUser } from '../session.js';
import { badge, confirmDialog, dataTable, debounce, el, errorBlock, fmtDateTime, formModal, humanize, loadingBlock, pager, render, showError, toast } from '../ui.js';

const main = mountShell({ role: 'ADMIN', active: 'users', title: 'Users' });
if (main) start(main);

const ROLE_OPTIONS = [
  { value: 'PHARMACIST', label: 'Pharmacist' },
  { value: 'ADMIN', label: 'Admin' },
];
// In the pattern attribute browsers use the stricter "v" mode, so "(", ")" and "-" are escaped.
const PHONE_PATTERN = '[0-9+\\(\\)\\- ]{7,20}';
const PHONE_MESSAGE = 'Use 7 to 20 characters: digits, spaces, + ( ) -';

function start(main) {
  const me = getUser();
  const params = new URLSearchParams(location.search);
  const state = {
    search: params.get('search') ?? '',
    role: ['ADMIN', 'PHARMACIST'].includes(params.get('role')) ? params.get('role') : '',
    active: ['true', 'false'].includes(params.get('active')) ? params.get('active') : '',
    page: readPage(params),
  };

  /* ---- toolbar ---- */
  const searchBox = el('input', { type: 'search', id: 'user-search', placeholder: 'Search name, username or email', value: state.search, maxlength: 100, autocomplete: 'off', 'aria-label': 'Search users' });
  const roleSelect = el('select', { 'aria-label': 'Filter by role' },
    el('option', { value: '', text: 'All roles' }),
    el('option', { value: 'ADMIN', text: 'Admins', selected: state.role === 'ADMIN' }),
    el('option', { value: 'PHARMACIST', text: 'Pharmacists', selected: state.role === 'PHARMACIST' }));
  const statusSelect = el('select', { 'aria-label': 'Filter by status' },
    el('option', { value: '', text: 'Any status' }),
    el('option', { value: 'true', text: 'Active', selected: state.active === 'true' }),
    el('option', { value: 'false', text: 'Inactive', selected: state.active === 'false' }));
  const addButton = el('button', { class: 'btn btn-primary', type: 'button', text: 'Add user', onClick: addUser });

  const list = el('div', {}, loadingBlock());
  main.append(
    el('div', { class: 'toolbar' }, el('div', { class: 'toolbar-filters' }, searchBox, roleSelect, statusSelect), addButton),
    el('section', { class: 'card' }, list),
  );

  const reloadFromFilters = () => {
    state.search = searchBox.value.trim();
    state.role = roleSelect.value;
    state.active = statusSelect.value;
    state.page = 0;
    load();
  };
  searchBox.addEventListener('input', debounce(reloadFromFilters, 350));
  roleSelect.addEventListener('change', reloadFromFilters);
  statusSelect.addEventListener('change', reloadFromFilters);

  /* ---- loading the list ---- */
  let ticket = 0;

  function rememberFilters() {
    const q = new URLSearchParams();
    if (state.search) q.set('search', state.search);
    if (state.role) q.set('role', state.role);
    if (state.active) q.set('active', state.active);
    if (state.page > 0) q.set('page', String(state.page + 1));
    const qs = q.toString();
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
  }

  async function load() {
    const mine = ++ticket; // ignore answers that arrive after a newer request
    rememberFilters();
    list.classList.add('is-loading');
    try {
      const data = await api.get('/api/admin/users', { search: state.search, role: state.role, active: state.active, page: state.page, size: PAGE_SIZE });
      if (mine !== ticket) return;
      if (!data.content.length && data.page > 0) {
        state.page = Math.max(data.totalPages - 1, 0); // we were on a page that no longer exists
        return load();
      }
      render(list, table(data), pager(data, (p) => ((state.page = p), load())));
    } catch (error) {
      if (mine === ticket && !error.redirecting) render(list, errorBlock(error, load));
    } finally {
      if (mine === ticket) list.classList.remove('is-loading');
    }
  }

  function table(data) {
    const filtered = state.search || state.role || state.active;
    return dataTable({
      caption: 'Users',
      rows: data.content,
      empty: filtered ? 'No users match these filters.' : 'No users yet.',
      columns: [
        {
          header: 'User',
          render: (u) => [
            el('div', { class: 'nowrap' }, el('strong', { text: u.fullName }), u.id === me.id ? el('span', { class: 'muted', text: ' (you)' }) : null),
            el('div', { class: 'muted', text: u.username }),
          ],
        },
        { header: 'Contact', render: (u) => [el('div', { text: u.email }), u.phone ? el('div', { class: 'muted', text: u.phone }) : null] },
        { header: 'Role', render: (u) => badge(humanize(u.role), u.role === 'ADMIN' ? 'info' : 'neutral') },
        { header: 'Status', render: (u) => badge(u.active ? 'Active' : 'Inactive', u.active ? 'good' : 'bad') },
        { header: 'Last login', render: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never'), className: 'nowrap' },
        { header: 'Actions', render: actions, className: 'actions' },
      ],
    });
  }

  function actions(u) {
    const self = u.id === me.id;
    const button = (text, onClick, { danger = false, disabled = false, title, label } = {}) =>
      el('button', { class: danger ? 'btn btn-ghost btn-sm btn-ghost-danger' : 'btn btn-ghost btn-sm', type: 'button', disabled, title: title ?? label, 'aria-label': label, onClick, text });
    return el(
      'div',
      { class: 'row-actions' },
      button('Edit', () => editUser(u), { label: `Edit ${u.fullName}` }),
      button(u.active ? 'Deactivate' : 'Activate', () => toggleActive(u), { disabled: self && u.active, title: self && u.active ? 'You cannot deactivate your own account' : undefined, label: `${u.active ? 'Deactivate' : 'Activate'} ${u.fullName}` }),
      button('Password', () => resetPassword(u), { label: `Reset password for ${u.fullName}` }),
      button('Delete', () => deleteUser(u), { danger: true, disabled: self, title: self ? 'You cannot delete your own account' : undefined, label: `Delete ${u.fullName}` }),
    );
  }

  /* ---- actions ---- */
  async function addUser() {
    const saved = await formModal({
      title: 'Add user',
      submitText: 'Create user',
      fields: [
        { name: 'fullName', label: 'Full name', required: true, minlength: 2, maxlength: 100, autocomplete: 'off' },
        { name: 'username', label: 'Username', required: true, minlength: 3, maxlength: 50, pattern: '[A-Za-z0-9._\\-]{3,50}', patternMessage: 'Use 3 to 50 letters, digits, dot, underscore or hyphen', hint: 'Cannot be changed later.' },
        { name: 'email', label: 'Email', type: 'email', required: true, maxlength: 150 },
        { name: 'phone', label: 'Phone', type: 'tel', maxlength: 20, pattern: PHONE_PATTERN, patternMessage: PHONE_MESSAGE, nullIfEmpty: true },
        { name: 'role', label: 'Role', type: 'select', required: true, value: 'PHARMACIST', options: ROLE_OPTIONS },
        { name: 'password', label: 'Password', type: 'password', required: true, minlength: 8, maxlength: 72, autocomplete: 'new-password', hint: '8 to 72 characters. The user can change it after logging in.' },
      ],
      onSubmit: (v) => api.post('/api/admin/users', v),
    });
    if (saved) {
      toast('User created.', 'success');
      state.page = 0;
      load();
    }
  }

  async function editUser(u) {
    const self = u.id === me.id;
    const saved = await formModal({
      title: `Edit ${u.username}`,
      fields: [
        { name: 'fullName', label: 'Full name', required: true, minlength: 2, maxlength: 100, value: u.fullName },
        { name: 'email', label: 'Email', type: 'email', required: true, maxlength: 150, value: u.email },
        { name: 'phone', label: 'Phone', type: 'tel', maxlength: 20, pattern: PHONE_PATTERN, patternMessage: PHONE_MESSAGE, nullIfEmpty: true, value: u.phone ?? '' },
        { name: 'role', label: 'Role', type: 'select', required: true, value: u.role, options: ROLE_OPTIONS, disabled: self, hint: self ? 'You cannot change your own role.' : undefined },
      ],
      onSubmit: (v) => api.put(`/api/admin/users/${u.id}`, v),
    });
    if (saved) {
      toast('User updated.', 'success');
      load();
    }
  }

  async function toggleActive(u) {
    if (u.active) {
      const ok = await confirmDialog({
        title: 'Deactivate user',
        message: `${u.fullName} will not be able to log in until you activate the account again.`,
        confirmText: 'Deactivate',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await api.patch(`/api/admin/users/${u.id}/status`, { active: !u.active });
      toast(`${u.fullName} is now ${u.active ? 'inactive' : 'active'}.`, 'success');
      load();
    } catch (error) {
      showError(error);
    }
  }

  async function resetPassword(u) {
    const saved = await formModal({
      title: `Reset password for ${u.username}`,
      submitText: 'Reset password',
      intro: 'Choose a new password and tell it to the user. They can change it after logging in.',
      fields: [
        { name: 'newPassword', label: 'New password', type: 'password', required: true, minlength: 8, maxlength: 72, autocomplete: 'new-password', hint: '8 to 72 characters.' },
        { name: 'confirmPassword', label: 'Repeat new password', type: 'password', required: true, maxlength: 72, autocomplete: 'new-password' },
      ],
      validate: (v) => (v.newPassword !== v.confirmPassword ? { confirmPassword: 'The two passwords do not match' } : null),
      onSubmit: (v) => api.put(`/api/admin/users/${u.id}/password`, { newPassword: v.newPassword }),
    });
    if (saved) toast(`Password reset for ${u.fullName}.`, 'success');
  }

  async function deleteUser(u) {
    const ok = await confirmDialog({
      title: 'Delete user',
      message: `Delete ${u.fullName} (${u.username})? They will disappear from this list and can no longer log in. Their past activity stays in the log.`,
      confirmText: 'Delete user',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/api/admin/users/${u.id}`);
      toast('User deleted.', 'success');
      load();
    } catch (error) {
      showError(error);
    }
  }

  load();
}
