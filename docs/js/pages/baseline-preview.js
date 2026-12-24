// baseline.html?preview=1[&ids=EX-1;EX-2] — admins check the Exhibits tab before a sitting (specs/19 F35).
// Every exhibit is drawn with the panel of the real sitting, in the laptop or the phone layout, EN or VI
// (the switch in the header). It reads Exhibits rows only (exhibit_preview): no question, no key, no
// attempt. Under an exhibit whose chart needs fixing it lists the reasons, the same as the Sheet menu.
import { h, icon, render, loading, errorState, qs } from '../ui.js';
import { t, onLangChange } from '../i18n.js';
import { api } from '../api.js';
import { exhibitsPanel } from '../exhibits.js';
import { chartProblems } from '../chart-parse.js';

const WIDE = window.matchMedia('(min-width: 960px)');
const P = { data: null, err: null, phone: false, open: {} };

const ids = () => String(qs('ids') || '').split(/[;,]/).map((x) => x.trim()).filter(Boolean);
const anchor = (x) => `pv-${x.id.replace(/[^\w-]/g, '_')}`;

export async function runPreview(app) {
  const wideNow = () => WIDE.matches && !P.phone;

  async function load() {
    P.err = null; P.data = null;
    render(app, loading());
    try { P.data = await api.exhibitPreview(ids()); } catch (e) { P.err = e; }
    draw();
  }

  function problems(x) {
    const { errors, warnings } = chartProblems(x.md_en, x.md_vi);
    if (!errors.length && !warnings.length) return null;
    return h('div', { class: `callout ${errors.length ? 'bad' : 'warn'} pv-problems` }, icon('alert'),
      h('div', { class: 'stack sm' }, h('p', { text: t(errors.length ? 'preview.problems' : 'preview.warnings') }),
        h('ul', { class: 'md-list', lang: 'en' }, errors.concat(warnings).map((e) => h('li', { text: e })))));
  }

  function one(x) {
    const wide = wideNow();
    const panel = exhibitsPanel([x], { wide, open: P.open[x.id] !== false, onToggle: (o) => { P.open[x.id] = o; } });
    const question = h('div', { class: 'q-card pv-q' }, h('p', { class: 'muted', text: t('preview.question') }));
    const place = [x.part ? t('preview.part', { n: x.part }) : '', x.form ? t('preview.form', { form: x.form }) : ''].filter(Boolean).join(' · ');
    return h('section', { class: 'pv-one stack', id: anchor(x), 'aria-labelledby': `${anchor(x)}-h` },
      h('div', { class: 'pv-one-head' }, h('h2', { class: 'pv-id', id: `${anchor(x)}-h`, text: x.id }), place ? h('span', { class: 'small muted', text: place }) : null),
      problems(x),
      wide ? h('div', { class: 'bl2-grid' }, panel, question) : h('div', { class: `stack${WIDE.matches ? ' pv-phone' : ''}` }, panel, question));
  }

  function draw() {
    app.classList.toggle('narrow', !wideNow());
    if (P.err) {
      const no = P.err.code === 'forbidden';
      render(app, h('div', { class: 'qz bl bl2 stack lg' }, h('section', { class: 'card qz-state' }, h('div', { class: 'empty' },
        h('div', { class: 'em-icon' }, icon(no ? 'lock' : 'alert', 'lg')), h('h1', { class: 'qz-h1', text: t(no ? 'preview.forbidden_title' : 'preview.title') }),
        no ? h('p', { text: t('preview.forbidden_body') }) : errorState(P.err, load),
        h('div', { class: 'row qz-actions' }, h('a', { class: 'btn btn-primary', href: 'index.html' }, t('baseline.back_home')))))));
      return;
    }
    if (!P.data) return;
    const list = P.data.exhibits || [];
    const missing = P.data.missing || [];
    const view = (phone) => h('button', { type: 'button', class: 'btn btn-sm btn-ghost pv-view', 'aria-pressed': String(P.phone === phone), 'data-fk': `pv-${phone ? 'phone' : 'laptop'}`, onclick: () => { P.phone = phone; keep(); } }, t(phone ? 'preview.phone' : 'preview.laptop'));
    render(app, h('div', { class: 'qz bl bl2 stack lg' },
      h('header', { class: 'stack sm' },
        h('p', { class: 'eyebrow', text: t('preview.eyebrow') }), h('h1', { class: 'qz-h1', text: t('preview.title') }), h('p', { class: 'muted', text: t('preview.lead') }),
        h('div', { class: 'row pv-tools' },
          WIDE.matches ? h('div', { class: 'row', role: 'group', 'aria-label': t('preview.view_aria') }, view(false), view(true)) : null,
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-fk': 'pv-reload', onclick: load }, t('preview.reload'))),
        list.length > 1 ? h('nav', { class: 'pv-nav', 'aria-label': t('preview.nav_aria') }, list.map((x) => h('a', { href: `#${anchor(x)}`, text: x.id }))) : null),
      missing.length ? h('div', { class: 'callout warn' }, icon('alert'), h('p', { text: t('preview.missing', { ids: missing.join(', ') }) })) : null,
      list.length ? list.map(one) : h('div', { class: 'callout info' }, icon('info'), h('p', { text: t('preview.empty') }))));
  }
  /** Draws again and stays on the same exhibit and button. */
  function keep() {
    const fk = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null;
    const at = Array.from(app.querySelectorAll('.pv-one')).find((el) => el.getBoundingClientRect().bottom > 80);
    const key = at && window.scrollY > 0 ? at.id : null; const top = at ? at.getBoundingClientRect().top : 0;
    draw();
    const el = key && document.getElementById(key);
    if (el) window.scrollBy(0, el.getBoundingClientRect().top - top);
    const f = fk && Array.from(app.querySelectorAll('[data-fk]')).find((x) => x.dataset.fk === fk);
    if (f) f.focus({ preventScroll: true });
  }
  onLangChange(keep);
  WIDE.addEventListener('change', keep);
  await load();
}
