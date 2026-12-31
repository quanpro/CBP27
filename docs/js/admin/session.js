// Sign-in and calls of the admin page (cbp27-backend/docs/admin_page.md, sections 3 and 4).
// Google sends the owner back with an identity token in the address, after the "#". It is taken out of the address at once
// and kept in memory only: closing or reloading the page signs out.
import { ADMIN_URL, ADMIN_CLIENT_ID } from '../../config.js';
import { ApiError } from '../api.js';
import { h, modal } from '../ui.js';

const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth';
const SIGNIN_KEY = 'hub.admin.signin', LOCAL_KEY = 'hub.admin.url', CHANNEL = 'hub.admin.signin', AGAIN = 'again-';
const isLocal = (host) => ['localhost', '127.0.0.1'].includes(host);

function ss(key, value) {
  try { if (value === undefined) return sessionStorage.getItem(key); if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch (e) { /* storage blocked */ }
  return null;
}

// Local tests: ?admin=http://localhost:8787/admin, honoured only on localhost and only for localhost. That server also
// stands in for Google's sign-in page (cbp27-backend/tests/hub/server.mjs).
const local = (() => {
  if (!isLocal(location.hostname)) return '';
  const asked = new URLSearchParams(location.search).get('admin');
  if (asked) ss(LOCAL_KEY, asked);
  try { const u = new URL(ss(LOCAL_KEY) || ''); return isLocal(u.hostname) ? u.href : ''; } catch (e) { return ''; }
})();
export const isSetUp = () => !!local || !!(ADMIN_URL && ADMIN_CLIENT_ID);

// ---- Sign-in ----
let token = '', expires = 0;
let account = '';

const random = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
function claimsOf(jwt) {
  try {
    const bin = atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  } catch (e) { return null; }
}
/** Only to know when it ends and that it answers our own question. Whether it is real is checked by the function. */
function accept(jwt, nonce) {
  const c = claimsOf(jwt);
  if (!c || !nonce || c.nonce !== nonce) return false;
  token = jwt; expires = Number(c.exp) * 1000; account = String(c.email || '');
  return true;
}
function addressOf({ state, nonce }) {
  const u = new URL(local ? new URL('/__dev/google', local) : GOOGLE);
  const q = { client_id: ADMIN_CLIENT_ID || 'local-test', redirect_uri: location.origin + location.pathname, response_type: 'id_token', scope: 'openid email', state, nonce };
  if (account) q.login_hint = account; else q.prompt = 'select_account';
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return u.href;
}

export function signIn() {
  const ask = { state: random(), nonce: random() };
  ss(SIGNIN_KEY, JSON.stringify(ask));
  location.assign(addressOf(ask));
}

const FAILED = 'The sign-in did not work. Please try again.';
/** What the address brings from Google: {in: true} | {error} | {handedOver: true} (this tab only renewed the sign-in of another) | {}. */
export function takeSignIn() {
  const back = new URLSearchParams(location.hash.slice(1));
  if (!back.has('state')) return {};
  history.replaceState(null, '', location.pathname);
  const state = back.get('state'), jwt = back.get('id_token') || '', refused = back.get('error');
  if (state.startsWith(AGAIN)) {
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage({ state, jwt, refused });
    setTimeout(() => { ch.close(); window.close(); }, 150);
    return { handedOver: true };
  }
  let ask = null;
  try { ask = JSON.parse(ss(SIGNIN_KEY)); } catch (e) { /* unreadable */ }
  ss(SIGNIN_KEY, null);
  if (refused) return { error: refused === 'access_denied' ? 'The sign-in was cancelled.' : `Google refused the sign-in (${refused.slice(0, 60)}).` };
  return ask && ask.state === state && accept(jwt, ask.nonce) ? { in: true } : { error: FAILED };
}

let renewing = null;
/** After an hour the sign-in ends. It is renewed in a second tab, so that nothing typed here is lost. → true | false */
function renew() {
  renewing ||= new Promise((resolve) => {
    const ask = { state: AGAIN + random(), nonce: random() };
    const ch = new BroadcastChannel(CHANNEL);
    const err = h('p', { class: 'adm-err', role: 'alert' });
    let done = false;
    const go = h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
      const tab = window.open(addressOf(ask));
      if (tab) tab.opener = null; else err.textContent = 'The browser blocked the new tab. Allow pop-ups for this site and try again.';
    } }, 'Sign in again');
    const dlg = modal({
      title: 'Please sign in again', dismissable: false,
      body: h('div', { class: 'stack sm' }, h('p', { text: 'A sign-in lasts one hour. Google opens in a new tab; then come back here. What you typed stays.' }), err),
      actions: [h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close() }, 'Not now'), go],
    });
    ch.onmessage = ({ data }) => {
      if (!data || data.state !== ask.state) return;
      if (accept(String(data.jwt || ''), ask.nonce)) { done = true; dlg.close(); } else err.textContent = FAILED;
    };
    dlg.addEventListener('close', () => { ch.close(); renewing = null; resolve(done); });
    go.focus();
  });
  return renewing;
}

// ---- Calls ----
const CHANGES = new Set(['content_save', 'person_save', 'person_add', 'pin_reset', 'lock_clear', 'undo', 'excel_publish', 'baseline_set']);

async function post(payload) {
  try {
    const res = await fetch(local || ADMIN_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), cache: 'no-store', credentials: 'omit' });
    return await res.json();
  } catch (e) {
    throw new ApiError('network', CHANGES.has(payload.action)
      ? 'No answer arrived. The change may or may not have been saved. Check your connection, then load the page\'s data again and look.'
      : 'No answer arrived. Check your connection and try again.');
  }
}

export async function call(action, params = {}) {
  for (let again = false; ; again = true) {
    if (Date.now() > expires - 15000 && !(await renew())) throw new ApiError('unauthorized', 'You are not signed in any more. Nothing was saved.');
    const r = await post({ ...params, action, token });
    if (r && r.ok) return r;
    const { code = 'server_error', message = 'The answer could not be read.', ...extra } = (r && r.error) || {};
    if (code !== 'unauthorized' || again) throw new ApiError(code, message, extra);
    expires = 0; // Google's clock and ours differ, or the sign-in was withdrawn
  }
}
