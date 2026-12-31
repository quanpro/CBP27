// Form parts and words of the admin page. English only: it is a tool for the owner, not a page for learners.
import { h, icon } from '../ui.js';
import { safeDocUrl } from '../library.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const moment = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
/** "Tue, 25 May 2027": with the weekday, so that a day and a month in the wrong order are noticed. */
export function sayDate(v) {
  if (!DATE.test(v || '')) return v || '';
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? v : day.format(d);
}
export const sayTime = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? v : moment.format(d); };
export const isOn = (v) => v === true || String(v).toUpperCase() === 'TRUE';

export const LABELS = {
  online_from: 'Online from', online_to: 'Online to', checkpoint_close: 'Checkpoint closes', forum_date: 'Forum', field_until: 'Field work until',
  date: 'Date', kind: 'Kind', courses: 'Courses', title_en: 'Title (English)', title_vi: 'Title (Vietnamese)', start: 'Start', end: 'End', place: 'Place',
  note_en: 'Note (English)', note_vi: 'Note (Vietnamese)', active: 'Active', week: 'Week', labs: 'Labs', boss: 'Boss simulator', opens: 'Opens', due: 'Due',
  pack_url: 'Pack link', submit_url: 'Form link', key_url: 'Answer key link', key_from: 'Answer key from', readings: 'Readings',
  display_name: 'Full name', preferred_name: 'Name shown in the Hub', role_area: 'Role area', is_manager: 'Is a manager', manager_code: 'Manager', roles: 'Roles',
  p3_module: 'Part 3 module', certificate: 'Certificate',
  // from Excel: courses and episodes
  order: 'Place in the list', cycle: 'Cycle', open: 'Open', hidden: 'Hidden from learners', blink_url: 'Blink link', embed_url: 'Link to play here', course: 'Course', ep: 'Episode', minutes: 'Minutes',
  ...Object.fromEntries([['name', 'Name'], ['promise', 'Promise'], ['problem', 'Problem'], ['used_at', 'Used at'], ['self', 'Self-rating'], ...[1, 2, 3, 4, 5, 6].map((n) => [`obj${n}`, `Objective ${n}`]),
    ['forum_title', 'Forum title'], ['forum_text', 'Forum text'], ['field', 'Field assignment'], ['evidence', 'Evidence'], ['kpi', 'KPI'], ['ideas', 'Ideas'], ['try', 'Try'],
  ].flatMap(([k, label]) => [[`${k}_en`, `${label} (English)`], [`${k}_vi`, `${label} (Vietnamese)`]])),
};
/** A message of the server in the words of this page: "forum_date (2027-05-25)" → "Forum (Tue, 25 May 2027)". */
export const inWords = (s) => String(s).replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g, (k) => (LABELS[k] ? `"${LABELS[k]}"` : k)).replace(/\b\d{4}-\d{2}-\d{2}\b/g, sayDate).replace(/^Courses ([A-Z0-9]+):/, '$1:');
export const KINDS = { forum: 'Forum', kickoff: 'Kick-off', pitch: 'Pitch Day', warroom: 'War Room', other: 'Other' };
export const ROLE_AREAS = { demand: 'Demand', supply: 'Supply', materials: 'Materials', cs: 'Customer service' };

let ids = 0;
const nextId = () => `f${ids += 1}`;
export function field(label, input, { hint, hideLabel, extra } = {}) {
  input.id ||= nextId();
  const hintId = hint ? `${input.id}-hint` : null;
  if (hintId) input.setAttribute('aria-describedby', hintId);
  return h('div', { class: 'field' }, h('label', { for: input.id, class: hideLabel ? 'adm-wide-hidden' : null, text: label }), input, extra || null,
    hint ? h('p', { class: 'hint', id: hintId, text: hint }) : null);
}
/** An input that keeps o[k] up to date. */
export function text(o, k, onEdit, { type = 'text', max = 500, area = false, ...more } = {}) {
  const el = h(area ? 'textarea' : 'input', { class: area ? 'textarea adm-note' : 'input', type: area ? null : type, maxlength: type === 'number' ? null : max, autocomplete: 'off', value: area ? null : o[k] || '', text: area ? o[k] || '' : null, ...more });
  el.addEventListener('input', () => { o[k] = el.value; onEdit(); });
  return el;
}
export function dateField(o, k, label, onEdit, opts = {}) {
  const readable = !o[k] || DATE.test(o[k]); // a text that is no date is shown as it is, not as an empty box
  const el = text(o, k, onEdit, { type: readable ? 'date' : 'text' });
  const said = h('span', { class: 'adm-day', 'aria-hidden': 'true', text: sayDate(o[k]) });
  el.addEventListener('input', () => { said.textContent = sayDate(el.value); });
  return field(label, el, { ...opts, extra: said });
}
export function linkField(o, k, label, onEdit, opts = {}) {
  const open = h('a', { class: 'adm-open', target: '_blank', rel: 'noopener noreferrer' }, 'Open the link', icon('external', 'sm'));
  const show = () => { const u = safeDocUrl(o[k]); open.hidden = !u; if (u) open.href = u; else open.removeAttribute('href'); };
  const el = text(o, k, () => { show(); onEdit(); }, { type: 'url', max: 2000, inputmode: 'url', autocapitalize: 'off', spellcheck: 'false' });
  show();
  return field(label, el, { ...opts, extra: open });
}
export function select(o, k, options, onEdit) {
  const el = h('select', { class: 'select' }, options.map(([value, label]) => h('option', { value, text: label })));
  el.value = o[k] || '';
  el.addEventListener('change', () => { o[k] = el.value; onEdit(); });
  return el;
}
/** on/off: what is stored for a ticked and an empty box. */
export function tick(o, k, label, onEdit, { on = 'TRUE', off = 'FALSE', hint } = {}) {
  const id = nextId();
  const el = h('input', { type: 'checkbox', id, checked: isOn(o[k]), 'aria-describedby': hint ? `${id}-hint` : null });
  el.addEventListener('change', () => { o[k] = el.checked ? on : off; onEdit(); });
  return h('div', { class: 'adm-tick' }, h('label', { class: 'check' }, el, h('span', { class: 'ink', text: label })), hint ? h('p', { class: 'hint small muted', id: `${id}-hint`, text: hint }) : null);
}
/** Several choices in one text, such as "A2 A3". */
export function ticks(o, k, label, options, onEdit, { join = ' ', hint } = {}) {
  const id = nextId(), have = () => String(o[k] || '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  return h('fieldset', { class: 'adm-ticks', 'aria-describedby': hint ? id : null }, h('legend', { class: 'label', text: label }),
    h('div', { class: 'row tight' }, options.map(([value, name, title]) => {
      const el = h('input', { type: 'checkbox', value, checked: have().includes(value) });
      el.addEventListener('change', () => {
        const now = new Set(have());
        if (el.checked) now.add(value); else now.delete(value);
        o[k] = [...options.map(([v]) => v).filter((v) => now.has(v)), ...[...now].filter((v) => !options.some(([x]) => x === v))].join(join);
        onEdit();
      });
      return h('label', { class: 'adm-pill', title: title || null }, el, h('span', { text: name }), title ? h('span', { class: 'sr-only', text: ` ${title}` }) : null);
    })), hint ? h('p', { class: 'hint small muted', id, text: hint }) : null);
}
export const button = (label, ic, onclick, { cls = 'btn-secondary', ...more } = {}) => h('button', { class: `btn ${cls}`, type: 'button', onclick, ...more }, ic ? icon(ic, 'sm') : null, h('span', { text: label }));
export const callout = (kind, ic, ...body) => h('div', { class: `callout ${kind}`, role: kind === 'bad' ? 'alert' : null }, icon(ic), h('div', { class: 'stack sm grow' }, body));
/** Waits for a job with the button off. */
export async function busy(btn, job) {
  btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  try { return await job(); } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
}
