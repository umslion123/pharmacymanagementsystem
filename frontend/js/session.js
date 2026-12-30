// Remembers who is logged in. The token lives in the browser's localStorage so a
// refresh (or a second tab) keeps you logged in until the token expires (8 hours).
import { pageUrl } from './config.js';

export const SESSION_KEY = 'pms.session';

let memorySession = null; // only used if the browser refuses to store anything

function read() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : memorySession;
  } catch {
    return memorySession;
  }
}

function write(session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    memorySession = null;
  } catch {
    memorySession = session;
  }
}

function toMillis(value) {
  if (typeof value === 'number') return value < 1e11 ? value * 1000 : value;
  const t = Date.parse(value);
  return Number.isNaN(t) ? 0 : t;
}

/** Stores the answer of POST /api/auth/login. */
export function saveSession(login) {
  write({ token: login.accessToken, expiresAt: login.expiresAt, user: login.user });
}

/** The current session, or null when nobody is logged in or the token has expired. */
export function getSession() {
  const s = read();
  if (!s || typeof s.token !== 'string' || !s.user || !s.user.role) return null;
  if (toMillis(s.expiresAt) <= Date.now()) {
    clearSession();
    return null;
  }
  return s;
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function getUser() {
  return getSession()?.user ?? null;
}

/** Replaces the saved user details (after /api/auth/me returns fresh ones). */
export function updateUser(user) {
  const s = getSession();
  if (s) write({ ...s, user });
}

export function clearSession() {
  memorySession = null;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* nothing to do */
  }
}

/** The start screen, where you choose Pharmacist Login or Admin Login. */
export const START_PAGE = 'index.html';

/** Each role has its own login page. */
export function loginPageFor(role) {
  return role === 'ADMIN' ? 'admin-login.html' : 'pharmacist-login.html';
}

/** The first page each role sees after logging in. */
export function homeFor(role) {
  return role === 'ADMIN' ? 'admin/dashboard.html' : 'pharmacist/dashboard.html';
}

export function goHome(role) {
  location.replace(pageUrl(homeFor(role)));
}
