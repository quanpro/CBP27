// Excel: every part of the program in two files. The planning file has courses, episodes, sessions, weeks, readings and people; the other
// one has the questions. Download, change in Excel, check, publish. A file is read by the function and stored nowhere; this page keeps it
// only until the tab is left.
import { h, render, chip, modal, toast } from '../ui.js';
import { call } from './session.js';
import { S, dirtyAreas, loadAll } from './state.js';
import { busy, button, callout, sayTime } from './parts.js';
import { changeList, errorBox, errorDialog } from './review.js';

const TABS = {
  Courses: 'dates, order and texts of the courses', Episodes: 'videos of a course', Sessions: 'forums, kick-offs, Pitch Day', Weeks: 'what opens when', Readings: 'texts of a week', People: 'who takes part',
  Items: 'questions of the courses', Cases: 'texts that questions refer to', BaselineItems: 'questions of the baseline', Exhibits: 'charts and tables',
};
const MAX_FILE = 2e6, XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
const lines = (list) => h('ul', { class: 'adm-lines' }, list.map((x) => h('li', { text: x })));

/** rows: [{tab | key, added: [name], removed: [name], changed: [{name, columns}], moved}] from a check or from the history: names only, never a text or an answer. */
export function nameList(rows) {
  const part = (label, kind, list) => (list.length ? h('div', null, h('dt', null, chip(label, kind), ` ${list.length}`), h('dd', { text: list.join(', ') })) : null);
  return h('ul', { class: 'adm-changes' }, rows.map((r) => h('li', null, h('b', { class: 'ink', text: r.tab || r.key }),
    h('dl', null, part('New', 'pass', r.added), part('Removed', 'bad', r.removed), part('Changed', 'info', r.changed.map((c) => `${c.name} (${c.columns.join(', ')})`)),
      r.moved ? h('div', null, h('dt', { text: 'Order' }), h('dd', { text: 'The rows stand in another order.' })) : null))));
}

/** One sheet of the planning file: how many rows, and what changes in each. A long list is folded. */
function sheetChanges({ tab, rows }) {
  const n = (is) => rows.filter(is).length, added = n((r) => !r.before), removed = n((r) => !r.after), changed = rows.length - added - removed;
  return h('details', { class: 'fold adm-fold', open: rows.length <= 6, dataset: { changes: tab } },
    h('summary', null, h('span', { class: 'adm-sum' }, h('b', { class: 'ink', text: tab }),
      added ? chip(`${added} new`, 'pass') : null, changed ? chip(`${changed} changed`, 'info') : null, removed ? chip(`${removed} removed`, 'bad') : null)),
    h('div', { class: 'pad' }, changeList(rows)));
}

const base64 = (file) => new Promise((done, failed) => {
  const r = new FileReader();
  r.onload = () => done(String(r.result).split(',')[1] || '');
  r.onerror = () => failed(new Error('The file could not be read. Choose it again.'));
  r.readAsDataURL(file);
});

/** The PINs of new people: in this one box and nowhere else. */
function pinList(pins) {
  const said = h('p', { class: 'small', role: 'status' });
  const copy = button('Copy the list', 'file', async () => {
    try { await navigator.clipboard.writeText(pins.map((p) => [p.code, p.name, p.pin].join('\t')).join('\n')); said.textContent = 'Copied. Paste it somewhere safe, and delete it when everybody has signed in.'; } catch (e) { said.textContent = 'Copying is not possible here. Write the PINs down.'; }
  }, { cls: 'btn-secondary' });
  const dlg = modal({
    title: `${many(pins.length, 'PIN', 'PINs')} for new people`, dismissable: false,
    body: h('div', { class: 'stack' }, h('p', { text: 'They are shown only now. Give each person their own PIN, in person or by phone. They choose a new one at the first sign-in.' }),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data adm-pins' }, h('thead', null, h('tr', null, ['Code', 'Name', 'PIN'].map((x) => h('th', { scope: 'col', text: x })))),
        h('tbody', null, pins.map((p) => h('tr', null, h('td', { text: p.code }), h('td', { text: p.name }), h('td', null, h('b', { class: 'num', text: p.pin }))))))), said),
    actions: [copy, button('I have the PINs', 'check', () => dlg.close(), { cls: 'btn-primary' })],
  });
  dlg.classList.add('adm-dialog');
}

function downloadButton(part, label) {
  const b = button(label, 'download', () => busy(b, async () => {
    try {
      const { name, file } = await call('excel_download', { part });
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file), (c) => c.charCodeAt(0))], { type: XLSX }));
      const a = h('a', { href: url, download: name, hidden: true });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast(`${name} is in your downloads.`, 'ok');
    } catch (err) { errorDialog('Download', err); }
  }), { cls: part === 'plan' ? 'btn-primary' : 'btn-secondary' });
  return b;
}

export function excelPanel(el, app) {
  const status = h('ul', { class: 'adm-people' }), result = h('div', { class: 'stack', tabindex: '-1', role: 'group', 'aria-label': 'Result of the check' });
  const drawStatus = () => render(status, S.excel.tabs.map((x) => h('li', { class: 'row between adm-tab-row', dataset: { tab: x.tab } },
    h('span', null, h('b', { class: 'ink', text: x.tab }), h('span', { class: 'muted', text: ` · ${TABS[x.tab]}` })),
    h('span', { class: 'small muted', text: x.tab === 'People' ? many(x.rows, 'person', 'people') : `${many(x.rows, 'row', 'rows')} · ${x.page_since ? `this page is in charge since ${sayTime(x.page_since)}` : 'the Sheet is in charge'}` }))));

  let sent = null; // {file, ticket}: exactly what was checked
  const input = h('input', { type: 'file', id: 'x-file', class: 'input', accept: `.xlsx,${XLSX}`, 'aria-describedby': 'x-file-hint' });
  const check = button('Check the file', 'check', () => busy(check, async () => {
    const [file] = input.files;
    sent = null;
    try {
      if (file.size > MAX_FILE) throw new Error('This file is larger than 2 MB. Pictures do not belong in it.');
      const data = await base64(file), r = await call('excel_check', { file: data });
      if (!r.problems.length && r.changes.length) sent = { file: data, ticket: r.ticket };
      show(r);
    } catch (err) { render(result, errorBox(err)); }
    result.focus();
  }), { cls: 'btn-primary', disabled: true });
  // another file, or the same one after another round in Excel: what was checked before no longer counts
  input.addEventListener('change', () => { sent = null; render(result); check.disabled = !input.files.length; });

  const publish = () => {
    const b = button('Publish to the Hub', 'send', () => busy(b, async () => {
      try {
        const r = await call('excel_publish', sent);
        sent = null;
        if (!r.saved) { show(r); result.focus(); return; }
        input.value = ''; check.disabled = true;
        if (r.pins.length) pinList(r.pins); // first of all: they come only once
        let failed = null;
        try { await loadAll(); drawStatus(); } catch (err) { failed = err; }
        const people = r.changes.some((c) => c.tab === 'People'), others = r.changes.some((c) => c.tab !== 'People');
        render(result, callout('success', 'check-circle', h('b', { text: 'Published. Learners see it within about a minute.' }),
          h('p', { text: `To take it back: History, ${[others && 'Excel', people && 'People'].filter(Boolean).join(' and ')}, Undo. Now delete the Excel file from your device.` })), failed ? errorBox(failed) : null);
        if (el.hidden) app.redraw(); else app.changed(); // somebody who went on to another tab sees the new data there too
      } catch (err) {
        if (['stale', 'network'].includes(err.code)) { sent = null; b.hidden = true; }
        for (const x of result.querySelectorAll('.adm-failed')) x.remove();
        const box = errorBox(err); box.classList.add('adm-failed'); result.prepend(box);
        // the answer got lost, perhaps not the change: check the same file again to see
        if (err.code === 'network') box.append(h('p', { text: 'It may have been published all the same. Check the file again: "Nothing new" means that it was. New people then need a new PIN from the People tab.' }));
      }
      if (!document.querySelector('dialog[open]')) result.focus();
    }), { cls: 'btn-primary' });
    return b;
  };
  function show(r) {
    const plan = r.changes.filter((c) => c.rows), names = r.changes.filter((c) => !c.rows), go = sent ? publish() : null;
    const sure = go && r.removed.length ? h('input', { type: 'checkbox', id: 'x-sure', onchange: () => { go.disabled = !sure.checked; } }) : null;
    if (sure) go.disabled = true;
    render(result,
      r.problems.length ? callout('bad', 'alert', h('b', { text: 'This file cannot be published yet. Correct this in Excel, save, and choose it again:' }), lines(r.problems)) : null,
      !r.problems.length && !r.changes.length ? callout('info', 'info', h('b', { text: 'Nothing new: the file says the same as the Hub.' })) : null,
      sent && dirtyAreas().length ? callout('warn', 'alert', h('b', { text: 'You have changes on another tab that are not saved. Save or discard them first, then check the file again.' })) : null,
      r.effects.length ? callout('warn', 'alert', h('b', { text: 'Please look at this before you publish' }), lines(r.effects)) : null,
      r.warnings.length ? callout('warn', 'alert', h('b', { text: 'New warnings. They do not stop you.' }), lines(r.warnings)) : null,
      r.changes.length ? h('div', { class: 'stack sm' }, h('h3', { text: 'What changes' }), plan.map(sheetChanges), names.length ? nameList(names) : null) : null,
      r.notes.length ? lines(r.notes) : null,
      r.old_warnings ? h('p', { class: 'small muted', text: `${many(r.old_warnings, 'warning', 'warnings')} that the Hub had before ${r.old_warnings === 1 ? 'is' : 'are'} not listed.` }) : null,
      sure ? h('label', { class: 'check adm-sure' }, sure, h('span', { class: 'ink', text: `Yes, take away ${r.removed.map((x) => `${many(x.n, 'row', 'rows')} of ${x.tab}`).join(', ')}.` })) : null,
      go ? h('div', null, go) : null);
  }

  drawStatus();
  const step = (n, title, ...body) => h('section', { class: 'stack sm adm-step' }, h('h3', { text: `${n}. ${title}` }), ...body);
  const how = (title, list) => h('details', { class: 'adm-other' }, h('summary', { class: 'strong ink', text: title }), lines(list));
  render(el, h('section', { class: 'card pad adm-area', dataset: { area: 'excel' } },
    h('div', { class: 'stack sm' }, h('h2', { tabindex: '-1', text: 'Excel' }), h('p', { class: 'muted', text: 'Change everything at once: courses, dates, weeks, readings, people and questions. Learners see nothing of it until you press Publish.' })),
    step(1, 'Download', h('p', { text: 'The planning file has a sheet for courses, episodes, sessions, weeks, readings and people, filled with what the Hub has now. Its first sheet explains every column.' }), h('div', null, downloadButton('plan', 'Download the planning file')),
      h('p', { text: 'The questions are a file of their own, because it holds every question with its answer. Keep it on your own device, do not send it on, and delete it when you are done.' }), h('div', null, downloadButton('questions', 'Download the questions'))),
    step(2, 'Change it in Excel', lines(['Type or paste your rows. Keep row 1 and the sheet names as they are.', 'A sheet that you delete from the file stays as it is in the Hub.', 'Type text, no formulas. Save as Excel Workbook (.xlsx).']),
      how('Add a new course', ['Sheet Courses: a new row with a new code, such as A4 or B1, its names, dates and texts.', 'The letter is its group: A Analytics & AI, B Business acumen, C Communication, L Leadership, M Mindset & behaviour, P Planning core, T Teamwork.', 'Sheets Episodes, Weeks and Readings: its videos, its weeks and the texts of each week, with the same code.',
        'Until it has questions, the course shows no Predict and no checkpoint, and the certificate does not ask for it. Add them in the questions file: Predict, and a checkpoint with form A and form B.']),
      how('Add or change people', ['Sheet People: one row per person. New people get a PIN when you publish; the page shows all PINs once.', 'Somebody leaves: set "active" to FALSE. A row that you delete changes nothing.']),
      how('Hide a course from learners', ['Sheet Courses: set "hidden" to TRUE. Its page, weeks, readings and forum go, and the certificate does not count it. Results are kept.', 'To show it again, set "hidden" to FALSE.', '"open" set to FALSE only locks a course: learners still see its name.']),
      how('Take a row away', ['Sessions, weeks, readings and episodes: delete the row. The page asks you before it goes.', 'A course is never deleted. Set "hidden" to TRUE to take it away from learners.', 'Questions: set "active" to FALSE and keep the row. Never use an ID again for another question.'])),
    step(3, 'Check and publish', h('div', { class: 'field' }, h('label', { for: 'x-file', text: 'Your Excel file, either of the two' }), input, h('p', { class: 'hint', id: 'x-file-hint', text: 'The check changes nothing. The file is read once and stored nowhere.' })), h('div', null, check), result),
    h('section', { class: 'stack sm adm-step' }, h('h3', { text: 'What the Hub has now' }), status)));
}
