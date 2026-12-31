// Process library (library.html, specs/19 F32): every process that has an official document, by group,
// with search, a group filter and a priority filter. The list and the links come from `me.library`
// (the private Sheet); the last `me` of this tab draws the page at once.
import { mountShell, h, icon, chip, codeBadge, render, loading, errorState, emptyState } from '../ui.js';
import { t, pick, getLang, onLangChange } from '../i18n.js';
import { api, cachedMe, sameMe } from '../api.js';
import { loadCatalog, withLive } from '../courses.js';
import { guideBox } from '../guide.js';
import { libraryOf, libraryCounts, docList } from '../library.js';

const { app } = await mountShell({ page: 'library' });
const S = { me: null, cat: null, err: null, q: '', group: '', prio: false };

onLangChange(() => draw());

/** Lower case without accents, so "quy trinh" finds "Quy trình". */
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

function matches(g, p, words) {
  if (!words.length) return true;
  const hay = fold([g.name_en, g.name_vi, p.name_en, p.name_vi, p.owner, p.priority_label, p.courses.join(' '),
    ...p.docs.flatMap((d) => [d.title_en, d.title_vi])].join(' '));
  return words.every((w) => hay.includes(w));
}

function filtered() {
  const words = fold(S.q).split(/\s+/).filter(Boolean);
  return libraryOf(S.me)
    .filter((g) => !S.group || g.name_en === S.group)
    .map((g) => ({ ...g, processes: g.processes.filter((p) => (!S.prio || p.priority) && matches(g, p, words)) }))
    .filter((g) => g.processes.length);
}

function courseName(code) {
  const c = S.cat && withLive(S.cat, S.me).courses.find((x) => x.code === code);
  return c ? pick(c, 'name') : code;
}

function processCard(p, i) {
  const id = `lib-p-${i}`;
  return h('article', { class: `card lib-card${p.priority ? ' prio' : ''}`, 'aria-labelledby': id },
    h('header', { class: 'lib-card-head' },
      h('h3', { id, text: pick(p, 'name') }),
      p.priority ? chip(p.priority_label || t('library.priority'), 'info', 'flag') : null),
    p.owner || p.courses.length ? h('dl', { class: 'lib-meta' },
      p.owner ? h('div', null, h('dt', { text: t('library.owner') }), h('dd', { text: p.owner })) : null,
      p.courses.length ? h('div', null, h('dt', { text: t('library.courses') }),
        h('dd', { class: 'lib-courses' }, p.courses.map((c) => h('a', { class: 'lib-course', href: `course.html?c=${encodeURIComponent(c)}`, title: courseName(c) },
          codeBadge(c), h('span', { class: 'sr-only', text: ` ${courseName(c)}` }))))) : null) : null,
    docList(p));
}

function results() {
  const all = libraryOf(S.me);
  if (!all.length) {
    return h('div', { class: 'card pad' }, emptyState({ iconName: 'book', title: t('library.empty_title'), body: t('library.empty_body') }));
  }
  const groups = filtered();
  const n = libraryCounts(groups);
  const out = [h('p', { class: 'small muted lib-count', role: 'status', text: t('library.count', { p: n.processes, d: n.docs }) })];
  if (!groups.length) {
    out.push(h('div', { class: 'card pad' }, emptyState({ iconName: 'help', title: t('library.none_title'), body: t('library.none_body'),
      action: h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { S.q = ''; S.group = ''; S.prio = false; draw(); const s = document.getElementById('lib-q'); if (s) s.focus(); } }, icon('x'), t('library.clear')) })));
    return out;
  }
  let i = 0;
  groups.forEach((g, gi) => {
    out.push(h('section', { class: 'lib-group stack', 'aria-labelledby': `lib-g-${gi}` },
      h('h2', { id: `lib-g-${gi}`, class: 'lib-group-h' }, h('span', { text: pick(g, 'name') }), h('span', { class: 'lib-group-n', text: String(g.processes.length) }),
        h('span', { class: 'sr-only', text: ` ${t('library.group_n', { count: g.processes.length })}` })),
      h('div', { class: 'lib-grid' }, g.processes.map((p) => processCard(p, i++)))));
  });
  return out;
}

function toolbar() {
  const all = libraryOf(S.me);
  if (!all.length) return null;
  const total = libraryCounts(all).processes;
  const anyPrio = all.some((g) => g.processes.some((p) => p.priority));
  const search = h('input', { class: 'input lib-q', id: 'lib-q', type: 'search', autocomplete: 'off', spellcheck: 'false', placeholder: t('library.search_ph'), value: S.q });
  search.addEventListener('input', () => { S.q = search.value; drawResults(); });
  const pill = (label, n, pressed, onclick) => h('button', { class: 'lib-pill', type: 'button', 'aria-pressed': String(pressed), onclick },
    h('span', { text: label }), n === null ? null : h('span', { class: 'lib-pill-n', text: String(n) }));
  return h('div', { class: 'card pad lib-tools stack' },
    h('div', { class: 'field' }, h('label', { for: 'lib-q', text: t('library.search') }),
      h('div', { class: 'lib-q-wrap' }, h('span', { class: 'lib-q-ico', 'aria-hidden': 'true' }, icon('search', 'sm')), search)),
    h('div', { class: 'lib-pills', role: 'group', 'aria-label': t('library.groups_aria') },
      pill(t('library.all'), total, !S.group, () => { S.group = ''; draw(); focusPill(0); }),
      all.map((g, i) => pill(pick(g, 'name'), g.processes.length, S.group === g.name_en, () => { S.group = S.group === g.name_en ? '' : g.name_en; draw(); focusPill(i + 1); })),
      anyPrio ? h('button', { class: 'lib-pill lib-pill-prio', type: 'button', 'aria-pressed': String(S.prio), onclick: () => { S.prio = !S.prio; draw(); const b = app.querySelector('.lib-pill-prio'); if (b) b.focus(); } },
        icon('flag', 'sm'), h('span', { text: t('library.priority_only') })) : null));
}
function focusPill(i) { const b = app.querySelectorAll('.lib-pills .lib-pill')[i]; if (b) b.focus(); }

function guide() {
  const n = libraryCounts(libraryOf(S.me)).processes;
  return guideBox({ id: 'library', page: t('guide.library.page'), now: n ? t('guide.library.now') : t('guide.library.now_empty'), next: n ? t('guide.library.next') : null });
}

function drawResults() {
  const box = document.getElementById('lib-results');
  if (box) render(box, results());
}

function draw() {
  if (S.err && !S.me) { render(app, h('div', { class: 'stack lg' }, h('h1', { text: t('library.title') }), errorState(S.err, () => load()))); return; }
  if (!S.me) { render(app, loading()); return; }
  if (S.group && !libraryOf(S.me).some((g) => g.name_en === S.group)) S.group = '';
  document.documentElement.lang = getLang();
  render(app, h('div', { class: 'lib-page stack lg' },
    h('header', { class: 'page-head stack sm' },
      h('p', { class: 'eyebrow', text: t('library.eyebrow') }),
      h('h1', { text: t('library.title') }),
      h('p', { class: 'lead muted', text: t('library.lead') })),
    guide(),
    toolbar(),
    h('div', { id: 'lib-results', class: 'stack lg' }, results()),
    libraryOf(S.me).length ? h('p', { class: 'small muted lib-note' }, icon('lock', 'sm'), h('span', { text: t('library.note') })) : null));
}

async function load() {
  S.err = null;
  const cached = cachedMe();
  if (cached) { S.me = cached; draw(); } else render(app, loading());
  loadCatalog().then((c) => { S.cat = c; if (S.me) drawResults(); }).catch(() => { /* course names fall back to codes */ });
  try {
    const me = await api.me();
    if (cached && sameMe(me, cached)) return;
    S.me = me;
  } catch (e) { if (cached) return; S.err = e; }
  draw();
}

load();
