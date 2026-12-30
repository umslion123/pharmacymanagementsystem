// Small building blocks shared by every page: DOM helper, toasts, dialogs,
// forms, tables, paging and number/date formatting.
//
// Safety rule used everywhere: text from the server is only ever inserted with
// textContent (through el()), never with innerHTML, so it cannot inject markup.
import { CURRENCY } from './config.js';

/* ------------------------------------------------------------------ el() */

const PROPERTY_ATTRS = new Set(['value', 'checked', 'selected', 'disabled', 'hidden']);

/**
 * Creates an element: el('button', { class: 'btn', onClick: fn, text: 'Save' }, child, child...)
 * Children may be strings, numbers, nodes or arrays of them; null/false are skipped.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (PROPERTY_ATTRS.has(key)) node[key] = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Replaces everything inside a container. */
export function render(container, ...children) {
  container.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
}

/* ------------------------------------------------------------ formatting */

const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : dateTimeFormat.format(d);
}

export function fmtDate(value) {
  if (!value) return '—';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = dateOnly ? new Date(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3]) : new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : dateFormat.format(d);
}

/** Today's date as YYYY-MM-DD in the browser's own time zone (what <input type="date"> uses). */
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 5 -> "in 5 days", 0 -> "today", -3 -> "3 days ago" */
export function relativeDays(days) {
  if (days === 0) return 'today';
  const n = Math.abs(days);
  const unit = n === 1 ? 'day' : 'days';
  return days > 0 ? `in ${n} ${unit}` : `${n} ${unit} ago`;
}

export function fmtTime(date = new Date()) {
  return timeFormat.format(date);
}

export function fmtNumber(n) {
  return Number(n ?? 0).toLocaleString('en-US');
}

/** Display only. The backend does all real money arithmetic. */
export function fmtMoney(n) {
  const value = Number(n ?? 0);
  return `${CURRENCY} ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** USER_PASSWORD_RESET -> "User password reset" */
export function humanize(code) {
  const text = String(code ?? '').toLowerCase().replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function debounce(fn, ms = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/* ---------------------------------------------------------------- toasts */

function toastHost() {
  let host = document.getElementById('toasts');
  if (!host) {
    host = el('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite', 'aria-atomic': 'false' });
    document.body.append(host);
  }
  return host;
}

/** kind: 'info' | 'success' | 'error' */
export function toast(message, kind = 'info') {
  const item = el('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : 'status', text: message });
  const remove = () => item.remove();
  item.addEventListener('click', remove);
  toastHost().append(item);
  setTimeout(remove, kind === 'error' ? 7000 : 4000);
}

/** Shows an ApiError (or any error) as a toast, unless we are already leaving for the login page. */
export function showError(error) {
  if (error?.redirecting) return;
  toast(error?.message || 'Something went wrong.', 'error');
}

/* ------------------------------------------------------------ back button */

// Static icon markup only (no server data), so innerHTML is safe here.
function backIcon() {
  const wrap = document.createElement('span');
  wrap.className = 'icon';
  wrap.innerHTML =
    '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 10H4M9 4.5L3.5 10 9 15.5"/></svg>';
  return wrap;
}

/** The "Back" button used at the top-left of every page and dialog. `title` says where it goes. */
export function backButton({ onClick, title = 'Go back' }) {
  return el('button', { class: 'btn btn-secondary btn-sm back-btn', type: 'button', title, 'aria-label': title, onClick }, backIcon(), el('span', { text: 'Back' }));
}

/* -------------------------------------------------------- small widgets */

export function badge(text, kind = 'neutral') {
  return el('span', { class: `badge badge-${kind}`, text });
}

export function loadingBlock(text = 'Loading…') {
  return el('div', { class: 'state state-loading', role: 'status' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), text);
}

export function emptyState(message) {
  return el('div', { class: 'state' }, message);
}

export function errorBlock(error, onRetry) {
  return el(
    'div',
    { class: 'state state-error', role: 'alert' },
    el('p', { text: error?.message || 'Something went wrong.' }),
    onRetry ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onClick: onRetry, text: 'Try again' }) : null,
  );
}

/** A number tile. Give it href to make the whole tile a link. tone: neutral | good | warn | bad */
export function statTile({ label, value, hint, href, tone = 'neutral', wide = false }) {
  const body = [
    el('span', { class: 'tile-label', text: label }),
    el('span', { class: 'tile-value', text: value }),
    hint ? el('span', { class: 'tile-hint', text: hint }) : null,
  ];
  const cls = `tile tile-${tone}${wide ? ' tile-wide' : ''}`;
  return href ? el('a', { class: `${cls} tile-link`, href }, body) : el('div', { class: cls }, body);
}

/**
 * columns: [{ header, render: (row) => Node|string, className }]
 * rows: array. Shows `empty` text when there are no rows.
 */
export function dataTable({ columns, rows, empty = 'Nothing to show.', caption }) {
  if (!rows.length) return emptyState(empty);
  const head = el('tr', {}, columns.map((c) => el('th', { scope: 'col', class: c.className, text: c.header })));
  const body = rows.map((row) =>
    el('tr', {}, columns.map((c) => el('td', { class: c.className, 'data-label': c.header }, c.render(row)))),
  );
  return el(
    'div',
    { class: 'table-wrap' },
    el('table', { class: 'table' }, caption ? el('caption', { class: 'sr-only', text: caption }) : null, el('thead', {}, head), el('tbody', {}, body)),
  );
}

/** Previous / Next controls under a list. `meta` is the PageResponse from the backend. */
export function pager(meta, onPage) {
  if (!meta.totalElements) return el('div');
  const from = meta.page * meta.size + 1;
  const to = Math.min((meta.page + 1) * meta.size, meta.totalElements);
  return el(
    'nav',
    { class: 'pager', 'aria-label': 'Pages' },
    el('span', { class: 'pager-info', text: `Showing ${from}–${to} of ${fmtNumber(meta.totalElements)}` }),
    el(
      'span',
      { class: 'pager-buttons' },
      el('button', { class: 'btn btn-secondary btn-sm', type: 'button', disabled: meta.page <= 0, onClick: () => onPage(meta.page - 1), text: 'Previous' }),
      el('span', { class: 'pager-page', text: `Page ${meta.page + 1} of ${Math.max(meta.totalPages, 1)}` }),
      el('button', { class: 'btn btn-secondary btn-sm', type: 'button', disabled: meta.page + 1 >= meta.totalPages, onClick: () => onPage(meta.page + 1), text: 'Next' }),
    ),
  );
}

/* ----------------------------------------------------------------- forms */

let uid = 0;

/**
 * One labelled form field.
 * spec: { name, label, type, value, required, minlength, maxlength, pattern, patternMessage,
 *         hint, options (for type 'select': [{ value, label }]), autocomplete, placeholder,
 *         disabled, nullIfEmpty, noTrim }
 */
export function buildField(spec) {
  const id = `field-${++uid}`;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const common = {
    id,
    name: spec.name,
    required: spec.required,
    disabled: spec.disabled,
    'aria-describedby': [spec.hint ? hintId : null, errorId].filter(Boolean).join(' '),
  };

  let input;
  if (spec.type === 'select') {
    input = el(
      'select',
      common,
      spec.options.map((o) => el('option', { value: o.value, selected: o.value === spec.value, text: o.label })),
    );
  } else {
    input = el('input', {
      ...common,
      type: spec.type || 'text',
      value: spec.value ?? '',
      minlength: spec.minlength,
      maxlength: spec.maxlength,
      min: spec.min,
      max: spec.max,
      step: spec.step,
      pattern: spec.pattern,
      title: spec.patternMessage,
      autocomplete: spec.autocomplete ?? 'off',
      placeholder: spec.placeholder,
      inputmode: spec.inputmode,
      autocapitalize: 'off',
      spellcheck: 'false',
    });
  }

  const error = el('p', { class: 'field-error', id: errorId, hidden: true });
  let control = input;
  if (spec.type === 'password') {
    const toggle = el('button', { class: 'reveal', type: 'button', 'aria-controls': id, 'aria-pressed': 'false', text: 'Show' });
    toggle.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Hide' : 'Show';
      toggle.setAttribute('aria-pressed', String(show));
    });
    control = el('div', { class: 'input-wrap' }, input, toggle);
  }

  const root = el(
    'div',
    { class: 'field' },
    el('label', { for: id }, spec.label, spec.required ? null : el('span', { class: 'optional', text: ' (optional)' })),
    control,
    spec.hint ? el('p', { class: 'field-hint', id: hintId, text: spec.hint }) : null,
    error,
  );

  return {
    spec,
    root,
    input,
    value() {
      const raw = input.value;
      const text = spec.noTrim || spec.type === 'password' || spec.type === 'select' ? raw : raw.trim();
      return spec.nullIfEmpty && text === '' ? null : text;
    },
    setError(message) {
      error.textContent = message;
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
    },
    clearError() {
      error.textContent = '';
      error.hidden = true;
      input.removeAttribute('aria-invalid');
    },
  };
}

/**
 * A complete form with validation, a busy button and server error display.
 * onSubmit(values) must return a promise; throw an ApiError to show its message and field errors.
 * validate(values) may return { fieldName: 'message' } to stop the submit before calling the server.
 */
export function createForm({ fields, submitText = 'Save', onSubmit, validate, onCancel, onSuccess, resetOnSuccess = false }) {
  const built = fields.map(buildField);
  const byName = new Map(built.map((f) => [f.spec.name, f]));

  const alert = el('div', { class: 'form-alert', role: 'alert', hidden: true });
  const submit = el('button', { class: 'btn btn-primary', type: 'submit', text: submitText });
  const cancel = onCancel ? el('button', { class: 'btn btn-secondary', type: 'button', onClick: onCancel, text: 'Cancel' }) : null;
  const form = el('form', { class: 'form' }, alert, built.map((f) => f.root), el('div', { class: 'form-actions' }, cancel, submit));

  function clearErrors() {
    alert.hidden = true;
    alert.textContent = '';
    built.forEach((f) => f.clearError());
  }

  function showErrors(fieldErrors = {}, message) {
    const unmatched = [];
    for (const [name, text] of Object.entries(fieldErrors)) {
      const field = byName.get(name);
      if (field) field.setError(text);
      else unmatched.push(text);
    }
    const first = built.find((f) => f.input.getAttribute('aria-invalid') === 'true');
    first?.input.focus();
    const lines = unmatched.length ? unmatched : message && !Object.keys(fieldErrors).length ? [message] : [];
    if (lines.length) {
      alert.textContent = lines.join(' ');
      alert.hidden = false;
    }
  }

  function setBusy(busy) {
    submit.disabled = busy;
    submit.textContent = busy ? 'Saving…' : submitText;
    if (cancel) cancel.disabled = busy;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(built.map((f) => [f.spec.name, f.value()]));
    const problems = validate?.(values);
    if (problems && Object.keys(problems).length) {
      showErrors(problems);
      return;
    }
    setBusy(true);
    try {
      await onSubmit(values);
      setBusy(false);
      if (resetOnSuccess) form.reset();
      onSuccess?.();
    } catch (error) {
      setBusy(false);
      if (error?.redirecting) return;
      showErrors(error?.fieldErrors ?? {}, error?.message || 'Something went wrong.');
    }
  });

  return { form, focusFirst: () => built.find((f) => !f.spec.disabled)?.input.focus() };
}

/* --------------------------------------------------------------- dialogs */

function openDialog(title, content, { wide = false } = {}) {
  const titleId = `dialog-title-${++uid}`;
  const dialog = el(
    'dialog',
    { class: wide ? 'modal modal-wide' : 'modal', 'aria-labelledby': titleId },
    el(
      'div',
      { class: 'modal-head' },
      // Back sits at the top-left. It closes this dialog and so returns to whatever is underneath
      // (the list, or the details dialog this one was opened from).
      backButton({ onClick: () => dialog.close(), title: 'Go back' }),
      el('h2', { id: titleId, text: title }),
      el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onClick: () => dialog.close(), text: '×' }),
    ),
    el('div', { class: 'modal-body' }, content),
  );
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  return dialog;
}

/** An empty dialog you fill yourself (for read-only details). Returns { dialog, body, close }. */
export function infoModal({ title, wide = false }) {
  const body = el('div', { class: 'stack-sm' });
  const dialog = openDialog(title, body, { wide });
  return { dialog, body, close: () => dialog.close() };
}

/** A dialog that holds a form. Resolves true when saved, false when cancelled. */
export function formModal({ title, fields, submitText, onSubmit, validate, intro }) {
  return new Promise((resolve) => {
    let saved = false;
    const { form, focusFirst } = createForm({
      fields,
      submitText,
      onSubmit,
      validate,
      onCancel: () => dialog.close(),
      onSuccess: () => {
        saved = true;
        dialog.close();
      },
    });
    const dialog = openDialog(title, [intro ? el('p', { class: 'modal-intro', text: intro }) : null, form]);
    dialog.addEventListener('close', () => resolve(saved));
    focusFirst();
  });
}

/** Yes/No question. Resolves true only when the person presses the confirm button. */
export function confirmDialog({ title, message, confirmText = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const cancel = el('button', { class: 'btn btn-secondary', type: 'button', onClick: () => dialog.close(), text: 'Cancel' });
    const ok = el('button', {
      class: danger ? 'btn btn-danger' : 'btn btn-primary',
      type: 'button',
      onClick: () => {
        answer = true;
        dialog.close();
      },
      text: confirmText,
    });
    const dialog = openDialog(title, [el('p', { class: 'modal-message', text: message }), el('div', { class: 'form-actions' }, cancel, ok)]);
    dialog.addEventListener('close', () => resolve(answer));
    (danger ? cancel : ok).focus(); // the safe choice is focused for dangerous actions
  });
}
