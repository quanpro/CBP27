// Readings: the weeks of the program with their pack, form and key, and up to six readings each.
import { h, render, chip } from '../ui.js';
import { S } from './state.js';
import { button, dateField, field, isOn, linkField, sayDate, text, tick, ticks } from './parts.js';
import { areaSection } from './area.js';
import { foldOf, openRow } from './dates.js';

const LAB = { think: 'Think lab', build: 'Build lab', ai: 'AI lab' };
const plus7 = (d) => { const x = new Date(`${d}T00:00:00Z`); if (!d || Number.isNaN(x.getTime())) return ''; x.setUTCDate(x.getUTCDate() + 7); return x.toISOString().slice(0, 10); };

function readingList(w, edit) {
  const max = S.choices.readings_per_week, box = h('div', { class: 'stack sm' });
  function draw(focus) {
    const list = w.readings;
    const move = (i, by) => { list.splice(i + by, 0, ...list.splice(i, 1)); edit(); draw({ i: i + by, sel: by < 0 ? '.adm-up' : '.adm-down' }); };
    render(box, h('h4', { text: `Readings (${list.length} of ${max})` }),
      h('p', { class: 'hint small muted', text: `Learners see title and link only once the week is open. Links must start with https and be on: ${S.choices.doc_hosts.join(', ')}. Who may open a file is set in SharePoint, not here.` }),
      h('ol', { class: 'adm-readings' }, list.map((r, i) => h('li', { class: 'panel stack sm', 'aria-label': `Reading ${i + 1}` },
        h('div', { class: 'row between' }, h('b', { class: 'ink', text: `Reading ${i + 1}` }), h('div', { class: 'row tight' },
          button('Up', null, () => move(i, -1), { cls: 'btn-ghost adm-up', disabled: i === 0, 'aria-label': `Move reading ${i + 1} up` }),
          button('Down', null, () => move(i, 1), { cls: 'btn-ghost adm-down', disabled: i === list.length - 1, 'aria-label': `Move reading ${i + 1} down` }),
          button('Remove', 'x', () => { list.splice(i, 1); edit(); draw({ add: true }); }, { cls: 'btn-ghost adm-remove', 'aria-label': `Remove reading ${i + 1}` }))),
        h('div', { class: 'grid cols-2' }, field('Title (English)', text(r, 'title_en', edit, { max: 160 })), field('Title (Vietnamese)', text(r, 'title_vi', edit, { max: 160 }), { hint: 'Empty: the English title is shown.' })),
        linkField(r, 'url', 'Link', edit)))),
      h('div', null, button('Add a reading', 'book', () => { list.push({ title_en: '', title_vi: '', url: '' }); edit(); draw({ i: list.length - 1, sel: 'input' }); }, { cls: 'btn-secondary adm-add', disabled: list.length >= max })));
    if (!focus) return;
    const row = box.querySelectorAll('.adm-readings > li')[focus.i];
    const to = focus.add ? box.querySelector('.adm-add') : row && row.querySelector(focus.sel);
    if (to && !to.disabled) to.focus(); else if (row) row.querySelector('button:not([disabled])').focus();
  }
  draw();
  return box;
}

function weekRow(r, i, rows, onEdit, redraw) {
  const sum = h('span', { class: 'adm-sum' });
  const drawSum = () => render(sum, h('b', { class: 'nowrap', text: `Week ${r.week || '?'}` }), h('span', { text: r.title_en || 'No title' }), r.opens ? h('span', { class: 'muted nowrap', text: `opens ${sayDate(r.opens)}` }) : null,
    chip(r.readings.length === 1 ? '1 reading' : `${r.readings.length} readings`, r.readings.length ? 'info' : ''), isOn(r.active) ? null : chip('Hidden', 'warn'));
  const edit = () => { drawSum(); onEdit(); };
  drawSum();
  return foldOf(r, sum, () => [
    h('div', { class: 'adm-grid' },
      field('Week number', text(r, 'week', edit, { type: 'number', min: 1, max: 99, inputmode: 'numeric' })),
      dateField(r, 'opens', 'Opens', edit, { hint: 'Empty: open at once.' }), dateField(r, 'due', 'Due', edit)),
    ticks(r, 'courses', 'Courses', S.names.map((c) => [c.code, c.code, c.name_en]), edit),
    h('div', { class: 'grid cols-2' }, field('Title (English)', text(r, 'title_en', edit, { max: 160 })), field('Title (Vietnamese)', text(r, 'title_vi', edit, { max: 160 }))),
    readingList(r, edit),
    h('h4', { text: 'Exercises' }),
    ticks(r, 'labs', 'Labs', S.choices.labs.map((l) => [l, LAB[l] || l]), edit, { hint: 'None ticked: all three.' }),
    tick(r, 'boss', 'This week has a boss simulator', edit),
    linkField(r, 'pack_url', 'Pack link', edit),
    linkField(r, 'submit_url', 'Form link', edit, { hint: `Allowed: ${S.choices.form_hosts.join(', ')}` }),
    h('div', { class: 'grid cols-2' }, linkField(r, 'key_url', 'Answer key link', edit), dateField(r, 'key_from', 'Answer key from', edit, { hint: 'Empty: the key stays hidden.' })),
    h('div', { class: 'grid cols-2' }, field('Note (English)', text(r, 'note_en', edit, { area: true, max: 600 })), field('Note (Vietnamese)', text(r, 'note_vi', edit, { area: true, max: 600 }))),
    tick(r, 'active', 'Show in the Hub', edit),
    h('div', null, button('Remove this week', 'x', () => { rows.splice(i, 1); redraw(); }, { cls: 'btn-ghost adm-remove' })),
  ]);
}

function weekList(rows, onEdit, redraw) {
  return h('div', { class: 'stack sm' },
    rows.length ? null : h('p', { class: 'muted', text: 'There is no week yet. Add the first one: its readings show on the course page once the week opens.' }),
    rows.map((r, i) => weekRow(r, i, rows, onEdit, redraw)),
    h('div', null, button('Add a week', 'calendar', () => {
      const last = rows[rows.length - 1] || {};
      const x = { week: String(Math.max(0, ...rows.map((r) => Number(r.week) || 0)) + 1), courses: last.courses || '', labs: '', title_en: '', title_vi: '', opens: plus7(last.opens), due: plus7(last.due), pack_url: '', submit_url: '', key_url: '', key_from: '', note_en: '', note_vi: '', boss: 'TRUE', active: 'TRUE', readings: [] };
      openRow(x); rows.push(x); redraw(rows.length - 1);
    })));
}

export function readingsPanel(el, app) {
  render(el, areaSection(app, { area: 'weeks', title: 'Weeks and readings', lead: 'Each week shows on the page of its courses.', body: weekList }));
}
