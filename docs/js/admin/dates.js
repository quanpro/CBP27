// Dates: the five dates of each course, and the offline sessions.
import { h, render, icon, chip, codeBadge } from '../ui.js';
import { S, isHidden, nameOf } from './state.js';
import { KINDS, LABELS, button, dateField, field, isOn, sayDate, select, text, tick, ticks } from './parts.js';
import { areaSection } from './area.js';

const COURSE_DATES = ['online_from', 'online_to', 'checkpoint_close', 'forum_date', 'field_until'];

function courseRows(rows, onEdit) {
  return h('div', { class: 'adm-courses' },
    h('div', { class: 'adm-course adm-course-head', 'aria-hidden': 'true' }, h('span', { text: 'Course' }), COURSE_DATES.map((k) => h('span', { text: LABELS[k] }))),
    rows.map((r) => h('div', { class: 'adm-course', role: 'group', 'aria-label': `${r.code} ${nameOf(r.code)}`, dataset: { code: r.code } },
      h('div', { class: 'adm-course-name' }, codeBadge(r.code), h('span', { class: 'small strong', text: nameOf(r.code) }), isHidden(r.code) ? chip('Hidden', 'warn') : null),
      COURSE_DATES.map((k) => dateField(r, k, LABELS[k], onEdit, { hideLabel: true })))));
}

const open = new WeakSet();
export function foldOf(row, summary, body) {
  const el = h('details', { class: 'fold adm-fold', open: open.has(row) });
  const fill = () => { if (el.open && !el.dataset.full) { el.dataset.full = '1'; el.append(h('div', { class: 'pad stack' }, body())); } };
  el.append(h('summary', null, summary, icon('chevron-down', 'fold-chev')));
  el.addEventListener('toggle', () => { if (el.open) open.add(row); else open.delete(row); fill(); });
  fill();
  return el;
}
export const openRow = (row) => open.add(row);

function sessionRow(r, i, rows, onEdit, redraw) {
  const sum = h('span', { class: 'adm-sum' });
  const drawSum = () => render(sum, h('span', { class: 'muted', text: `${i + 1}.` }), h('span', { class: 'nowrap', text: sayDate(r.date) || 'No date' }), h('b', { text: r.title_en || KINDS[r.kind] || 'New session' }), isOn(r.active) ? null : chip('Hidden', 'warn'));
  const edit = () => { drawSum(); onEdit(); };
  drawSum();
  // a time box wants 09:00; anything else that the Sheet holds is shown as it is
  const time = (k) => { const v = /^\d:\d\d$/.test(r[k]) ? `0${r[k]}` : r[k] || ''; return text(r, k, edit, { type: !v || /^\d\d:\d\d$/.test(v) ? 'time' : 'text', value: v }); };
  return foldOf(r, sum, () => [
    h('div', { class: 'adm-grid' },
      dateField(r, 'date', 'Date', edit),
      field('Kind', select(r, 'kind', S.choices.session_kinds.map((k) => [k, KINDS[k] || k]), edit)),
      field('Start', time('start')), field('End', time('end'))),
    ticks(r, 'courses', 'Courses', S.names.map((c) => [c.code, c.code, c.name_en]), edit, { hint: 'None ticked: a session of the whole program.' }),
    h('div', { class: 'grid cols-2' }, field('Title (English)', text(r, 'title_en', edit)), field('Title (Vietnamese)', text(r, 'title_vi', edit))),
    field('Place', text(r, 'place', edit)),
    h('div', { class: 'grid cols-2' }, field('Note (English)', text(r, 'note_en', edit, { area: true })), field('Note (Vietnamese)', text(r, 'note_vi', edit, { area: true }))),
    tick(r, 'active', 'Show in the Hub', edit),
    h('div', { class: 'row' },
      button('Copy', 'file', () => { const x = { ...r, page_id: '' }; open.delete(r); openRow(x); rows.splice(i + 1, 0, x); redraw(i + 1); }, { cls: 'btn-ghost' }),
      button('Remove', 'x', () => { rows.splice(i, 1); redraw(); }, { cls: 'btn-ghost adm-remove' })),
  ]);
}

function sessionList(rows, onEdit, redraw) {
  return h('div', { class: 'stack sm' },
    rows.some((r) => isOn(r.active)) ? null : h('p', { class: 'small muted', text: 'Keep at least one session that is shown. Without any, the Hub shows the list from its own file.' }),
    rows.map((r, i) => sessionRow(r, i, rows, onEdit, redraw)),
    h('div', null, button('Add a session', 'calendar', () => {
      const x = { page_id: '', date: '', kind: 'forum', courses: '', title_en: '', title_vi: '', start: '13:30', end: '17:30', place: '', note_en: '', note_vi: '', active: 'TRUE' };
      openRow(x); rows.push(x); redraw(rows.length - 1);
    })));
}

export function datesPanel(el, app) {
  render(el,
    areaSection(app, { area: 'courses', title: 'Course dates', lead: 'The five dates of each course. To add a course, or to change many dates at once, use Excel.', body: (rows, onEdit) => [courseRows(rows, onEdit), h('div', null, button('Add a course with Excel', 'book', () => app.open('excel')))] }),
    areaSection(app, { area: 'sessions', title: 'Sessions', lead: 'Forums, kick-offs, Pitch Day and War Room, by date.', body: sessionList }));
}
