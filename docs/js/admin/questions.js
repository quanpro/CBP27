// Questions by Excel: download the live ones, change them in Excel, check the file, publish. The file is read by the
// function and stored nowhere; this page keeps it only until the tab is left.
import { h, render, chip, toast } from '../ui.js';
import { call } from './session.js';
import { S } from './state.js';
import { busy, button, callout, sayTime } from './parts.js';
import { errorBox, errorDialog } from './review.js';

const TABS = { Items: 'Questions of the courses', Cases: 'Texts that questions refer to', BaselineItems: 'Questions of the baseline', Exhibits: 'Charts and tables' };
const MAX_FILE = 2e6;
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
const lines = (list) => h('ul', { class: 'adm-lines' }, list.map((x) => h('li', { text: x })));

/** rows: [{tab | key, added: [name], removed: [name], changed: [{name, columns}], moved}] from a check or from the history. Never a text or an answer. */
export function questionList(rows) {
  const part = (label, kind, list) => (list.length ? h('div', null, h('dt', null, chip(label, kind), ` ${list.length}`), h('dd', { text: list.join(', ') })) : null);
  return h('ul', { class: 'adm-changes' }, rows.map((r) => h('li', null, h('b', { class: 'ink', text: r.tab || r.key }),
    h('dl', null, part('New', 'pass', r.added), part('Removed', 'bad', r.removed), part('Changed', 'info', r.changed.map((c) => `${c.name} (${c.columns.join(', ')})`)),
      r.moved ? h('div', null, h('dt', { text: 'Order' }), h('dd', { text: 'The rows stand in another order.' })) : null))));
}

const base64 = (file) => new Promise((done, failed) => {
  const r = new FileReader();
  r.onload = () => done(String(r.result).split(',')[1] || '');
  r.onerror = () => failed(new Error('The file could not be read. Choose it again.'));
  r.readAsDataURL(file);
});

export function questionsPanel(el, app) {
  const status = h('ul', { class: 'adm-people' }), result = h('div', { class: 'stack', tabindex: '-1', role: 'group', 'aria-label': 'Result of the check' });
  const drawStatus = () => render(status, S.questions.tabs.map((x) => h('li', { class: 'row between adm-tab-row', dataset: { tab: x.tab } },
    h('span', null, h('b', { class: 'ink', text: x.tab }), h('span', { class: 'muted', text: ` · ${TABS[x.tab]}` })),
    h('span', { class: 'small muted', text: `${many(x.rows, 'row', 'rows')} · ${x.page_since ? `this page is in charge since ${sayTime(x.page_since)}` : 'the Sheet is in charge'}` }))));

  const download = button('Download the questions', 'download', () => busy(download, async () => {
    try {
      const { name, file } = await call('questions_download');
      const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = h('a', { href: url, download: name, hidden: true });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast(`${name} is in your downloads.`, 'ok');
    } catch (err) { errorDialog('Download', err); }
  }), { cls: 'btn-secondary' });

  let sent = null; // {file, ticket}: exactly what was checked
  const input = h('input', { type: 'file', id: 'q-file', class: 'input', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'aria-describedby': 'q-file-hint' });
  const check = button('Check the file', 'check', () => busy(check, async () => {
    const [file] = input.files;
    sent = null;
    try {
      if (file.size > MAX_FILE) throw new Error('This file is larger than 2 MB. Pictures do not belong in it.');
      const data = await base64(file), r = await call('questions_check', { file: data });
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
        const r = await call('questions_publish', sent);
        if (!r.saved) { sent = null; show(r); result.focus(); return; }
        S.questions = r.questions; sent = null; input.value = ''; check.disabled = true;
        drawStatus();
        render(result, callout('success', 'check-circle', h('b', { text: 'Published. Learners see it within about a minute.' }), h('p', { text: 'To take it back: History, Questions, Undo. Now delete the Excel file from your device.' })));
        app.changed();
      } catch (err) {
        if (['stale', 'network'].includes(err.code)) { sent = null; b.hidden = true; }
        for (const x of result.querySelectorAll('.adm-failed')) x.remove();
        const box = errorBox(err); box.classList.add('adm-failed'); result.prepend(box);
      }
      result.focus();
    }), { cls: 'btn-primary' });
    return b;
  };
  function show(r) {
    render(result,
      r.problems.length ? callout('bad', 'alert', h('b', { text: 'This file cannot be published yet. Correct this in Excel, save, and choose it again:' }), lines(r.problems)) : null,
      !r.problems.length && !r.changes.length ? callout('info', 'info', h('b', { text: 'Nothing new: the file says the same as the Hub.' })) : null,
      r.effects.length ? callout('warn', 'alert', h('b', { text: 'Please look at this before you publish' }), lines(r.effects)) : null,
      r.warnings.length ? callout('warn', 'alert', h('b', { text: 'New warnings. They do not stop you.' }), lines(r.warnings)) : null,
      r.changes.length ? h('div', { class: 'stack sm' }, h('h3', { text: 'What changes' }), questionList(r.changes)) : null,
      r.notes.length ? lines(r.notes) : null,
      r.old_warnings ? h('p', { class: 'small muted', text: `${many(r.old_warnings, 'warning', 'warnings')} that the questions had before ${r.old_warnings === 1 ? 'is' : 'are'} not listed.` }) : null,
      sent ? h('div', null, publish()) : null);
  }

  drawStatus();
  const step = (n, title, ...body) => h('section', { class: 'stack sm adm-step' }, h('h3', { text: `${n}. ${title}` }), ...body);
  render(el, h('section', { class: 'card pad adm-area', dataset: { area: 'questions' } },
    h('div', { class: 'stack sm' }, h('h2', { tabindex: '-1', text: 'Questions' }), h('p', { class: 'muted', text: 'Change questions, cases and exhibits in Excel. Learners see nothing of it until you press Publish.' })),
    status,
    step(1, 'Download', callout('warn', 'key', h('b', { text: 'The file holds every question with its answer.' }), h('p', { text: 'Keep it on your own device, do not send it on, and delete it when you are done.' })), h('div', null, download)),
    step(2, 'Change it in Excel', lines(['Keep row 1 and the sheet names as they are. One row is one question.', 'Never use an ID again for another question. New question: new row, new ID.',
      'To take a question out, set "active" to FALSE. Do not delete the row: finished tests still need it.', 'A sheet that you delete from the file stays as it is in the Hub.', 'Type text, no formulas. Save as Excel Workbook (.xlsx).'])),
    step(3, 'Check and publish', h('div', { class: 'field' }, h('label', { for: 'q-file', text: 'Your Excel file' }), input, h('p', { class: 'hint', id: 'q-file-hint', text: 'The check changes nothing. The file is read once and stored nowhere.' })), h('div', null, check), result)));
}
