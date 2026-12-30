// "My account": profile details and change-password form.
// Shared by the Admin page now and the Pharmacist "Profile" tile later.
import { api } from '../api.js';
import { badge, createForm, el, errorBlock, humanize, loadingBlock, render, toast } from '../ui.js';

export function mountAccountPage(main) {
  const profile = el('div', {}, loadingBlock());
  main.append(
    el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', { text: 'Profile' })), profile),
    el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', { text: 'Change password' })), passwordForm()),
  );
  loadProfile(profile);
}

async function loadProfile(container) {
  try {
    const me = await api.get('/api/auth/me');
    const row = (label, value) => [el('dt', { text: label }), el('dd', {}, value)];
    render(
      container,
      el(
        'dl',
        { class: 'details' },
        row('Full name', me.fullName),
        row('Username', me.username),
        row('Email', me.email),
        row('Role', badge(humanize(me.role), me.role === 'ADMIN' ? 'info' : 'neutral')),
      ),
    );
  } catch (error) {
    if (!error.redirecting) render(container, errorBlock(error, () => loadProfile(container)));
  }
}

function passwordForm() {
  const { form } = createForm({
    submitText: 'Change password',
    resetOnSuccess: true,
    fields: [
      { name: 'currentPassword', label: 'Current password', type: 'password', required: true, maxlength: 128, autocomplete: 'current-password' },
      { name: 'newPassword', label: 'New password', type: 'password', required: true, minlength: 8, maxlength: 72, autocomplete: 'new-password', hint: '8 to 72 characters.' },
      { name: 'confirmPassword', label: 'Repeat new password', type: 'password', required: true, maxlength: 72, autocomplete: 'new-password' },
    ],
    validate: (v) => {
      if (v.newPassword !== v.confirmPassword) return { confirmPassword: 'The two new passwords do not match' };
      if (v.newPassword === v.currentPassword) return { newPassword: 'Choose a password different from the current one' };
      return null;
    },
    onSubmit: (v) => api.put('/api/auth/me/password', { currentPassword: v.currentPassword, newPassword: v.newPassword }),
    onSuccess: () => toast('Password changed.', 'success'),
  });
  form.classList.add('form-narrow');
  return form;
}
