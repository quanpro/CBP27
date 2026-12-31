// People: HR fields, new people, PINs and locks. Nobody is ever deleted.
import { h, render, icon, chip, modal, toast, confirmDialog } from '../ui.js';
import { call } from './session.js';
import { S, loadAll, setPerson } from './state.js';
import { LABELS, ROLE_AREAS, busy, button, callout, field, select, text, tick, ticks } from './parts.js';
import { errorBox, errorDialog, review } from './review.js';

const FIELDS = ['display_name', 'preferred_name', 'role_area', 'is_manager', 'manager_code', 'roles', 'active', 'p3_module', 'certificate'];
const ROLE = { learner: 'Learner', manager: 'Manager', panel: 'Judge', admin: 'Hub admin', test: 'Test account' };
const filter = { q: '', show: 'active' };
const SHOW = {
  active: ['Active', (p) => p.active], inactive: ['Not active', (p) => !p.active], locked: ['Locked', (p) => p.locked], all: ['Everybody', () => true],
};
const flat = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

const statusChips = (p) => [
  p.active ? null : chip('Not active', 'warn'), p.locked ? chip('Locked', 'bad', 'lock') : null, p.has_pin ? null : chip('No PIN', 'warn'),
  p.is_test ? chip('Test') : null, p.active && !p.is_test && p.notice === 'none' ? chip('Not started') : null,
];

/** The PIN is in this one box and nowhere else. */
function pinBox(p, pin) {
  const said = h('span', { class: 'small', role: 'status' });
  const dlg = modal({
    title: `PIN for ${p.display_name}`, dismissable: false,
    body: h('div', { class: 'stack' }, h('p', { class: 'adm-pin num', 'aria-label': `PIN ${[...pin].join(' ')}`, text: pin }),
      h('p', { text: 'It is shown only now. Give it to them in person or by phone. They choose their own PIN at the next sign-in.' }), said),
    actions: [
      navigator.clipboard ? button('Copy', 'file', async () => { try { await navigator.clipboard.writeText(pin); said.textContent = 'Copied.'; } catch (e) { said.textContent = 'Copying did not work. Please write it down.'; } }, { cls: 'btn-ghost' }) : null,
      button('I have it, close', 'check', () => dlg.close(), { cls: 'btn-primary' })].filter(Boolean),
  });
}

function form(d, code, onEdit) {
  const bosses = S.people.filter((p) => p.code !== code && ((p.active && p.is_manager) || p.code === d.manager_code));
  if (d.manager_code && !bosses.some((p) => p.code === d.manager_code)) bosses.push({ code: d.manager_code, display_name: '(not on the Roster)' });
  return [
    h('div', { class: 'grid cols-2' }, field(LABELS.display_name, text(d, 'display_name', onEdit, { max: 100 })), field(LABELS.preferred_name, text(d, 'preferred_name', onEdit, { max: 100 }), { hint: 'Empty: taken from the full name.' })),
    h('div', { class: 'grid cols-2' },
      field(LABELS.role_area, select(d, 'role_area', [['', 'Choose…'], ...S.choices.role_area.map((x) => [x, ROLE_AREAS[x] || x])], onEdit)),
      field(LABELS.manager_code, select(d, 'manager_code', [['', 'Nobody'], ...bosses.map((p) => [p.code, `${p.display_name} (${p.code})`])], onEdit))),
    ticks(d, 'roles', LABELS.roles, S.choices.roles.map((r) => [r, ROLE[r] || r]), onEdit, { join: ';' }),
    tick(d, 'is_manager', 'Is a manager: other people can report to them', onEdit, { on: true, off: false }),
    h('div', { class: 'grid cols-2' },
      field(LABELS.p3_module, select(d, 'p3_module', [['', 'By role area'], ...S.choices.p3_module.map((x) => [x, x])], onEdit)),
      field(LABELS.certificate, select(d, 'certificate', [['', 'None'], ...S.choices.certificate.map((x) => [x, x[0].toUpperCase() + x.slice(1)])], onEdit))),
  ];
}

function personDialog({ title, body, actions, isDirty }) {
  const dlg = modal({ title, body, actions });
  dlg.classList.add('adm-dialog');
  dlg.closeAsk = async () => {
    if (!isDirty() || await confirmDialog({ title: 'Close without saving?', body: 'What you changed here is lost.', confirm: 'Close', cancel: 'Keep editing', danger: true })) dlg.close();
  };
  dlg.addEventListener('cancel', (e) => { if (e.target === dlg && isDirty()) { e.preventDefault(); dlg.closeAsk(); } });
  return dlg;
}

function editPerson(app, code) {
  const p = S.people.find((x) => x.code === code);
  const was = Object.fromEntries(FIELDS.map((k) => [k, p[k]])), d = { ...was };
  const changed = () => Object.fromEntries(FIELDS.filter((k) => d[k] !== was[k]).map((k) => [k, d[k]]));
  const isDirty = () => Object.keys(changed()).length > 0;
  const after = (person) => { setPerson(person); app.redraw(); };
  const reload = { label: 'Load the newest data (what you typed here is lost)', run: async () => { dlg.close(); try { await loadAll(); app.redraw(); } catch (err) { errorDialog(title, err); } } };
  const title = `${p.display_name || code} (${code})`;
  const save = button('Check changes', 'check', () => review({
    btn: save, title: `${title}: check, then save`,
    check: () => call('person_check', { code, fields: changed(), seen: p.seen }),
    save: () => call('person_save', { code, fields: changed(), seen: p.seen }),
    done: (r) => { after(r.person); dlg.close(); toast('Saved.', 'ok'); }, reload,
  }), { cls: 'btn-primary', disabled: true });
  const onEdit = () => { save.disabled = !isDirty(); };
  const signin = h('div', { class: 'panel stack sm' });
  const drawSignin = (x) => {
    const wrong = h('div');
    const ask = async (btn, q, action, then) => {
      if (!(await confirmDialog({ cancel: 'Cancel', ...q }))) return;
      try { then(await busy(btn, () => call(action, { code }))); } catch (err) { render(wrong, errorBox(err)); }
    };
    const reset = button(x.has_pin ? 'Reset PIN' : 'Give a PIN', 'key', () => ask(reset, { title: `New PIN for ${p.display_name}?`, body: 'The old PIN stops working and they are signed out on every device. The new PIN is shown once.', confirm: 'Make a new PIN' }, 'pin_reset', (r) => { after(r.person); drawSignin(r.person); pinBox(r.person, r.pin); }));
    const unlock = x.locked ? button('Clear the lock', 'lock', () => ask(unlock, { title: 'Clear the lock?', body: 'They can try again at once, with the PIN they have.', confirm: 'Clear the lock' }, 'lock_clear', (r) => { after(r.person); drawSignin(r.person); toast('The lock is cleared.', 'ok'); })) : null;
    render(signin, h('h4', { text: 'Sign-in' }),
      h('p', { class: 'small', text: [x.has_pin ? (x.must_change_pin ? 'Has a PIN that we gave; must choose their own.' : 'Has their own PIN.') : 'Has no PIN yet.', { ok: 'Has accepted the privacy notice.', old: 'Has accepted an older privacy notice only.' }[x.notice] || 'Has not accepted the privacy notice yet.', x.locked ? (x.locked === 'until cleared' ? 'Locked until you clear it.' : 'Locked for a short time after wrong PINs.') : ''].join(' ') }),
      h('div', { class: 'row' }, reset, unlock), wrong);
  };
  drawSignin(p);
  const dlg = personDialog({
    title, isDirty,
    body: h('div', { class: 'stack' }, form(d, code, onEdit),
      tick(d, 'active', 'Active: can sign in', onEdit, { on: true, off: false, hint: 'Untick to deactivate. They are signed out at the next click. Their results stay; nobody is deleted.' }),
      signin,
      h('p', { class: 'small muted', text: p.added_on_page ? 'Added on this page.' : p.page_fields.length ? `Changed on this page, so the Sheet no longer changes it: ${p.page_fields.map((k) => LABELS[k]).join(', ')}.` : 'Everything here still comes from the Sheet. A field that you change belongs to this page from then on.' })),
    actions: [button('Close', null, () => dlg.closeAsk(), { cls: 'btn-ghost' }), save],
  });
}

function addPerson(app) {
  const d = { code: '', lang: 'en', display_name: '', preferred_name: '', role_area: '', is_manager: false, manager_code: '', roles: 'learner', p3_module: '', certificate: '' };
  const wrong = h('div'), isDirty = () => !!(d.code || d.display_name);
  const send = (action) => { const { code, lang, ...fields } = d; return call(action, { code: code.trim(), lang, fields }); };
  /** The code exists: say so here, and open that person. */
  const known = async (err) => {
    if (err.code !== 'exists') throw err;
    const code = d.code.trim().toUpperCase();
    render(wrong, callout('warn', 'info', h('b', { text: err.message }), h('div', null, button('Open this person', 'users', () => { dlg.close(); if (S.people.some((p) => p.code === code)) editPerson(app, code); }, { cls: 'btn-secondary btn-sm' }))));
    wrong.scrollIntoView({ block: 'nearest' });
    return null;
  };
  const save = button('Check', 'check', async () => {
    render(wrong);
    let first;
    try { first = await busy(save, () => send('person_add_check').catch(known)); } catch (err) { errorDialog('Add a person', err); return; }
    if (!first) return;
    review({
      btn: save, title: 'Add this person?', saveLabel: 'Add and show the PIN', check: async () => first, save: () => send('person_add'),
      done: (r) => { setPerson(r.person); app.redraw(); dlg.close(); pinBox(r.person, r.pin); },
      reload: { label: 'Load the newest data', run: async () => { dlg.close(); try { await loadAll(); app.redraw(); } catch (err) { errorDialog('Add a person', err); } } },
    });
  }, { cls: 'btn-primary' });
  const nothing = () => {};
  const dlg = personDialog({
    title: 'Add a person', isDirty,
    body: h('div', { class: 'stack' }, wrong,
      h('div', { class: 'grid cols-2' }, field('Employee code', text(d, 'code', nothing, { max: 20, autocapitalize: 'characters', spellcheck: 'false' }), { hint: 'It cannot be changed later: all results hang on it.' }),
        field('Language at the first sign-in', select(d, 'lang', [['en', 'English'], ['vi', 'Vietnamese']], nothing))),
      form(d, '', nothing)),
    actions: [button('Cancel', null, () => dlg.closeAsk(), { cls: 'btn-ghost' }), save],
  });
  dlg.querySelector('input').focus();
}

export function peoplePanel(el, app) {
  const list = h('ul', { class: 'adm-people' }), count = h('p', { class: 'small muted', role: 'status' });
  const draw = () => {
    const q = flat(filter.q).trim();
    const rows = S.people.filter((p) => SHOW[filter.show][1](p) && (!q || flat(`${p.display_name} ${p.preferred_name} ${p.code}`).includes(q)));
    count.textContent = rows.length === 1 ? '1 person' : `${rows.length} people`;
    render(list, rows.map((p) => h('li', null, h('button', { type: 'button', class: 'adm-person', dataset: { code: p.code }, onclick: () => editPerson(app, p.code) },
      h('span', { class: 'adm-person-name' }, h('b', { class: 'ink', text: p.display_name || '(no name)' }), h('span', { class: 'small muted', text: p.code })),
      h('span', { class: 'small', text: [ROLE_AREAS[p.role_area] || '', ...String(p.roles).split(/[^a-z]+/).filter((r) => r && r !== 'learner' && r !== 'test').map((r) => ROLE[r] || r)].filter(Boolean).join(' · ') }),
      h('span', { class: 'row tight' }, statusChips(p)), icon('chevron-right', 'sm')))));
  };
  const search = h('input', { class: 'input', type: 'search', value: filter.q, autocomplete: 'off', oninput: (e) => { filter.q = e.target.value; draw(); } });
  const show = h('select', { class: 'select', onchange: (e) => { filter.show = e.target.value; draw(); } }, Object.entries(SHOW).map(([v, [label]]) => h('option', { value: v, text: label })));
  show.value = filter.show;
  draw();
  render(el, h('section', { class: 'card pad adm-area', dataset: { area: 'people' } },
    h('div', { class: 'row between' }, h('h2', { tabindex: '-1', text: 'People' }), button('Add a person', 'users', () => addPerson(app))),
    h('div', { class: 'adm-find' }, field('Search by name or code', search), field('Show', show)), count, list));
}
