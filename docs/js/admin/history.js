// History: the last 50 changes per area, with Undo. An undo is a change of its own, so it can be undone too.
import { h, render, chip, confirmDialog, toast } from '../ui.js';
import { call } from './session.js';
import { isDirty, loadAll } from './state.js';
import { busy, button, callout, sayTime } from './parts.js';
import { changeList, errorDialog, errorBox } from './review.js';
import { nameList } from './excel.js';

const AREAS = [['courses', 'Course dates'], ['sessions', 'Sessions'], ['weeks', 'Weeks and readings'], ['people', 'People'], ['excel', 'Excel'], ['baseline', 'Baseline']];
const WHAT = { edit: 'Change', add: 'New person', many: 'From Excel', pin: 'PIN reset', lock: 'Lock cleared', switch: 'Baseline' };
let area = 'courses';

export function historyPanel(el, app) {
  const list = h('div', { class: 'stack' });
  const seg = h('div', { class: 'row tight', role: 'group', 'aria-label': 'Which changes' });
  const drawSeg = () => render(seg, AREAS.map(([a, label]) => h('button', { type: 'button', class: 'adm-seg', 'aria-pressed': String(a === area), dataset: { area: a }, onclick: () => { area = a; drawSeg(); seg.querySelector(`[data-area="${a}"]`).focus(); load(); }, text: label })));
  const name = () => AREAS.find(([a]) => a === area)[1];

  async function undo(e, btn) {
    const where = area;
    if (where !== 'people' && isDirty(where)) { errorDialog('Undo', { message: `You have changes in "${name()}" that are not saved. Save or discard them first.` }); return; }
    if (!(await confirmDialog({ title: 'Undo this change?', body: h('div', { class: 'stack sm' }, h('p', { text: e.what === 'add' ? 'The person is deactivated, not deleted.' : e.what === 'many' ? 'The old values come back. People who were new in this file are deactivated, not deleted.' : `Everything goes back to how it was before ${sayTime(e.at)}.${where === 'people' ? '' : ' Learners see it within about a minute.'}` })), confirm: 'Undo', cancel: 'Cancel' }))) return;
    try {
      const r = await busy(btn, () => call('undo', { area: where, n: e.n }));
      if (r.problems && r.problems.length) { errorDialog('Not undone', { message: r.problems.join(' ') }); return; }
      toast('Undone.', 'ok');
    } catch (err) { errorDialog('Not undone', err); if (err.code !== 'network') return; }
    try { await loadAll(); } catch (err) { errorDialog('Undo', err); }
    app.changed();
    if (el.isConnected && !el.hidden) load();
  }
  async function load() {
    const asked = area;
    render(list, h('p', { class: 'muted', role: 'status', text: 'Loading…' }));
    try {
      const { entries } = await call('history', { area: asked });
      if (asked !== area) return;
      render(list, entries.length ? h('ol', { class: 'adm-history' }, entries.map((e) => h('li', { dataset: { n: e.n } },
        h('div', { class: 'row between top' },
          h('div', { class: 'stack xs-gap' }, h('div', { class: 'row tight' }, h('b', { class: 'ink', text: e.undo_of ? `Undo of number ${e.undo_of}` : WHAT[e.what] || e.what }), h('span', { class: 'small muted', text: `number ${e.n}` }), e.undone ? chip('Undone', 'warn') : null),
            h('span', { class: 'small muted', text: `${sayTime(e.at)} · ${e.by}` })),
          e.can_undo ? button('Undo', 'refresh', (ev) => undo(e, ev.currentTarget), { cls: 'btn-secondary btn-sm', 'aria-label': `Undo number ${e.n}` }) : null),
        e.what === 'switch' ? h('p', { text: e.rows.map((r) => `${r.name}: ${r.after.open ? 'opened' : 'closed'}`).join(', ') }) : ['pin', 'lock'].includes(e.what) ? h('p', { text: e.rows.map((r) => `${r.name} (${r.key})`).join(', ') }) : h('details', null, h('summary', { class: 'small', text: e.rows.map((r) => r.name || r.key).join(', ') }), asked === 'excel' ? nameList(e.rows) : changeList(e.rows))))) : callout('info', 'info', h('p', { text: 'Nothing has been changed on this page yet.' })));
    } catch (err) { if (asked === area) render(list, errorBox(err), h('div', null, button('Try again', 'refresh', load))); }
  }
  drawSeg();
  render(el, h('section', { class: 'card pad adm-area', dataset: { area: 'history' } }, h('div', { class: 'stack sm' }, h('h2', { tabindex: '-1', text: 'History' }), h('p', { class: 'muted', text: 'The last 50 changes of each kind. A PIN is never kept here.' })), seg, list));
  load();
}
