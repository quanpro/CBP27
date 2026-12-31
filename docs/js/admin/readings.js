// Readings: the weeks of each course with their opening dates, up to six readings each, and pack, form and key where there
// is something to hand in.
import { h, render, chip, toast } from '../ui.js';
import { S, nameOf } from './state.js';
import { button, dateField, field, isOn, linkField, sayDate, text, tick, ticks } from './parts.js';
import { areaSection } from './area.js';
import { foldOf, openRow } from './dates.js';

const LAB = { think: 'Think lab', build: 'Build lab', ai: 'AI lab' };
const plus = (d, n) => { const x = new Date(`${d}T00:00:00Z`); if (!d || Number.isNaN(x.getTime())) return ''; x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const codesOf = (r) => String(r.courses || '').split(/[^A-Za-z0-9]+/).filter(Boolean);
const hasWork = (r) => r.labs !== 'none';
const newWeek = (x) => ({ page_id: '', week: '', courses: '', labs: 'none', title_en: '', title_vi: '', opens: '', due: '', pack_url: '', submit_url: '', key_url: '', key_from: '', note_en: '', note_vi: '', boss: 'FALSE', active: 'TRUE', readings: [], ...x });
const withWork = (r, on) => Object.assign(r, on ? { labs: '', boss: 'TRUE' } : { labs: 'none', boss: 'FALSE' });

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

function weekRow(r, rows, onEdit, redraw) {
  const sum = h('span', { class: 'adm-sum' });
  const drawSum = () => render(sum, h('b', { class: 'nowrap', text: `Week ${r.week || '?'}` }), h('span', { class: 'strong', text: codesOf(r).join(' ') || 'No course' }), h('span', { text: r.title_en || 'No title' }), r.opens ? h('span', { class: 'muted nowrap', text: `opens ${sayDate(r.opens)}` }) : null,
    chip(r.readings.length === 1 ? '1 reading' : `${r.readings.length} readings`, r.readings.length ? 'info' : ''), isOn(r.active) ? null : chip('Hidden', 'warn'));
  const edit = () => { drawSum(); onEdit(); };
  drawSum();
  const work = h('div', { class: 'stack' }), handIn = { on: hasWork(r) ? 'TRUE' : 'FALSE' };
  const drawWork = () => render(work, !hasWork(r) ? null : [
    dateField(r, 'due', 'Due', edit),
    ticks(r, 'labs', 'Labs', S.choices.labs.map((l) => [l, LAB[l] || l]), edit, { hint: 'None ticked: all three.' }),
    tick(r, 'boss', 'This week has a boss simulator', edit),
    linkField(r, 'pack_url', 'Pack link', edit),
    linkField(r, 'submit_url', 'Form link', edit, { hint: `Allowed: ${S.choices.form_hosts.join(', ')}` }),
    h('div', { class: 'grid cols-2' }, linkField(r, 'key_url', 'Answer key link', edit), dateField(r, 'key_from', 'Answer key from', edit, { hint: 'Empty: the key stays hidden.' })),
  ]);
  return foldOf(r, sum, () => { drawWork(); return [
    h('div', { class: 'adm-grid' },
      field('Week number', text(r, 'week', edit, { type: 'number', min: 1, max: 99, inputmode: 'numeric' })),
      dateField(r, 'opens', 'Opens', edit, { hint: 'Empty: open at once.' })),
    ticks(r, 'courses', 'Courses', S.names.map((c) => [c.code, c.code, c.name_en]), edit, { hint: 'More than one: these courses share this week, its date and its readings.' }),
    h('div', { class: 'grid cols-2' }, field('Title (English)', text(r, 'title_en', edit, { max: 160 })), field('Title (Vietnamese)', text(r, 'title_vi', edit, { max: 160 }))),
    readingList(r, edit),
    h('h4', { text: 'Exercises' }),
    tick(handIn, 'on', 'Learners hand in work this week', () => { withWork(r, isOn(handIn.on)); drawWork(); edit(); }, { hint: 'Pack, Microsoft Form, answer key and the record on the week card.' }),
    work,
    h('div', { class: 'grid cols-2' }, field('Note (English)', text(r, 'note_en', edit, { area: true, max: 600 })), field('Note (Vietnamese)', text(r, 'note_vi', edit, { area: true, max: 600 }))),
    tick(r, 'active', 'Show in the Hub', edit),
    h('div', null, button('Remove this week', 'x', () => { rows.splice(rows.indexOf(r), 1); redraw(); }, { cls: 'btn-ghost adm-remove' })),
  ]; });
}

// ---------------------------------------------------------------- several weeks at once

const gen = { courses: '', from: '', count: '', work: 'FALSE' };

/** The weeks that a course would get: after its last one; from the day it goes online to the day it closes. → {code, weeks | why} */
function planFor(code, rows) {
  const mine = rows.filter((r) => codesOf(r).includes(code)), last = mine.reduce((a, r) => (!a || Number(r.week) > Number(a.week) ? r : a), null);
  const c = S.draft.courses.find((x) => x.code === code) || {}, n = last ? Number(last.week) : 0, from = gen.from || (last ? plus(last.opens, 7) : c.online_from);
  if (!plus(from, 0)) return { code, why: 'has no day to start from. Choose the day its first new week opens.' };
  const until = plus(c.online_to, 0) ? Math.floor((Date.parse(c.online_to) - Date.parse(from)) / (7 * 86400000)) + 1 : 0, count = gen.count === '' ? until : Number(gen.count);
  if (gen.count === '' && count < 1) return { code, why: last && !gen.from ? 'has weeks up to the day it closes. Say how many more.' : 'closes before that day, or has no closing day. Say how many weeks.' };
  if (!Number.isInteger(count) || count < 1 || count > 52 || n + count > 99) return { code, why: 'can get 1 to 52 weeks at once.' };
  return { code, weeks: Array.from({ length: count }, (_, i) => withWork(newWeek({ week: String(n + i + 1), courses: code, title_en: `Week ${n + i + 1}`, title_vi: `Tuần ${n + i + 1}`, opens: plus(from, 7 * i), due: isOn(gen.work) ? plus(from, 7 * i + 6) : '' }), isOn(gen.work))) };
}

function generator(rows, done) {
  const plan = h('ul', { class: 'adm-lines', 'aria-live': 'polite' });
  const all = () => codesOf(gen).map((code) => planFor(code, rows));
  const add = button('Add these weeks', 'calendar', () => {
    const list = all().flatMap((p) => p.weeks || []);
    rows.push(...list);
    toast(`${list.length} ${list.length === 1 ? 'week' : 'weeks'} added here. Check changes, then save.`, 'ok');
    const codes = codesOf(gen);
    Object.assign(gen, { courses: '', from: '', count: '', work: 'FALSE' });
    done(codes);
  }, { cls: 'btn-primary' });
  const draw = () => {
    const now = all();
    render(plan, now.length ? now.map((p) => h('li', null, h('b', { text: p.code }), p.why ? h('span', { class: 'adm-err', text: ` ${p.why}` })
      : `: ${p.weeks.length === 1 ? `week ${p.weeks[0].week}` : `weeks ${p.weeks[0].week} to ${p.weeks.at(-1).week}`}, ${p.weeks.length === 1 ? 'opens' : 'one each week from'} ${sayDate(p.weeks[0].opens)}${p.weeks.length === 1 ? '' : ` to ${sayDate(p.weeks.at(-1).opens)}`}`)) : h('li', { class: 'muted', text: 'Tick a course to see what it gets.' }));
    add.disabled = !now.length || now.some((p) => p.why);
  };
  const el = foldOf(gen, h('span', { class: 'adm-sum' }, h('b', { text: 'Add weeks for a course' }), h('span', { class: 'muted', text: 'One a week, each with its own opening date' })), () => {
    draw();
    return [
      ticks(gen, 'courses', 'Courses', S.names.map((c) => [c.code, c.code, c.name_en]), draw, { hint: 'Each ticked course gets weeks of its own. You can change every week afterwards.' }),
      h('div', { class: 'adm-grid' },
        dateField(gen, 'from', 'First new week opens', draw, { hint: 'Empty: the day the course goes online, or a week after its last week.' }),
        field('How many weeks', text(gen, 'count', draw, { type: 'number', min: 1, max: 52, inputmode: 'numeric' }), { hint: 'Empty: until the course closes.' })),
      tick(gen, 'work', 'Learners hand in work in these weeks', draw),
      plan, h('div', null, add),
    ];
  });
  el.classList.add('adm-gen');
  return el;
}

// ---------------------------------------------------------------- the list

let shown = ''; // the course whose weeks are listed; '': all

function weekList(rows, onEdit, redraw) {
  const count = (code) => rows.filter((r) => codesOf(r).includes(code)).length;
  if (shown && !S.names.some((c) => c.code === shown)) shown = '';
  const visible = () => rows.filter((r) => !shown || codesOf(r).includes(shown));
  const list = h('div', { class: 'stack sm' });
  const draw = () => render(list, visible().length ? null : h('p', { class: 'muted', text: `${shown ? `${shown} has` : 'There is'} no week yet. Add weeks above: each shows on the course page, and its readings once it opens.` }), visible().map((r) => weekRow(r, rows, onEdit, redraw)));
  const pill = (code, label, title) => h('button', { class: 'adm-seg', type: 'button', title, 'aria-pressed': String(shown === code), onclick: (ev) => {
    shown = code;
    for (const b of ev.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget));
    draw();
  } }, label);
  draw();
  return h('div', { class: 'stack' },
    generator(rows, (codes) => { shown = codes.length === 1 ? codes[0] : ''; redraw(); }),
    h('div', { class: 'row tight', role: 'group', 'aria-label': 'Weeks of which course' }, pill('', `All · ${rows.length}`), S.names.map((c) => pill(c.code, `${c.code} · ${count(c.code)}`, nameOf(c.code)))),
    list,
    h('div', null, button('Add one week', 'calendar', () => {
      const mine = visible(), last = mine.reduce((a, r) => (!a || Number(r.week) >= Number(a.week) ? r : a), null) || {}, work = !!last.week && hasWork(last);
      const x = withWork(newWeek({ week: String((Number(last.week) || 0) + 1), courses: shown || last.courses || '', opens: plus(last.opens, 7), due: work ? plus(last.due, 7) : '' }), work);
      openRow(x); rows.push(x); redraw(visible().length - 1);
    })));
}

export function readingsPanel(el, app) {
  render(el, areaSection(app, { area: 'weeks', title: 'Weeks and readings', lead: 'Every course has its own weeks. A week shows on the course page; it opens on its date, and only then learners see its readings.', body: weekList }));
}
