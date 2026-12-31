// One area of dates or readings: its rows, and a bar with "Check changes" as soon as something is not saved.
import { h, render, confirmDialog, toast } from '../ui.js';
import { call } from './session.js';
import { S, discard, isDirty, loadAll, setArea } from './state.js';
import { button, sayTime } from './parts.js';
import { errorDialog, review } from './review.js';

/** A course is named as "Courses A2:", a week as "(week 3)" or "Week 3,"; a session only by "there is no session on …". */
const ABOUT = {
  courses: (w, changes) => changes.some((c) => w.startsWith(`Courses ${c.key}:`)),
  sessions: (w) => /^Sessions|no session/.test(w),
  weeks: (w, changes) => changes.some((c) => new RegExp(`\\bweek ${c.key}\\b`, 'i').test(w)),
};

/** body(rows, onEdit, redraw): the form. onEdit: after typing; redraw(i): after a row came, went or moved; i gets the focus. */
export function areaSection(app, { area, title, lead, body }) {
  const list = h('div', { class: 'adm-rows' }), since = h('p', { class: 'small muted' });
  const head = h('h2', { tabindex: '-1', text: title });
  const reload = { label: 'Load the newest data (what you typed here is lost)', run: async () => {
    discard(area);
    try { await loadAll(); } catch (err) { errorDialog(title, err); }
    app.redraw();
  } };
  const check = button('Check changes', 'check', () => review({
    btn: check, title: `${title}: check, then save`,
    check: () => call('content_check', { area, rows: S.draft[area], seen: S.seen[area] }),
    save: () => call('content_save', { area, rows: S.draft[area], seen: S.seen[area] }),
    done: (r) => { setArea(area, r.area); draw(); toast('Saved. Learners see it within about a minute.', 'ok'); app.changed(); head.focus(); },
    reload, about: ABOUT[area],
  }), { cls: 'btn-primary' });
  const undo = button('Discard', null, async () => {
    if (!(await confirmDialog({ title: 'Discard your changes?', body: `${title}: everything goes back to what is saved now.`, confirm: 'Discard', cancel: 'Keep editing', danger: true }))) return;
    discard(area); draw(); head.focus();
  }, { cls: 'btn-ghost' });
  const bar = h('div', { class: 'adm-bar', role: 'group', 'aria-label': `${title}: not saved` }, h('b', { class: 'ink', text: 'Not saved yet' }), h('span', { class: 'spacer' }), undo, check);
  const onEdit = () => { bar.hidden = !isDirty(area); app.changed(); };
  function draw(focusRow) {
    render(list, body(S.draft[area], onEdit, draw));
    since.textContent = S.since[area] ? `This page is in charge here since ${sayTime(S.since[area])}. The Sheet no longer changes it.` : 'The Sheet is still in charge here. From your first save on this page, the page is.';
    onEdit();
    if (Number.isInteger(focusRow)) { const row = list.querySelectorAll('details.adm-fold')[focusRow]; const x = row && row.querySelector('input, select'); if (x) x.focus(); }
    else if (focusRow === undefined && document.activeElement === document.body && app.ready) head.focus({ preventScroll: true });
  }
  draw(null);
  return h('section', { class: 'card pad adm-area', dataset: { area } }, h('div', { class: 'stack sm' }, head, h('p', { class: 'muted', text: lead }), since), list, bar);
}
