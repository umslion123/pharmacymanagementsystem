// Every call to the backend goes through here: it adds the login token, turns
// error answers into ApiError, and sends you back to the login page when the
// session is no longer valid.
import { API_BASE, pageUrl } from './config.js';
import { getSession, getToken, clearSession, loginPageFor } from './session.js';

const TIMEOUT_MS = 20000;

export class ApiError extends Error {
  /**
   * @param {number} status       HTTP status, or 0 when the server could not be reached
   * @param {string} message      text that is safe to show the user
   * @param {Object} fieldErrors  { fieldName: message } for invalid form fields
   */
  constructor(status, message, fieldErrors = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.redirecting = false; // true when we are already leaving for the login page
  }
}

const DEFAULT_MESSAGES = {
  400: 'The request was not valid.',
  401: 'Your session has expired. Please log in again.',
  403: 'You do not have permission to do this.',
  404: 'That item was not found.',
  409: 'That conflicts with existing data.',
};

function authHeaders(auth) {
  const token = auth ? getToken() : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function networkError(error) {
  const timedOut = error?.name === 'TimeoutError';
  return new ApiError(
    0,
    timedOut
      ? 'The server took too long to answer. Please try again.'
      : 'Cannot reach the server. Check that the backend is running.',
  );
}

/** Builds the ApiError for a failed answer. A 401 on a logged-in call also leaves for the login page. */
function failure(response, data, auth) {
  const message =
    data?.message ||
    DEFAULT_MESSAGES[response.status] ||
    (response.status >= 500 ? 'Something went wrong on the server. Please try again.' : 'The request failed.');
  const error = new ApiError(response.status, message, data?.fieldErrors ?? {});
  if (response.status === 401 && auth) {
    const role = getSession()?.user?.role; // read it before the session is cleared
    clearSession();
    error.redirecting = true;
    location.replace(pageUrl(`${loginPageFor(role)}?expired=1`));
  }
  return error;
}

async function readJson(response) {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function request(method, path, { query, body, auth = true } = {}) {
  const url = new URL(path, API_BASE);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  }

  const headers = { Accept: 'application/json', ...authHeaders(auth) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw networkError(error);
  }

  const data = await readJson(response);
  if (response.ok) return data;
  throw failure(response, data, auth);
}

/** GET that hands back the raw Response (for files and the live stream). */
async function fetchRaw(path, { accept, signal }) {
  let response;
  try {
    response = await fetch(new URL(path, API_BASE), { headers: { Accept: accept, ...authHeaders(true) }, signal });
  } catch (error) {
    if (error?.name === 'AbortError') throw error; // we cancelled it ourselves
    throw networkError(error);
  }
  if (response.ok) return response;
  throw failure(response, await readJson(response), true);
}

export const api = {
  get: (path, query) => request('GET', path, { query }),
  post: (path, body) => request('POST', path, { body }),
  put: (path, body) => request('PUT', path, { body }),
  patch: (path, body) => request('PATCH', path, { body }),
  del: (path) => request('DELETE', path),
  /**
   * Login is the one call that carries no token and must not redirect on 401.
   * Each role has its own endpoint, and the backend refuses a login for the other role.
   */
  login: (role, username, password) =>
    request('POST', role === 'ADMIN' ? '/api/auth/admin/login' : '/api/auth/pharmacist/login', { body: { username, password }, auth: false }),

  /** Downloads a file with the login token, e.g. a PDF invoice. Returns { blob, filename }. */
  async blob(path, accept = 'application/pdf') {
    const response = await fetchRaw(path, { accept, signal: AbortSignal.timeout(TIMEOUT_MS * 2) });
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    return { blob: await response.blob(), filename: match ? match[1] : null };
  },

  /** Opens a never-ending response (Server-Sent Events). The caller reads response.body and aborts via signal. */
  stream: (path, signal) => fetchRaw(path, { accept: 'text/event-stream', signal }),
};
