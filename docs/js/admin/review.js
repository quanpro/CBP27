// Every change goes the same way: check (writes nothing) → this list of what changes → save.
import { h, render, modal, toast, icon } from '../ui.js';
import { LABELS, KINDS, ROLE_AREAS, busy, button, callout, inWords, isOn, sayDate } from './parts.js';
import { nameOf } from './state.js';

const DATES = new Set(['online_from', 'online_to', 'checkpoint_close', 'forum_date', 'field_until', 'date', 'opens', 'due', 'key_from']);
const SWITCHES = new Set(['active', 'boss', 'is_manager', 'open']);

function valueEl(k, v) {
  if (k === 'readings') {
    return v && v.length ? h('ol', { class: 'adm-read-list' }, v.map((r) => h('li', null, h('b', { text: r.title_en || '(no title)' }), r.title_vi ? ` · ${r.title_vi}` : '', h('br'), h('span', { class: 'xs adm-url', text: r.url })))) : 'none';
  }
  if (SWITCHES.has(k) && !(k === 'open' && !v)) return isOn(v) ? 'yes' : 'no';
  if (v === '' || v === null || v === undefined) return 'empty';
  return DATES.has(k) ? sayDate(v) : k === 'kind' ? KINDS[v] || v : k === 'role_area' ? ROLE_AREAS[v] || v : String(v);
}
const plain = (v) => JSON.stringify(v ?? '');

/** changes: [{key, name, before, after}] as the function and the history give them. */
export function changeList(changes) {
  return h('ul', { class: 'adm-changes' }, changes.map(({ key, name, before, after }) => {
    const what = !before ? 'New' : !after ? 'Removed' : 'Changed', kind = !before ? 'pass' : !after ? 'bad' : 'info';
    const keys = Object.keys(after || before || {}).filter((k) => !['page_id', 'code'].includes(k) && (before && after ? plain(before[k]) !== plain(after[k]) : ![plain(''), '[]'].includes(plain((after || before)[k]))));
    const title = nameOf(key) !== key ? `${key} · ${nameOf(key)}` : name && name !== key ? `${name}${/^[A-Z0-9_-]+$/.test(key) && !name.includes(key) ? ` (${key})` : ''}` : key;
    return h('li', null, h('div', { class: 'row tight' }, h('b', { class: 'ink', text: title }), h('span', { class: `chip ${kind}`, text: what })),
      h('dl', null, keys.map((k) => h('div', null, h('dt', { text: LABELS[k] || k }), h('dd', null,
        before && after ? [h('span', { class: 'adm-was' }, h('span', { class: 'sr-only', text: 'before: ' }), valueEl(k, before[k])), icon('arrow-right', 'sm'), h('span', { class: 'sr-only', text: 'after: ' })] : null,
        h('span', { class: 'adm-now' }, valueEl(k, (after || before)[k])))))));
  }));
}
const lines = (list) => h('ul', { class: 'adm-lines' }, list.map((x) => h('li', { text: inWords(x) })));

/** about(warning, changes): is it about something that changes here? The others are folded away. */
function resultEls(r, about) {
  const mine = r.warnings.filter((w) => about(w, r.changes)), other = r.warnings.length - mine.length;
  return [
    r.problems.length ? callout('bad', 'alert', h('b', { text: 'Not saved. Please correct this first:' }), lines(r.problems)) : null,
    r.effects && r.effects.length ? callout('info', 'info', h('b', { text: 'What learners notice' }), lines(r.effects)) : null,
    mine.length ? callout('warn', 'alert', h('b', { text: 'Please look at this. It does not stop the save.' }), lines(mine)) : null,
    r.changes.length ? changeList(r.changes) : null,
    other ? h('details', { class: 'adm-other' }, h('summary', { class: 'small muted', text: `${other} ${other === 1 ? 'warning' : 'warnings'} about what you did not change` }), lines(r.warnings.filter((w) => !mine.includes(w)))) : null,
  ];
}

/** What went wrong, with the way out where there is one. */
export function errorBox(err, reload) {
  const old = ['stale', 'changed_since', 'network'].includes(err.code) && reload;
  return callout('bad', 'alert', h('b', { text: err.message || 'Something went wrong. Please try again.' }), old ? h('div', null, button(old.label, 'refresh', old.run, { cls: 'btn-secondary btn-sm' })) : null);
}
export function errorDialog(title, err, reload) {
  const dlg = modal({ title, body: errorBox(err, reload && { ...reload, run: () => { dlg.close(); reload.run(); } }), actions: [button('Close', null, () => dlg.close(), { cls: 'btn-ghost' })] });
}

/**
 * btn: the button that asked; check() and save(): calls of the function; done(answer): after a save.
 * about: see resultEls. reload: {label, run}: offered when the data here is out of date.
 */
export async function review({ btn, title, check, save, saveLabel = 'Save', done, reload, about = () => true }) {
  let first;
  try { first = await busy(btn, check); } catch (err) { errorDialog(title, err, reload); return; }
  if (!first.problems.length && !first.changes.length) { toast('Nothing has changed.'); return; }
  const body = h('div', { class: 'stack' });
  const ok = button(saveLabel, 'check', async () => {
    try {
      const r = await busy(ok, save);
      if (r.problems.length) { show(r); return; }
      dlg.close();
      done(r);
    } catch (err) {
      render(body, errorBox(err, reload && { ...reload, run: () => { dlg.close(); reload.run(); } }), resultEls(first, about));
      if (reload && ['stale', 'network'].includes(err.code)) ok.hidden = true;
      dlg.scrollTop = 0;
    }
  }, { cls: 'btn-primary' });
  const show = (r) => { render(body, resultEls(r, about)); ok.hidden = r.problems.length > 0; };
  show(first);
  const dlg = modal({ title, body, actions: [button('Back', null, () => dlg.close(), { cls: 'btn-ghost' }), ok] });
  dlg.classList.add('adm-dialog');
  dlg.addEventListener('close', () => { if (btn.isConnected) btn.focus(); });
}
