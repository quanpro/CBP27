// The exhibits panel of a baseline question: beside the question on a laptop, folding above it on a
// phone. Used by the sitting (pages/baseline.js) and the admin preview (pages/baseline-preview.js), so
// the preview shows exactly what learners get. Exhibit text goes through md.js, never through innerHTML.
import { h, icon } from './ui.js';
import { t, pick } from './i18n.js';
import { mdBlocks } from './md.js';

export function exhibitBlock(x) {
  const title = pick(x, 'title');
  return h('section', { class: 'bl2-ex', 'aria-label': title || null, 'data-anchor': `ex-${x.id}` },
    title ? h('h3', { class: 'bl2-ex-title', text: title }) : null,
    h('div', { class: 'md bl2-ex-body' }, mdBlocks(pick(x, 'md'), { caption: title, key: x.id })));
}

/**
 * @param {object[]} list  exhibits {id, title_*, md_*}
 * @param {object} o  wide: laptop layout · open: folded or not on a phone · onToggle(open)
 */
export function exhibitsPanel(list, { wide, open = true, onToggle } = {}) {
  if (!list.length) return null;
  const body = h('div', { class: 'stack bl2-ex-list' }, list.map(exhibitBlock));
  const label = t('baseline.exhibits', { count: list.length });
  if (wide) return h('aside', { class: 'case-panel bl2-ex-panel is-sticky', 'aria-label': label }, h('p', { class: 'eyebrow', text: label }), body);
  const d = h('details', { class: 'case-panel bl-case bl2-ex-panel', open },
    h('summary', { class: 'bl-case-sum', 'data-fk': 'ex-toggle' },
      h('span', { class: 'eyebrow', text: label }),
      h('span', { class: 'bl-case-toggle small' }, h('span', { class: 'when-open', text: t('baseline.ex_hide') }), h('span', { class: 'when-closed', text: t('baseline.ex_show') }), icon('chevron-down', 'sm'))),
    body);
  if (onToggle) d.addEventListener('toggle', () => onToggle(d.open));
  return d;
}
