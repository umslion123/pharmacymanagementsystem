// The page frame used by every logged-in page: top bar, side menu, Back button and the
// login check. Pages call mountShell() first and then fill the <main> it returns.
import { api } from './api.js';
import { pageUrl } from './config.js';
import { goBack } from './nav.js';
import { SESSION_KEY, START_PAGE, clearSession, getSession, homeFor, loginPageFor, updateUser } from './session.js';
import { backButton, el, humanize } from './ui.js';

// Static icon markup only (never built from server data), so innerHTML is safe here.
const ICON_PATHS = {
  dashboard: '<path d="M3 3h6v6H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 11h6v6H3z"/>',
  users: '<circle cx="7" cy="7" r="3"/><path d="M1.5 17c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="14" cy="7.5" r="2.3"/><path d="M14.5 12c2.2.3 4 1.9 4 4.5"/>',
  activity: '<path d="M2 10h3l2.5-6 4 12 2.5-6H18"/>',
  account: '<circle cx="10" cy="7" r="3.3"/><path d="M3.5 17.5c.6-3.3 3.2-5 6.5-5s5.9 1.7 6.5 5"/>',
  logout: '<path d="M8 3H4v14h4M12 6l4 4-4 4M16 10H7"/>',
  menu: '<path d="M3 5h14M3 10h14M3 15h14"/>',
  scan: '<path d="M3 7V4h3M14 4h3v3M17 13v3h-3M6 16H3v-3M6 8v4M9 8v4M12 8v4M15 8v4"/>',
  sell: '<path d="M2 3h2.5l1.8 9h8.4l1.6-6.5H5.4"/><circle cx="8" cy="16" r="1.2"/><circle cx="14" cy="16" r="1.2"/>',
  medicine: '<rect x="2.5" y="7" width="15" height="6" rx="3" transform="rotate(-35 10 10)"/><path d="M7.2 5.5l5.6 9"/>',
  bill: '<path d="M5 2.5h10v15l-2.5-1.5L10 17.5 7.5 16 5 17.5zM7.5 7h5M7.5 10h5"/>',
  edit: '<path d="M3 17l1-4L14 3l3 3L7 16zM12 5l3 3"/>',
  alert: '<path d="M10 3l8 14H2zM10 8v4M10 14.5v.5"/>',
  power: '<path d="M10 2v8M5.5 5a6 6 0 1 0 9 0"/>',
};

/** A small line icon (also used by the dashboard tiles). Static markup only. */
export function icon(name) {
  const wrap = document.createElement('span');
  wrap.className = 'icon';
  wrap.innerHTML =
    `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
  return wrap;
}

const NAV = {
  ADMIN: [
    { key: 'dashboard', label: 'Dashboard', href: 'admin/dashboard.html', icon: 'dashboard' },
    { key: 'users', label: 'Users', href: 'admin/users.html', icon: 'users' },
    { key: 'activity', label: 'Activity log', href: 'admin/activity.html', icon: 'activity' },
    { key: 'account', label: 'My account', href: 'admin/account.html', icon: 'account' },
  ],
  PHARMACIST: [
    { key: 'dashboard', label: 'Dashboard', href: 'pharmacist/dashboard.html', icon: 'dashboard' },
    { key: 'scan-sell', label: 'Scan to sell', href: 'pharmacist/scan-sell.html', icon: 'sell' },
    { key: 'scan-add', label: 'Scan to add', href: 'pharmacist/scan-add.html', icon: 'scan' },
    { key: 'medicines', label: 'View medicine', href: 'pharmacist/medicines.html', icon: 'medicine' },
    { key: 'update', label: 'Update medicine', href: 'pharmacist/update-medicine.html', icon: 'edit' },
    { key: 'alerts', label: 'Stock alerts', href: 'pharmacist/stock-alerts.html', icon: 'alert' },
    { key: 'bills', label: 'View bills', href: 'pharmacist/bills.html', icon: 'bill' },
    { key: 'profile', label: 'Profile', href: 'pharmacist/profile.html', icon: 'account' },
  ],
};

/** Ends the session and returns to the start screen. */
export function logout() {
  clearSession();
  location.replace(pageUrl(START_PAGE));
}

/**
 * Checks the login, draws the page frame and returns the <main> element to fill.
 * Returns null when the browser is being sent elsewhere (not logged in, or wrong role):
 * the calling page must then stop.
 */
export function mountShell({ role, active, title }) {
  const session = getSession();
  if (!session) {
    // Not logged in: go to the login page of the role this page belongs to.
    location.replace(pageUrl(role ? loginPageFor(role) : START_PAGE));
    return null;
  }
  if (role && session.user.role !== role) {
    location.replace(pageUrl(homeFor(session.user.role)));
    return null;
  }

  document.title = `${title} · Pharmacy Management System`;
  const user = session.user;

  const userName = el('strong', { text: user.fullName });
  const userRole = el('span', { class: 'user-role', text: humanize(user.role) });

  const menuButton = el('button', { class: 'icon-btn menu-btn', type: 'button', 'aria-label': 'Open menu', 'aria-expanded': 'false' }, icon('menu'));
  const header = el(
    'header',
    { class: 'topbar' },
    menuButton,
    el('a', { class: 'brand', href: pageUrl(homeFor(user.role)) }, el('span', { class: 'brand-mark', 'aria-hidden': 'true', text: '+' }), el('span', { text: 'Pharmacy Management' })),
    el('div', { class: 'user-chip' }, el('div', { class: 'user-text' }, userName, userRole)),
  );

  const links = (NAV[user.role] ?? []).map((item) =>
    el('a', { class: 'nav-link', href: pageUrl(item.href), 'aria-current': item.key === active ? 'page' : null }, icon(item.icon), el('span', { text: item.label })),
  );
  const logoutButton = el('button', { class: 'nav-link nav-button', type: 'button', onClick: logout }, icon('logout'), el('span', { text: 'Log out' }));
  const sidebar = el('nav', { class: 'sidebar', 'aria-label': 'Main menu' }, links, el('div', { class: 'nav-spacer' }), logoutButton);

  // Back: to the page you came from; if you did not come from a page of this application, to the
  // parent page. The dashboard is the top of each module, so its Back opens the start screen.
  const atTop = active === 'dashboard';
  const back = backButton({
    title: atTop ? 'Back to the start screen' : 'Go back',
    onClick: () => (atTop ? goBack(START_PAGE, { always: true }) : goBack(homeFor(user.role))),
  });
  const main = el('main', { class: 'content', id: 'content' }, el('div', { class: 'back-bar' }, back), el('h1', { class: 'page-title', text: title }));
  const shell = el('div', { class: 'shell' }, header, sidebar, main, el('div', { class: 'scrim' }));
  document.body.replaceChildren(shell);

  function setMenu(open) {
    shell.classList.toggle('nav-open', open);
    menuButton.setAttribute('aria-expanded', String(open));
  }
  menuButton.addEventListener('click', () => setMenu(!shell.classList.contains('nav-open')));
  shell.querySelector('.scrim').addEventListener('click', () => setMenu(false));
  sidebar.addEventListener('click', (e) => e.target.closest('a') && setMenu(false));

  // Logging out in one tab logs out the others too.
  window.addEventListener('storage', (event) => {
    if (event.key === SESSION_KEY && !event.newValue) location.replace(pageUrl(START_PAGE));
  });

  // Refresh the saved user details in the background. A deactivated account gets a 401 here
  // and is sent to the login page by api.js.
  api
    .get('/api/auth/me')
    .then((fresh) => {
      updateUser(fresh);
      userName.textContent = fresh.fullName;
      userRole.textContent = humanize(fresh.role);
    })
    .catch(() => {});

  return main;
}
