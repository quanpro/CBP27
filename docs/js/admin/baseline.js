// Baseline: opens and closes each part for everybody, with what is going on in it. Read from the database each time, never from the page's memory.
import { h, render, chip, confirmDialog, toast } from '../ui.js';
import { call } from './session.js';
import { nameOfPerson } from './state.js';
import { busy, button, callout, sayTime } from './parts.js';
import { errorBox, errorDialog } from './review.js';

const ABOUT = {
  p1_open: 'Everybody does this part.', p2_open: 'People rate themselves and choose what they would do.', p3_open: 'Common questions, then questions of each person\'s own area.',
  rating_open: 'Managers rate the people who report to them. They find it on My learning.', results_open: 'Learners see their own profile, and the Team page shows averages.',
};
const n = (x, one, many) => `${x} ${x === 1 ? one : many}`;
const isPart = (p) => Number.isInteger(p.minutes);

/** What pressing the button does, in words. */
function meaning(p, b) {
  if (p.key === 'results_open') return p.open ? ['Learners no longer see their profile, and the Team page no longer shows baseline averages. Nothing is deleted.'] : [
    'Every learner sees their own profile, for the parts they have done, and the Team page shows averages.',
    b.parts.some((x) => x.open && x.key !== 'results_open') ? 'Some parts are still open. Better: close them first, so that nobody talks about results while others still have to do them.' : null];
  if (p.key === 'rating_open') return p.open ? ['Managers can no longer rate. What they saved is kept.'] : ['Managers can rate their people until you close it again.'];
  if (p.open) return ['Nobody new can start.', p.in_test ? `${n(p.in_test, 'person is', 'people are')} in the test now. They can finish it.` : null];
  return [`Everybody on the Hub can start it (${n(b.people, 'person', 'people')} now), not only one group. Each person can do it once, and has ${p.minutes} minutes from pressing Start.`,
    p.no_module.length ? `No area is set for ${p.no_module.map(nameOfPerson).join(', ')}, so they cannot start. Choose it first in People, "Part 3 module".` : null];
}

export function baselinePanel(el, app) {
  const list = h('div', { class: 'stack' }), when = h('p', { class: 'small muted', role: 'status' });
  const again = button('Refresh', 'refresh', () => load(again));

  async function press(p, b, btn) {
    const verb = p.open ? 'Close' : 'Open';
    if (!(await confirmDialog({
      title: `${verb} "${p.name}"?`, body: h('div', { class: 'stack sm' }, meaning(p, b).filter(Boolean).map((x) => h('p', { text: x }))),
      confirm: `${verb} it`, cancel: 'Cancel', danger: p.open,
    }))) return;
    try {
      const r = await busy(btn, () => call('baseline_set', { part: p.key, open: !p.open }));
      draw(r.baseline, r.server_now, p.key);
      toast(`${p.open ? 'Closed' : 'Open'}. The Hub follows within about a minute.`, 'ok');
    } catch (err) {
      errorDialog(p.name, err);
      if (err.code === 'network') render(list, callout('warn', 'alert', h('p', { text: 'Press Refresh to see whether it was changed.' })));
    }
  }

  function row(p, b) {
    const act = button(p.open ? 'Close' : 'Open', p.open ? 'lock' : 'play', () => press(p, b, act), { cls: p.open ? 'btn-secondary' : 'btn-primary', 'aria-label': `${p.open ? 'Close' : 'Open'} ${p.name}`, disabled: !p.open && p.ready === false });
    return h('li', { class: 'adm-switch', dataset: { part: p.key } },
      h('div', { class: 'stack xs-gap grow' },
        h('div', { class: 'row tight' }, h('b', { class: 'ink', text: p.name }), p.open ? chip('Open', 'pass') : chip('Closed')),
        h('span', { class: 'small', text: isPart(p) ? `${ABOUT[p.key]} ${p.minutes} minutes.` : ABOUT[p.key] }),
        isPart(p) ? h('span', { class: 'small muted', text: `Done by ${p.done} of ${n(b.people, 'person', 'people')}${p.in_test ? `, ${p.in_test} in the test now` : ''}` }) : null,
        p.ready === false ? h('span', { class: 'adm-err', text: 'It has no questions yet.' }) : null),
      act);
  }
  function draw(b, at, focus) {
    render(list, h('ul', { class: 'adm-switches' }, b.parts.map((p) => row({ no_module: [], ...p }, b))));
    when.textContent = `Round ${b.wave}, as of ${sayTime(at)}.`;
    if (focus) list.querySelector(`[data-part="${focus}"] button`).focus();
  }
  async function load(btn) {
    if (!btn) render(list, h('p', { class: 'muted', role: 'status', text: 'Loading…' }));
    try {
      const r = await (btn ? busy(btn, () => call('baseline')) : call('baseline'));
      draw(r.baseline, r.server_now);
    } catch (err) { when.textContent = ''; render(list, errorBox(err)); }
  }
  render(el, h('section', { class: 'card pad adm-area', dataset: { area: 'baseline' } },
    h('div', { class: 'stack sm' }, h('h2', { tabindex: '-1', text: 'Baseline' }),
      h('p', { class: 'muted', text: 'Open a part a minute or two before the session, and close it afterwards. Each one opens for everybody.' })),
    list, h('div', { class: 'row' }, again, when)));
  load();
}
