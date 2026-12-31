// admin.html: the owner's page for dates, readings, people and Excel (cbp27-backend/docs/admin_page.md). It holds no data itself:
// without a Google sign-in that the function accepts, there is only a button here. English only, and not in the Hub's menu.
import { h, render, icon, confirmDialog } from '../ui.js';
import { isSetUp, signIn, takeSignIn } from '../admin/session.js';
import { S, dirtyAreas, loadAll } from '../admin/state.js';
import { button, callout } from '../admin/parts.js';
import { errorBox } from '../admin/review.js';
import { datesPanel } from '../admin/dates.js';
import { readingsPanel } from '../admin/readings.js';
import { peoplePanel } from '../admin/people.js';
import { baselinePanel } from '../admin/baseline.js';
import { excelPanel } from '../admin/excel.js';
import { historyPanel } from '../admin/history.js';

const TABS = [['dates', 'Dates', datesPanel, ['courses', 'sessions']], ['readings', 'Readings', readingsPanel, ['weeks']], ['people', 'People', peoplePanel, []], ['baseline', 'Baseline', baselinePanel, []], ['excel', 'Excel', excelPanel, []], ['history', 'History', historyPanel, []]];
const root = document.getElementById('app');
let tab = 'dates';

function header(who) {
  render(document.getElementById('shell-top'), h('header', { class: 'app-header' }, h('div', { class: 'container' },
    h('a', { class: 'brand', href: 'index.html', 'aria-label': 'The 1% Planner: to the Hub' }, h('img', { src: 'assets/marico-logo.png', alt: '', width: 38, height: 38 }),
      h('span', { class: 'brand-text' }, h('b', { text: 'The 1% Planner' }), h('span', { text: 'Admin' }))),
    who ? h('div', { class: 'header-actions' }, h('span', { class: 'small muted adm-who', text: who }), button('Sign out', 'logout', async () => {
      if (dirtyAreas().length && !(await confirmDialog({ title: 'Sign out without saving?', body: 'What you changed is lost.', confirm: 'Sign out', cancel: 'Keep editing', danger: true }))) return;
      leaving = true; location.reload();
    }, { cls: 'btn-ghost btn-sm' })) : null)));
}
let leaving = false;
window.addEventListener('beforeunload', (e) => { if (!leaving && S.base.courses && dirtyAreas().length) e.preventDefault(); });
// "Back" must not bring the page with its names and links out of the browser's memory
window.addEventListener('pageshow', (e) => { if (e.persisted) { leaving = true; location.reload(); } });

function welcome(error) {
  header('');
  render(root, h('div', { class: 'card pad stack adm-welcome' }, h('h1', { text: 'Admin' }),
    h('p', { text: 'Dates, readings, people, courses and questions of The 1% Planner. For the program owner only.' }),
    error ? callout('bad', 'alert', h('b', { text: error })) : null,
    isSetUp() ? button('Sign in with Google', 'key', signIn, { cls: 'btn-primary btn-lg' }) : callout('info', 'info', h('p', { text: 'This page is not switched on yet.' })),
    h('p', { class: 'small muted' }, 'Looking for your courses? ', h('a', { href: 'index.html', text: 'Go to the Hub' }), '.')));
}

function page() {
  header(S.who);
  const panels = Object.fromEntries(TABS.map(([id]) => [id, h('div', { role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}`, hidden: true, class: 'stack lg' })]));
  const bar = h('div', { class: 'tabs adm-tabs', role: 'tablist', 'aria-label': 'Admin' }, TABS.map(([id, label]) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': `panel-${id}`, onclick: () => show(id) }, label, h('span', { class: 'adm-dot', hidden: true }, h('span', { class: 'sr-only', text: ' not saved' })))));
  const app = {
    ready: false,
    changed() { for (const [id, , , areas] of TABS) bar.querySelector(`#tab-${id} .adm-dot`).hidden = !dirtyAreas().some((a) => areas.includes(a)); },
    open: (id) => { show(id); panels[id].querySelector('h2').focus(); },
    redraw() { TABS.find(([id]) => id === tab)[2](panels[tab], app); app.changed(); },
  };
  function show(id) {
    tab = id;
    for (const [x] of TABS) {
      const b = bar.querySelector(`#tab-${x}`);
      b.setAttribute('aria-selected', String(x === id)); b.tabIndex = x === id ? 0 : -1;
      panels[x].hidden = x !== id;
      if (x !== id) render(panels[x]);
    }
    app.redraw();
  }
  bar.addEventListener('keydown', (e) => {
    const i = TABS.findIndex(([id]) => id === tab), to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const id = TABS[(to + TABS.length) % TABS.length][0];
    show(id); bar.querySelector(`#tab-${id}`).focus();
  });
  render(root, h('h1', { class: 'sr-only', text: 'Admin' }), bar, Object.values(panels));
  show(tab);
  app.ready = true;
}

async function start() {
  render(root, h('p', { class: 'muted', role: 'status', text: 'Loading…' }));
  try { await loadAll(); } catch (err) {
    if (['unauthorized', 'forbidden', 'not_set_up'].includes(err.code)) { welcome(err.message); return; }
    header('');
    render(root, h('div', { class: 'stack' }, errorBox(err), h('div', null, button('Try again', 'refresh', start))));
    return;
  }
  page();
}

if (window.top === window.self) { // never inside another site's frame
  const back = takeSignIn();
  if (back.handedOver) { header(''); render(root, h('div', { class: 'card pad stack adm-welcome' }, h('h1', { text: 'Signed in again' }), h('p', null, icon('check-circle'), ' You can close this tab and go on in the first one.'))); }
  else if (back.in) start();
  else welcome(back.error);
}
