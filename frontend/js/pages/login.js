// Shared by the two login pages. <body data-role="ADMIN"> or data-role="PHARMACIST" says which one
// this is: the form only calls that role's login on the backend, which refuses the other role.
import { api } from '../api.js';
import { getSession, goHome, saveSession } from '../session.js';
import { buildField, el } from '../ui.js';

const ROLE = document.body.dataset.role === 'ADMIN' ? 'ADMIN' : 'PHARMACIST';

// Someone who is already logged in as this role is taken straight to their dashboard.
// (A session for the other role is left alone until a login here succeeds.)
const existing = getSession();
if (existing && existing.user.role === ROLE) {
  goHome(ROLE);
} else {
  start();
}

function start() {
  const username = buildField({ name: 'username', label: 'Username or email', required: true, maxlength: 150, autocomplete: 'username' });
  const password = buildField({ name: 'password', label: 'Password', type: 'password', required: true, maxlength: 128, autocomplete: 'current-password' });

  const expired = new URLSearchParams(location.search).has('expired');
  const alert = el('div', {
    class: expired ? 'form-alert form-alert-info' : 'form-alert',
    role: 'alert',
    hidden: !expired,
    text: expired ? 'Your session has ended. Please log in again.' : '',
  });
  const submit = el('button', { class: 'btn btn-primary btn-block', type: 'submit', text: 'Log in' });

  const form = el('form', { class: 'form', novalidate: true }, alert, username.root, password.root, el('div', { class: 'form-actions' }, submit));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    username.clearError();
    password.clearError();
    alert.hidden = true;
    alert.classList.remove('form-alert-info');

    const name = username.value();
    const pass = password.value();
    if (!name) return username.setError('Enter your username or email');
    if (!pass) return password.setError('Enter your password');

    submit.disabled = true;
    submit.textContent = 'Logging in…';
    try {
      const login = await api.login(ROLE, name, pass);
      // The backend already refused the wrong role; this is only a second line of defence.
      if (login.user.role !== ROLE) throw new Error('This account cannot use this login page.');
      saveSession(login);
      goHome(login.user.role);
    } catch (error) {
      alert.textContent = error.message;
      alert.hidden = false;
      submit.disabled = false;
      submit.textContent = 'Log in';
      password.input.value = '';
      password.input.focus();
    }
  });

  document.getElementById('login-form').replaceChildren(form);
  username.input.focus();
}
