// course.html?c=CODE · one course in the order the cycle runs: hero, journey stepper, Predict,
// Blink player + episode list, weekly exercises, checkpoint, forum, field assignment, recall, key dates, then
// "About this course" (folded on phones). Wide screens keep Predict, checkpoint, recall and dates
// in a side column.
import { h, render, icon, chip, codeBadge, ring, stepMeter, emptyState, errorState, errorMessage, toast, mountShell, qs } from '../ui.js';
import { t, pick, getLang, onLangChange } from '../i18n.js';
import { api, serverNow, cachedMe, sameMe, writeMark } from '../api.js';
import { guideBox, registerTour, maybeStartTour } from '../guide.js';
import { playerSrc, isYouTube } from '../video.js';
import { isCourseCode } from '../model.js';
import { loadCatalog, withLive, journey, hasTest, courseStatus, courseProgress, courseSteps, stepInfo, learnDone, familyClass, fmtShortDate, fmtLongDate, fmtDateTime, daysUntil, todayVN } from '../courses.js';

// Links and embeds come from the Sheet: only https URLs are used (anything else is treated as missing).
import { processesFor, docLink, docList } from '../library.js';
import { weeksFor, weekStatus, weekEpisodes } from '../weeks.js';
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u.trim()) ? u.trim() : '');

const TZ = 'Asia/Ho_Chi_Minh';
const EMBED_TIMEOUT_MS = 8000;
const RUBRIC = ['applied', 'method', 'evidence', 'explained'];

const S = {
  app: null, code: '', course: null, base: null, catalog: null, me: null, error: null, unknown: false, // base: the catalogue; catalog: with what `me` adds
  sel: null, embedFailed: new Set(), pending: new Set(), els: null, rows: new Map(),
  player: { ep: null, iframe: false, timer: null },
  wk: new Map(), // weekly exercises: week → {open, form, boss, ticks, saving, err} (what the person has opened or picked)
};

// ---------- helpers ----------
const loc = () => (getLang() === 'vi' ? 'vi-VN' : 'en-GB');
const pct = (x) => `${Math.round(Number(x) || 0)}%`;
const toDate = (v) => (v ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00+07:00` : v) : null);
function part(v, o) { const d = toDate(v); return d ? new Intl.DateTimeFormat(loc(), { timeZone: TZ, ...o }).format(d) : ''; }
function fmtRange(a, b) {
  if (!a || !b) return fmtShortDate(a || b);
  const vi = getLang() === 'vi';
  const dm = (v) => part(v, vi ? { day: 'numeric', month: 'numeric' } : { day: 'numeric', month: 'short' });
  return a.slice(0, 7) === b.slice(0, 7) ? `${part(a, { day: 'numeric' })}–${dm(b)}` : `${dm(a)} – ${dm(b)}`;
}
function relDay(date) {
  const n = daysUntil(date);
  if (n === null) return '';
  if (n < 0) return t('common.days_ago', { n: -n });
  if (n === 0) return t('common.today');
  if (n === 1) return t('common.tomorrow');
  return t('common.in_days', { n });
}
const quizHref = (type, extra = '') => `quiz.html?type=${type}&c=${encodeURIComponent(S.code)}${extra}`;
const epLabel = (e) => (e.trailer ? t('course.trailer') : t('course.ep_n', { n: e.ep }));
const epTitle = (e) => (e.trailer ? t('course.trailer_title') : pick(e, 'title'));
const lessons = () => S.course.episodes.filter((e) => !e.trailer);
// No Blink link at all yet (course playlist or any episode): no empty player, one short note instead.
const hasLinks = () => !!safeUrl(S.course.blink_url) || S.course.episodes.some((e) => safeUrl(e.blink_url) || safeUrl(e.embed_url));
function announce(msg) { if (S.els) { S.els.live.textContent = ''; setTimeout(() => { S.els.live.textContent = msg; }, 30); } }
function tile(ic, cls = '') { return h('span', { class: `tile-icon ${cls}`.trim() }, icon(ic)); }

// ---------- boot ----------
(async function main() {
  const { app } = await mountShell({ page: 'home' });
  S.app = app;
  S.code = String(qs('c') || '').trim().toUpperCase();
  onLangChange(() => renderAll(true));
  // `me` (a few seconds from Apps Script) starts now, in parallel with the course list.
  const mark = writeMark();
  const meP = api.me();
  meP.catch(() => {}); // handled in load()
  try { S.base = await loadCatalog(); } catch (e) { S.error = e; }
  if (S.error) return renderError();
  if (!isCourseCode(S.code)) return renderUnknown(); // any other unknown code: `me` may know the course (F37)
  const cached = cachedMe();
  if (cached && await show(cached)) return refresh(meP, cached, mark);
  render(app, skeletonView());
  load(meP);
}());

function take(me, course) { S.me = me; S.course = course; S.catalog = withLive(S.base, me); }
/** Draws the page from a `me`; false when this course is not in it. */
async function show(me) {
  const course = (await journey(me)).find((c) => c.code === S.code);
  if (!course) return false;
  take(me, course);
  const firstUnwatched = S.course.episodes.find((e) => !e.watched);
  S.sel = (firstUnwatched || S.course.episodes[0] || { ep: null }).ep;
  buildLayout();
  renderAll(false);
  if (S.course.open) maybeStartTour('course');
  if (location.hash === '#episodes') requestAnimationFrame(() => S.els.player.scrollIntoView({ block: 'start' }));
  return true;
}

/** Page drawn from the last `me`: swap in the fresh one, keeping the selected episode and a playing video. */
async function refresh(meP, shown, mark) {
  let me;
  try { me = await meP; } catch (ex) { return; } // keep the last data (a lapsed session is handled by the sign-in dialog)
  if (sameMe(me, shown) || writeMark() !== mark || S.pending.size) return;
  const course = (await journey(me)).find((c) => c.code === S.code);
  if (!course) { S.course = null; S.els = null; renderUnknown(); return; } // hidden since
  take(me, course);
  if (!S.course.episodes.some((e) => e.ep === S.sel)) S.sel = (S.course.episodes[0] || { ep: null }).ep;
  renderAll(true);
}

async function load(meP) {
  S.error = null;
  try {
    const me = await (meP || api.me());
    take(me, (await journey(me)).find((c) => c.code === S.code));
    if (!S.course) return renderUnknown();
  } catch (ex) { S.error = ex; return renderError(); }
  const firstUnwatched = S.course.episodes.find((e) => !e.watched);
  S.sel = (firstUnwatched || S.course.episodes[0] || { ep: null }).ep;
  buildLayout();
  renderAll(false);
  if (S.course.open) maybeStartTour('course');
  document.title = `${S.code} · ${pick(S.course, 'name')} · ${t('brand.name')}`;
  if (location.hash === '#episodes') requestAnimationFrame(() => S.els.player.scrollIntoView({ block: 'start' }));
}

function renderUnknown() {
  S.unknown = true;
  // Same markup as ui.emptyState, but with the page's h1.
  render(S.app, h('div', { class: 'card course-missing' }, h('div', { class: 'empty' },
    h('div', { class: 'em-icon' }, icon('book', 'lg')),
    h('h1', { class: 'empty-title', text: t('course.unknown_title') }),
    h('p', { text: t('course.unknown_body', { code: S.code || '—' }) }),
    h('a', { class: 'btn btn-primary', href: 'index.html' }, icon('chevron-left'), t('course.back_home')))));
}
function renderError() {
  render(S.app, h('div', { class: 'stack lg' }, backLink(), h('h1', { text: t('course.error_title') }), errorState(S.error, () => { render(S.app, skeletonView()); load(); })));
}
function skeletonView() {
  const sk = (hgt, cls = '') => { const el = h('div', { class: `skeleton ${cls}` }); el.style.height = hgt; return el; };
  return h('div', { class: 'stack lg', 'aria-busy': 'true' },
    h('span', { class: 'sr-only', role: 'status', text: t('common.loading') }),
    h('div', { class: 'stack lg', 'aria-hidden': 'true' }, sk('18px', 'w-20'), sk('230px', 'sk-hero'), sk('86px', 'sk-tile'),
      h('div', { class: 'layout-side' }, h('div', { class: 'stack' }, sk('320px', 'sk-hero'), sk('260px', 'sk-tile')), h('div', { class: 'stack' }, sk('240px', 'sk-tile'), sk('140px', 'sk-tile')))));
}
function backLink() {
  return h('a', { class: 'back-link', href: 'index.html' }, icon('chevron-left', 'sm'), t('course.back_home'));
}

function buildLayout() {
  const fam = familyClass(S.code);
  S.els = {
    back: backLink(),
    hero: h('section', { class: `hero fam-hero course-hero ${fam}`, 'aria-labelledby': 'course-title' }),
    guide: h('div', { class: 'guide-slot' }),
    steps: h('section', { class: 'card steps-card', 'aria-labelledby': 'steps-title' }),
    player: h('section', { id: 'episodes', class: `stack player-sec ${fam}`, 'aria-labelledby': 'player-title' }),
    eps: h('section', { class: 'card eps-card', 'aria-labelledby': 'eps-title' }),
    weeks: h('section', { class: `card pad stack weeks-card ${fam}`, 'aria-labelledby': 'weeks-title', hidden: true }),
    about: h('details', { class: `card about-card fold-card ${fam}` }),
    forum: h('section', { class: 'card pad stack', 'aria-labelledby': 'forum-title' }),
    field: h('section', { class: 'card pad stack', 'aria-labelledby': 'field-title' }),
    docs: h('section', { class: 'card pad stack docs-card', 'aria-labelledby': 'docs-title', hidden: true }),
    cp: h('section', { class: 'card cp-card', 'aria-labelledby': 'cp-title' }),
    predict: h('section', { class: 'card pad stack pr-card', 'aria-labelledby': 'pr-title' }),
    recall: h('section', { class: 'card pad stack rc-card', 'aria-labelledby': 'rc-title' }),
    dates: h('section', { class: 'card pad stack kd-card', 'aria-labelledby': 'kd-title' }),
    live: h('p', { class: 'sr-only', 'aria-live': 'polite', role: 'status' }),
  };
  const E = S.els;
  E.main = h('div', { class: 'stack lg course-main' });
  E.side = h('aside', { class: 'side stack course-side', 'aria-label': t('course.side_aria') });
  render(S.app, h('div', { class: 'stack lg course-page' }, E.back, E.hero, E.guide, E.steps, h('div', { class: 'layout-side' }, E.main, E.side), E.live));
  placeSide();
  WIDE.addEventListener('change', placeSide);
}

// Sections follow the order the cycle runs. Phones: one column in that order, so reading and focus
// order match the screen, with "About this course" folded at the end. Wide screens: Predict,
// checkpoint, recall and dates sit in the side column and "About" starts open.
const WIDE = matchMedia('(min-width: 960px)');
function placeSide() {
  const E = S.els; if (!E) return;
  if (WIDE.matches) {
    E.main.replaceChildren(E.player, E.eps, E.weeks, E.forum, E.field, E.docs, E.about);
    E.side.replaceChildren(E.predict, E.cp, E.recall, E.dates);
    E.side.hidden = false;
  } else {
    E.main.replaceChildren(E.predict, E.player, E.eps, E.weeks, E.cp, E.forum, E.field, E.docs, E.recall, E.dates, E.about);
    E.side.hidden = true;
  }
  E.about.open = WIDE.matches;
}

function renderAll(langChange) {
  if (!S.els) {
    if (S.error) renderError(); else if (S.unknown) renderUnknown();
    return;
  }
  const back = backLink();
  S.els.back.replaceWith(back);
  S.els.back = back;
  renderHero(); renderGuide(); renderSteps(); renderPlayer(!langChange); renderEpisodes(); renderWeeks(); renderAbout(); renderForum(); renderField(); renderDocs();
  renderCheckpoint(); renderPredict(); renderRecall(); renderDates();
  if (S.course.later) hideEmpty();
  if (S.course) document.title = `${S.code} · ${pick(S.course, 'name')} · ${t('brand.name')}`;
}

/** A course that was added later (F37) shows only the parts that it has. */
function hideEmpty() {
  const c = S.course; const E = S.els;
  const has = {
    player: c.episodes.length, eps: c.episodes.length, predict: hasTest(c, 'predict'), cp: hasTest(c, 'checkpoint'), recall: hasTest(c, 'checkpoint'),
    forum: c.forum_date || pick(c.forum, 'title') || pick(c.forum, 'summary'), field: c.field_until || c.field.en,
    about: pick(c, 'problem') || c.objectives.length || pick(c, 'used_at') || pick(c, 'kpi'), dates: E.dates.querySelector('li'),
  };
  Object.entries(has).forEach(([k, v]) => { E[k].hidden = !v; });
}

// ---------- hero + stepper ----------
function renderHero() {
  const c = S.course; const st = courseStatus(c);
  let cta = st.cta;
  if (cta && cta.href.startsWith('course.html')) cta = { label: cta.label, href: '#episodes' };
  const waiting = st.key === 'unlock' || st.key === 'closed';
  if (!cta && waiting && c.checkpoint.last_attempt_id) cta = { label: t('course.cp.revisit'), href: quizHref('checkpoint', `&review=${encodeURIComponent(c.checkpoint.last_attempt_id)}`) };
  if (!cta && c.open && !['passed', 'learned', 'open'].includes(st.key) && !waiting) cta = { label: t('cta.watch'), href: '#episodes' };
  if (!cta && st.key === 'passed' && c.checkpoint.last_attempt_id) cta = { label: t('course.cp.review'), href: quizHref('checkpoint', `&review=${encodeURIComponent(c.checkpoint.last_attempt_id)}`) };
  const blink = safeUrl(c.blink_url) ? h('a', { class: 'btn btn-outline-light btn-lg', href: safeUrl(c.blink_url), target: '_blank', rel: 'noopener' }, icon('external'), t('course.playlist')) : null;
  render(S.els.hero, h('div', { class: 'pad' },
    h('div', { class: 'course-hero-grid' },
      h('div', { class: 'stack' },
        h('div', { class: 'row tight' }, codeBadge(c.code), h('span', { class: 'eyebrow', text: t(`family.${c.family}`) })),
        h('h1', { id: 'course-title', text: pick(c, 'name') }),
        pick(c, 'promise') ? h('p', { class: 'sub hero-promise', text: pick(c, 'promise') }) : null,
        h('div', { class: 'row tight hero-chips' },
          chip(t('course.cycle', { n: c.cycle }), '', 'grid'),
          c.online_from ? chip(t('course.online', { range: fmtRange(c.online_from, c.online_to) }), '', 'video') : null,
          c.forum_date ? chip(t('course.forum_chip', { date: fmtShortDate(c.forum_date) }), '', 'users') : null,
          chip(st.label, `st ${st.variant}`, st.icon)),
        c.open ? stepMeter(stepInfo(c), { onHero: true }) : null,
        cta || blink ? h('div', { class: 'row hero-ctas' }, cta ? h('a', { class: 'btn btn-light btn-lg', href: cta.href }, cta.label, icon('arrow-right')) : null, blink) : null))));
}

// ---------- "What to do here" and the course tour ----------
const STAGE_DATE = { learn: 'online_to', prove: 'checkpoint_close', apply: 'forum_date', do: 'field_until', teach: 'teach_date' };
function guideNow(c) {
  if (!c.open) return c.online_from ? t('guide.course.locked', { date: fmtLongDate(c.online_from) }) : t('status.locked');
  const info = stepInfo(c); const st = courseStatus(c); const p = courseProgress(c);
  const due = (c.recall || []).find((r) => r.status === 'due');
  if (due) return t('guide.course.recall', { day: due.day });
  switch (info.key) {
    case 'learn':
      if (!hasTest(c, 'predict') && !p.total) return t('guide.course.learn_weeks');
      if ((!hasTest(c, 'predict') || (c.predict && c.predict.done)) && !(hasTest(c, 'checkpoint') && c.checkpoint_close)) return t('guide.course.learn_only', { n: p.watched, total: p.total });
      return !hasTest(c, 'predict') || c.predict && c.predict.done ? t('guide.course.learn_watch', { n: p.watched, total: p.total, date: fmtShortDate(c.checkpoint_close) }) : t('guide.course.learn_predict');
    case 'prove':
      if (st.key === 'unlock') return t('guide.course.unlock');
      if (st.key === 'closed') return t('guide.course.closed');
      if (st.key === 'retake_wait' || st.key === 'retake') return `${st.label}. ${t('guide.course.retake')}`;
      if (st.key === 'cp_progress') return t('guide.course.cp_continue');
      return c.checkpoint_close ? t('guide.course.prove', { date: fmtLongDate(c.checkpoint_close) }) : st.label;
    case 'apply': return t('guide.course.apply', { date: fmtLongDate(c.forum_date) });
    case 'do': return t('guide.course.do', { date: fmtLongDate(c.field_until) });
    case 'teach': return c.teach_date ? t('guide.course.teach', { date: fmtLongDate(c.teach_date) }) : t('guide.course.done');
    default: return t(c.later ? 'guide.course.done_own' : 'guide.course.done');
  }
}
function guideNext(c) {
  const info = stepInfo(c);
  if (!c.open) return hasTest(c, 'predict') ? t('guide.course.next_open') : '';
  if (info.all) return '';
  const keys = info.steps.map((s) => s.key);
  const nk = keys[keys.indexOf(info.key) + 1];
  if (!nk) return '';
  const d = c[STAGE_DATE[nk]];
  return d ? t('guide.course.next', { stage: t(`steps.${nk}`), date: fmtShortDate(d) }) : t(`steps.${nk}`);
}
function renderGuide() {
  render(S.els.guide, guideBox({ id: 'course', tour: 'course', page: t(S.course.later ? 'guide.course.page_own' : 'guide.course.page'), now: guideNow(S.course), next: guideNext(S.course) }));
}
registerTour('course', () => {
  const q = (sel) => S.app.querySelector(sel);
  return [
    { el: q('.steps-card'), title: t('tour.course.steps_t'), body: t('tour.course.steps_b') },
    { el: q('#episodes'), title: t('tour.course.learn_t'), body: t('tour.course.learn_b') },
    { el: q('.cp-card'), title: t('tour.course.prove_t'), body: t('tour.course.prove_b') },
    { el: q('section[aria-labelledby="forum-title"]'), title: t('tour.course.apply_t'), body: t('tour.course.apply_b') },
    { el: q('section[aria-labelledby="field-title"]'), title: t('tour.course.do_t'), body: t('tour.course.do_b') },
    { el: q('.kd-card'), title: t('tour.course.dates_t'), body: t('tour.course.dates_b') },
  ];
});

function renderSteps() {
  const c = S.course; const p = courseProgress(c); const cp = c.checkpoint || {};
  const sub = {
    learn: learnDone(c) ? t('course.steps.done') : p.total ? t('course.steps.learn_sub', { n: p.watched, total: p.total }) : '',
    prove: cp.status === 'passed' ? t('course.steps.passed_recall', { pct: pct(cp.best_pct), n: p.recallDone }) : (c.checkpoint_close ? t('course.steps.by', { date: fmtShortDate(c.checkpoint_close) }) : ''),
    apply: fmtShortDate(c.forum_date),
    do: c.field_until ? t('course.steps.until', { date: fmtShortDate(c.field_until) }) : '',
    teach: c.teach_date ? fmtShortDate(c.teach_date) : '',
  };
  render(S.els.steps,
    h('h2', { id: 'steps-title', class: 'sr-only', text: t('course.steps.title') }),
    h('ol', { class: `steps${c.later ? ' own' : ''}` }, courseSteps(c).map((s, i) => h('li', { class: s.state, 'aria-current': s.state === 'current' ? 'step' : null },
      h('span', { class: 'dot', 'aria-hidden': 'true' }, s.done ? icon('check') : String(i + 1)),
      h('span', { class: 'lbl', text: t(`steps.${s.key}`) }),
      sub[s.key] ? h('span', { class: 'step-sub', text: sub[s.key] }) : null,
      h('span', { class: 'sr-only', text: ` · ${t(`course.steps.state_${s.state}`)}` })))));
}

// ---------- player ----------
function selected() { return S.course.episodes.find((e) => e.ep === S.sel) || S.course.episodes[0]; }
function selectEp(ep, scroll) {
  if (!hasLinks()) { // no player: take the reader to that row of the episode list
    const r = S.rows.get(ep); if (!r) return;
    r.li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    r.li.classList.remove('flash'); void r.li.offsetWidth; r.li.classList.add('flash');
    r.tick.focus({ preventScroll: true });
    return;
  }
  if (S.sel === ep) { if (scroll) S.els.player.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  S.sel = ep;
  renderPlayer(true);
  S.rows.forEach((r, k) => { r.li.setAttribute('aria-current', String(k === ep)); r.open.setAttribute('aria-current', k === ep ? 'true' : 'false'); });
  if (scroll) S.els.player.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const e = selected();
  announce(t('course.now_showing', { label: epLabel(e), title: epTitle(e) }));
}

function posterEl(e, failed) {
  const c = S.course;
  const url = safeUrl(e.blink_url) || safeUrl(c.blink_url);
  const yt = isYouTube(url);
  const kicker = h('p', { class: 'poster-kicker' }, epLabel(e), e.minutes ? ` · ${t('common.minutes', { n: e.minutes })}` : '');
  let action;
  if (!c.open) {
    action = h('div', { class: 'poster-actions' }, h('span', { class: 'play-btn is-off', 'aria-hidden': 'true' }, icon('lock')),
      h('p', { class: 'poster-note', text: t('course.player.locked', { date: fmtLongDate(c.online_from) }) }));
  } else if (url) {
    action = h('div', { class: 'poster-actions' },
      h('a', { class: 'play-btn', href: url, target: '_blank', rel: 'noopener', 'aria-label': t(yt ? 'course.player.watch_aria_yt' : 'course.player.watch_aria', { label: epLabel(e), title: epTitle(e) }) }, icon('play')),
      h('a', { class: 'btn btn-light', href: url, target: '_blank', rel: 'noopener', tabindex: '-1', 'aria-hidden': 'true' }, t(yt ? 'course.player.watch_yt' : 'course.player.watch'), icon('external', 'sm')));
  } else {
    action = h('div', { class: 'poster-actions' },
      h('span', { class: 'play-btn is-off', 'aria-hidden': 'true' }, icon('play')),
      h('button', { class: 'btn btn-light', type: 'button', disabled: true }, t('course.player.soon')),
      h('p', { class: 'poster-note', text: t('course.player.soon_note') }));
  }
  return h('div', { class: 'poster' },
    kicker,
    h('h3', { text: epTitle(e) }),
    failed ? h('p', { class: 'poster-note', text: t(yt ? 'course.player.embed_failed_yt' : 'course.player.embed_failed') }) : null,
    action);
}

function renderPlayer(force) {
  const e = selected();
  const E = S.els;
  if (!e) { render(E.player, emptyState({ iconName: 'video', title: t('course.player.none') })); return; }
  if (!hasLinks()) {
    clearTimeout(S.player.timer); S.player = { ep: null, iframe: false, timer: null };
    const soon = S.course.online_from && S.course.online_from > todayVN();
    render(E.player, h('div', { class: 'callout info eps-callout' }, icon('video'),
      h('div', { class: 'stack sm' },
        h('h2', { id: 'player-title', class: 'title-sm', text: t('course.player.no_links_title') }),
        h('p', { class: 'small', text: soon ? t('course.player.no_links_future', { date: fmtLongDate(S.course.online_from) }) : t('course.player.no_links_now') }))));
    return;
  }
  // A YouTube link (in embed_url or blink_url) or any https embed_url plays here; see js/video.js.
  const src = playerSrc(e.embed_url, e.blink_url);
  const canEmbed = S.course.open && !!src && !S.embedFailed.has(e.ep);
  const keepFrame = !force && S.player.iframe && S.player.ep === e.ep && canEmbed && E.player.querySelector('iframe');
  let stage;
  if (keepFrame) stage = E.player.querySelector('.player');
  else {
    clearTimeout(S.player.timer);
    stage = h('div', { class: 'player' });
    if (canEmbed) {
      // YouTube refuses to play without the page's origin as referrer (player error 153), so only
      // YouTube frames get the origin (never the path); other players get no referrer at all.
      const yt = isYouTube(src);
      const fr = h('iframe', {
        src, title: t('course.player.iframe_title', { label: epLabel(e), title: epTitle(e) }),
        allow: 'fullscreen; picture-in-picture; encrypted-media', allowfullscreen: true,
        referrerpolicy: yt ? 'strict-origin' : 'no-referrer',
        sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
      });
      let loaded = false;
      fr.addEventListener('load', () => { loaded = true; clearTimeout(S.player.timer); });
      S.player.timer = setTimeout(() => { if (!loaded && S.sel === e.ep) { S.embedFailed.add(e.ep); renderPlayer(true); } }, EMBED_TIMEOUT_MS);
      stage.append(fr);
    } else {
      stage.append(posterEl(e, S.embedFailed.has(e.ep)));
    }
    S.player = { ep: e.ep, iframe: !!canEmbed, timer: S.player.timer };
  }
  const lessonList = lessons();
  const idx = S.course.episodes.indexOf(e);
  const next = S.course.episodes[idx + 1];
  const watchBtn = h('button', { class: `btn ${e.watched ? 'btn-success' : 'btn-secondary'} watch-toggle`, type: 'button', 'aria-pressed': String(!!e.watched), disabled: !S.course.open || S.pending.has(e.ep) },
    icon(e.watched ? 'check-circle' : 'circle'), t(e.watched ? 'course.player.watched' : 'course.player.mark'));
  watchBtn.addEventListener('click', () => toggleWatched(e.ep));
  const nextBtn = next ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => selectEp(next.ep, false) }, t('course.player.next'), icon('arrow-right')) : null;
  const meta = h('div', { class: 'player-meta' },
    h('div', { class: 'stack sm' },
      h('p', { class: 'eyebrow', text: `${epLabel(e)}${!e.trailer && lessonList.length ? ` / ${lessonList.length}` : ''}${e.minutes ? ` · ${t('common.minutes', { n: e.minutes })}` : ''}` }),
      h('h2', { id: 'player-title', text: epTitle(e) }),
      pick(e, 'ideas') ? h('p', { class: 'muted', text: pick(e, 'ideas') }) : null,
      pick(e, 'try') ? h('p', { class: 'try-line' }, icon('zap', 'sm'), h('span', null, h('b', { text: `${t('course.player.try')} ` }), pick(e, 'try'))) : null),
    h('div', { class: 'row player-actions' }, watchBtn, nextBtn));
  render(E.player, stage, meta);
}

// ---------- episode list ----------
function renderEpisodes() {
  const E = S.els; const c = S.course; const p = courseProgress(c);
  S.rows = new Map();
  const linked = hasLinks();
  const list = h('ul', { class: `ep-list${linked ? '' : ' no-links'}` }, c.episodes.map((e) => {
    const inner = [
      h('span', { class: 'ep-title' }, h('span', { class: 'sr-only', text: `${epLabel(e)}: ` }), epTitle(e)),
      h('span', { class: `ep-sub${!e.trailer && !pick(e, 'ideas') ? ' one-line' : ''}` }, h('span', { class: 'ep-ideas', text: e.trailer ? t('course.trailer_sub') : pick(e, 'ideas') || (e.week ? t('course.weeks.week', { n: e.week }) : '') }), e.minutes ? h('span', { class: 'ep-min', text: t('common.minutes', { n: e.minutes }) }) : null),
    ];
    const open = linked
      ? h('button', { class: 'ep-open', type: 'button', 'aria-current': e.ep === S.sel ? 'true' : 'false', onclick: () => selectEp(e.ep, true) }, inner)
      : h('div', { class: 'ep-open' }, inner);
    const tick = h('button', { class: 'tick', type: 'button', 'aria-pressed': String(!!e.watched), 'aria-label': t('course.eps.tick_aria', { label: epLabel(e), title: epTitle(e) }), title: t('course.eps.tick_title'), disabled: !c.open },
      icon(e.watched ? 'check-circle' : 'circle'));
    tick.addEventListener('click', () => toggleWatched(e.ep));
    const li = h('li', { class: `ep${e.watched ? ' watched' : ''}${e.trailer ? ' trailer' : ''}`, 'aria-current': linked ? String(e.ep === S.sel) : null },
      h('span', { class: 'ep-num', 'aria-hidden': 'true' }, e.watched ? icon('check', 'sm') : e.trailer ? icon('play', 'sm') : String(e.ep)), open, tick);
    S.rows.set(e.ep, { li, tick, open });
    return li;
  }));
  render(E.eps,
    h('div', { class: 'card-head eps-head' },
      h('div', { class: 'grow' }, h('h2', { id: 'eps-title', class: 'title-sm', text: t('course.eps.title') }),
        h('p', { class: 'small muted', text: t('course.eps.count', { n: p.watched, total: p.total }) })),
      ring(p.total ? (100 * p.watched) / p.total : 0, { size: 44, stroke: 5, label: `${p.watched}/${p.total}`, ariaLabel: t('course.eps.count', { n: p.watched, total: p.total }) })),
    h('div', { class: 'eps-body' }, list,
      h('p', { class: 'xs muted eps-note' }, icon('info', 'sm'), ' ', t('course.eps.note'))));
}

function updateWatchUI() {
  S.course.episodes.forEach((e) => {
    const r = S.rows.get(e.ep); if (!r) return;
    r.li.classList.toggle('watched', !!e.watched);
    r.tick.setAttribute('aria-pressed', String(!!e.watched));
    r.tick.replaceChildren(icon(e.watched ? 'check-circle' : 'circle'));
    r.tick.toggleAttribute('aria-busy', S.pending.has(e.ep));
    r.li.querySelector('.ep-num').replaceChildren(e.watched ? icon('check', 'sm') : e.trailer ? icon('play', 'sm') : String(e.ep));
  });
  const p = courseProgress(S.course);
  const head = S.els.eps.querySelector('.eps-head');
  if (head) {
    head.querySelector('p').textContent = t('course.eps.count', { n: p.watched, total: p.total });
    head.querySelector('.ring').replaceWith(ring(p.total ? (100 * p.watched) / p.total : 0, { size: 44, stroke: 5, label: `${p.watched}/${p.total}`, ariaLabel: t('course.eps.count', { n: p.watched, total: p.total }) }));
  }
  const focusedWatch = document.activeElement && document.activeElement.classList.contains('watch-toggle');
  renderPlayer(false);
  if (focusedWatch) { const b = S.els.player.querySelector('.watch-toggle'); if (b) b.focus({ preventScroll: true }); }
  renderHero(); renderGuide(); renderSteps(); renderCheckpoint();
}

async function toggleWatched(ep) {
  const e = S.course.episodes.find((x) => x.ep === ep);
  if (!e || S.pending.has(ep) || !S.course.open) return;
  const want = !e.watched;
  e.watched = want; // optimistic
  S.pending.add(ep);
  updateWatchUI();
  try {
    const res = await api.watch(S.code, ep, want);
    if (res && Array.isArray(res.watched)) {
      const set = new Set(res.watched.map(Number));
      S.course.episodes.forEach((x) => { x.watched = set.has(Number(x.ep)); });
    }
    announce(t(want ? 'course.eps.marked' : 'course.eps.unmarked', { label: epLabel(e) }));
    const p = courseProgress(S.course);
    if (want && p.total && p.watched === p.total && !e.trailer) toast(t(hasTest(S.course, 'checkpoint') ? 'course.eps.all_done' : 'status.learned'), 'ok');
  } catch (ex) {
    e.watched = !want; // revert
    toast(`${t('course.eps.save_failed')} ${errorMessage(ex)}`, 'bad');
  } finally {
    S.pending.delete(ep);
    updateWatchUI();
  }
}

// ---------- weekly exercises (F33) ----------
function wkState(n) {
  if (!S.wk.has(n)) S.wk.set(n, { open: null, form: false, boss: null, ticks: null, saving: false, err: '' });
  return S.wk.get(n);
}
const WK_CHIP = { done: ['pass', null], late: ['warn', 'alert'], todo: ['info', 'clock'], locked: ['locked', 'lock'], open: ['info', null] };
function wkChip(w) {
  const st = weekStatus(w, todayVN());
  if (st === 'open') return chip(t('course.weeks.open'), 'info');
  if (st === 'todo' && !w.due) return chip(t('course.weeks.todo'), 'info');
  const label = st === 'done' ? t('course.weeks.submitted', { date: fmtShortDate(w.done.submitted_at) })
    : st === 'locked' ? t('course.weeks.opens_on', { date: fmtShortDate(w.opens) })
      : t(st === 'late' ? 'course.weeks.was_due' : 'course.weeks.due_by', { date: fmtShortDate(w.due) });
  return chip(label, `wk-st ${WK_CHIP[st][0]}`, WK_CHIP[st][1]);
}
function renderWeeks() {
  const list = weeksFor(S.me, S.code);
  S.els.weeks.hidden = !list.length;
  if (!list.length) { S.els.weeks.replaceChildren(); return; }
  const read = list.some((w) => w.labs.length) ? '' : '_read'; // a course without exercises has weeks to watch and read
  render(S.els.weeks,
    h('div', { class: 'row top' }, tile('calendar'), h('div', { class: 'grow stack sm' },
      h('p', { class: 'eyebrow', text: t('course.weeks.eyebrow') }),
      h('h2', { id: 'weeks-title', class: 'title-sm', text: t(`course.weeks.title${read}`) }),
      h('p', { class: 'small muted', text: t(`course.weeks.lead${read}`) }))),
    h('div', { class: 'wk-list' }, list.map((w, i) => weekCard(w, i === 0))));
}
function weekCard(w, current) {
  const st = wkState(w.week);
  if (st.open === null) st.open = current;
  const card = h('details', { class: `fold wk${current ? ' current' : ''}`, open: st.open, dataset: { week: String(w.week) } });
  card.addEventListener('toggle', () => { st.open = card.open; });
  const eps = weekEpisodes(w, S.catalog), work = w.labs.length > 0, no = t('course.weeks.week', { n: w.week }), title = pick(w, 'title') || no;
  render(card,
    h('summary', null,
      h('span', { class: 'wk-sum' },
        h('span', { class: 'wk-no' }, no, current && w.open ? h('span', { class: 'wk-now', text: t('course.weeks.current') }) : null),
        h('h3', { class: `wk-title${title === no ? ' sr-only' : ''}`, text: title }),
        h('span', { class: 'wk-chip' }, wkChip(w))),
      icon('chevron-down', 'fold-chev')),
    h('div', { class: 'pad stack wk-body' },
      h('dl', { class: 'wk-dates' },
        w.opens ? h('div', null, h('dt', { text: t('course.weeks.opens') }), h('dd', { text: fmtShortDate(w.opens) })) : null,
        w.due && work ? h('div', null, h('dt', { text: t('course.weeks.due') }), h('dd', { text: fmtShortDate(w.due) })) : null,
        work ? h('div', { class: 'wk-labs' }, h('dt', { text: t('course.weeks.labs') }), h('dd', { text: labNames(w) })) : null),
      eps.length ? h('div', { class: 'stack sm' },
        h('p', { class: 'small strong ink', text: t('course.weeks.episodes') }),
        h('ul', { class: 'wk-eps' }, eps.map((x) => h('li', null, codeBadge(x.code), weekEpisode(x))))) : null,
      pick(w, 'note') ? h('p', { class: 'small wk-note', text: pick(w, 'note') }) : null,
      w.readings.length ? weekReadings(w) : null,
      !w.open ? h('p', { class: 'small muted', text: t(work ? 'course.weeks.locked' : 'course.weeks.locked_read', { date: fmtLongDate(w.opens) }) })
        : work ? weekLinks(w) : w.readings.length ? null : h('p', { class: 'small muted', text: t('course.weeks.no_readings') }),
      w.open && work ? h('div', { class: 'wk-rec' }) : null));
  if (w.open && work) renderWeekRecord(w, card.querySelector('.wk-rec'));
  return card;
}
/** An episode of the week: this course's jumps to it on the page, the other course's opens its page. */
function weekEpisode({ code, e }) {
  const text = [h('span', { class: 'muted', text: `${t('course.ep_short', { n: e.ep })} · ` }), pick(e, 'title')];
  return code === S.code
    ? h('button', { class: 'link-btn', type: 'button', onclick: () => selectEp(e.ep, true) }, text)
    : h('a', { class: 'link-btn', href: `course.html?c=${encodeURIComponent(code)}#episodes` }, text);
}
function weekReadings(w) {
  const id = `wk${w.week}-read`;
  return h('div', { class: 'stack sm wk-read' }, h('p', { class: 'small strong ink', id, text: t('course.weeks.readings') }),
    h('ul', { class: 'doc-list', 'aria-labelledby': id }, w.readings.map((r, i, all) => h('li', null, docLink(r, i, all)))));
}
function weekLinks(w) {
  const link = (url, cls, ic, key, onclick) => h('a', { class: `btn ${cls}`, href: url, target: '_blank', rel: 'noopener noreferrer', onclick },
    icon(ic, 'sm'), h('span', { text: t(key) }), h('span', { class: 'sr-only', text: ` ${t('course.weeks.week', { n: w.week })} ${t('library.new_tab')}` }));
  const missing = [!w.pack_url && 'course.weeks.no_pack', !w.submit_url && 'course.weeks.no_form'].filter(Boolean);
  return h('div', { class: 'stack sm' },
    h('div', { class: 'row wk-links' },
      w.pack_url ? link(w.pack_url, w.done ? 'btn-secondary' : 'btn-primary', 'download', 'course.weeks.pack') : null,
      // the record form opens under the buttons while the person is in Microsoft Forms (after the click has done its work)
      w.submit_url ? link(w.submit_url, 'btn-secondary', 'send', 'course.weeks.submit', () => setTimeout(() => openWeekForm(w.week, false), 0)) : null,
      w.key_url ? link(w.key_url, 'btn-ghost', 'key', 'course.weeks.key') : null),
    missing.map((k) => h('p', { class: 'small muted', text: t(k) })));
}
const weekOf = (n) => weeksFor(S.me, S.code).find((x) => x.week === n);
const recEl = (n) => S.els.weeks.querySelector(`.wk[data-week="${n}"] .wk-rec`);
function openWeekForm(n, focus) {
  const w = weekOf(n); const st = wkState(n);
  if (!w || !recEl(n) || st.saving) return;
  if (!st.form) {
    st.form = true; st.err = '';
    if (w.done) { st.boss = w.done.boss_score; st.ticks = w.done.ticks; }
    renderWeekRecord(w, recEl(n));
  }
  if (focus) { const r = recEl(n).querySelector('input:checked') || recEl(n).querySelector('input'); if (r) r.focus(); }
}
function closeWeekForm(n) {
  Object.assign(wkState(n), { form: false, boss: null, ticks: null, err: '' });
  renderWeekRecord(weekOf(n), recEl(n));
  const b = recEl(n).querySelector('button'); if (b) b.focus();
}
const labNames = (w) => w.labs.map((l) => t(`course.weeks.lab_${l}`)).join(' · ');
function pickNumber(w, field, max, label, hint) {
  const st = wkState(w.week); const id = `wk${w.week}-${field}`;
  return h('fieldset', { class: 'wk-pick', 'aria-describedby': `${id}-hint` },
    h('legend', { text: label }),
    h('p', { class: 'small muted', id: `${id}-hint`, text: hint }),
    h('div', { class: 'wk-opts' }, Array.from({ length: max + 1 }, (_, n) => h('label', null,
      h('input', { type: 'radio', name: id, value: n, checked: st[field] === n, disabled: st.saving, onchange: () => { st[field] = n; } }), h('span', { text: String(n) })))));
}
function renderWeekRecord(w, el) {
  const st = wkState(w.week);
  if (st.form) {
    const form = h('form', { class: 'panel stack', novalidate: true, 'aria-label': t('course.weeks.record_title', { n: w.week }) },
      h('div', { class: 'stack sm' }, h('h4', { text: t('course.weeks.record_title', { n: w.week }) }), h('p', { class: 'small', text: t('course.weeks.record_body') })),
      w.boss ? pickNumber(w, 'boss', 3, t('course.weeks.boss'), t('course.weeks.boss_hint')) : null,
      pickNumber(w, 'ticks', w.labs.length, t('course.weeks.ticks'), t(w.labs.length > 1 ? 'course.weeks.ticks_hint' : 'course.weeks.ticks_hint_one', { labs: labNames(w) })),
      h('p', { class: 'wk-err', role: 'alert', text: st.err }),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', type: 'submit', disabled: st.saving }, st.saving ? t('onboard.saving') : t('course.weeks.save')),
        h('button', { class: 'btn btn-ghost', type: 'button', disabled: st.saving, onclick: () => closeWeekForm(w.week) }, t('common.cancel'))));
    form.addEventListener('submit', (ev) => { ev.preventDefault(); saveWeek(w.week); });
    render(el, form);
    return;
  }
  if (w.done) {
    render(el, h('div', { class: 'row wk-done' },
      h('p', { class: 'small', tabindex: '-1' }, h('b', { text: t('course.weeks.submitted', { date: fmtShortDate(w.done.submitted_at) }) }),
        w.done.ticks === null ? null : ` · ${[w.done.boss_score === null ? '' : t('course.weeks.record_boss', { boss: w.done.boss_score }), t('course.weeks.record_labs', { ticks: w.done.ticks, max: w.labs.length })].filter(Boolean).join(' · ')}`),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openWeekForm(w.week, true) }, t('course.weeks.update'))));
    return;
  }
  render(el, w.submit_url ? h('button', { class: 'btn btn-ghost wk-mark', type: 'button', onclick: () => openWeekForm(w.week, true) }, icon('check-circle', 'sm'), t('course.weeks.mark')) : null);
}
async function saveWeek(n) {
  const st = wkState(n); const key = `wk${n}`;
  if (st.saving) return;
  const w = weekOf(n); const noBoss = w.boss && st.boss === null;
  if (noBoss || st.ticks === null) {
    st.err = t(w.boss ? 'course.weeks.pick_both' : 'course.weeks.pick_one');
    renderWeekRecord(w, recEl(n));
    const first = recEl(n).querySelector(`input[name="wk${n}-${noBoss ? 'boss' : 'ticks'}"]`); if (first) first.focus();
    return;
  }
  Object.assign(st, { saving: true, err: '' });
  S.pending.add(key);
  renderWeekRecord(weekOf(n), recEl(n));
  try {
    const res = await api.exerciseDone(S.code, n, w.boss ? st.boss : null, st.ticks);
    S.me.weeks.find((x) => x.week === n && x.courses.includes(S.code)).done = res.done;
    Object.assign(st, { form: false, boss: null, ticks: null, saving: false });
    renderWeeks();
    const line = recEl(n) && recEl(n).querySelector('.wk-done p'); if (line) line.focus({ preventScroll: true });
    toast(t('course.weeks.saved', { n }), 'ok');
  } catch (ex) {
    Object.assign(st, { saving: false, err: `${t('course.weeks.save_failed')} ${errorMessage(ex)}` });
    if (recEl(n)) renderWeekRecord(weekOf(n), recEl(n));
  } finally { S.pending.delete(key); }
}

// ---------- about, forum, field ----------
function renderAbout() {
  const c = S.course;
  const byEp = new Map(c.episodes.map((e) => [Number(e.ep), e]));
  render(S.els.about,
    h('summary', { class: 'fold-sum' }, h('h2', { id: 'about-title', text: t('course.about.title') }), icon('chevron-down', 'fold-chev')),
    h('div', { class: 'pad stack about-body' },
    pick(c, 'problem') ? h('div', { class: 'stack sm' }, h('h3', { text: t('course.about.problem') }), h('p', { text: pick(c, 'problem') })) : null,
    !(c.objectives || []).length ? null : h('div', { class: 'stack' }, h('h3', { text: t('course.about.can') }),
      h('ol', { class: 'obj-list' }, (c.objectives || []).map((o) => h('li', null,
        h('div', { class: 'stack sm' },
          h('span', { class: 'ink', text: getLang() === 'vi' ? (o.vi || o.en) : o.en }),
          (o.episodes || []).length ? h('div', { class: 'row tight obj-eps' },
            h('span', { class: 'xs muted', text: t('course.about.taught_in') }),
            o.episodes.map((n) => {
              const e = byEp.get(Number(n));
              return h('button', { class: 'chip ep-chip', type: 'button', 'aria-label': t('course.about.ep_chip_aria', { n, title: e ? epTitle(e) : '' }), onclick: () => selectEp(Number(n), true) }, icon('play'), t('course.ep_short', { n }));
            })) : null))))),
    h('div', { class: 'grid cols-2 about-meta' },
      pick(c, 'used_at') ? h('div', { class: 'stack sm' }, h('h3', null, icon('target', 'sm'), ' ', t('course.about.used_at')), h('p', { class: 'small', text: pick(c, 'used_at') })) : null,
      pick(c, 'kpi') ? h('div', { class: 'stack sm' }, h('h3', null, icon('trend-up', 'sm'), ' ', t('course.about.kpi')), h('p', { class: 'small', text: pick(c, 'kpi') })) : null)));
}

/** "13:30–17:30 · Room 5" from a session row (the Sheet's Sessions tab); '' when it has neither. */
function whenWhere(sess) {
  if (!sess) return '';
  const time = sess.start ? (sess.end ? `${sess.start}–${sess.end}` : sess.start) : '';
  return [time, sess.place || ''].filter(Boolean).join(' · ');
}
function renderForum() {
  const c = S.course; const f = c.forum || {}; const sess = c.session;
  const passed = c.checkpoint && c.checkpoint.status === 'passed';
  const today = todayVN();
  const upcoming = c.forum_date && c.forum_date >= today;
  const ww = whenWhere(sess);
  render(S.els.forum,
    h('div', { class: 'row top' }, tile('users'), h('div', { class: 'grow stack sm' },
      h('p', { class: 'eyebrow', text: t('course.forum.eyebrow') }),
      h('h2', { id: 'forum-title', class: 'title-sm', text: pick(sess, 'title') || pick(f, 'title') || t('course.forum.eyebrow') }),
      c.forum_date ? h('p', { class: 'strong ink' }, fmtLongDate(c.forum_date), h('span', { class: 'muted small', text: upcoming ? ` · ${relDay(c.forum_date)}` : '' })) : null,
      ww ? h('p', { class: 'small' }, icon('clock', 'sm'), ' ', ww) : null)),
    h('p', { class: 'small muted', text: t(sess && sess.kind === 'pitch' ? 'course.forum.format_pitch' : 'course.forum.format') }),
    pick(f, 'summary') ? h('p', { text: pick(f, 'summary') }) : null,
    pick(sess, 'note') ? h('div', { class: 'callout info' }, icon('info'), h('p', { class: 'small', text: pick(sess, 'note') })) : null,
    upcoming && !passed && hasTest(c, 'checkpoint') && c.checkpoint_close ? h('div', { class: 'callout info' }, icon('info'), h('p', { class: 'small', text: t('course.forum.gate', { date: fmtShortDate(c.checkpoint_close) }) })) : null);
}

// Process library (F32): the official documents of the processes tagged with this course in the Sheet.
function renderDocs() {
  const list = processesFor(S.me, S.code);
  S.els.docs.hidden = !list.length;
  if (!list.length) { S.els.docs.replaceChildren(); return; }
  render(S.els.docs,
    h('div', { class: 'row top' }, tile('book'), h('div', { class: 'grow stack sm' },
      h('p', { class: 'eyebrow', text: t('course.docs.eyebrow') }),
      h('h2', { id: 'docs-title', class: 'title-sm', text: t('course.docs.title') }),
      h('p', { class: 'small muted', text: t('course.docs.lead') }))),
    h('ul', { class: 'docs-procs' }, list.map((p) => h('li', { class: 'stack sm' },
      h('p', { class: 'strong ink docs-proc' }, h('span', { text: pick(p, 'name') }), p.owner ? h('span', { class: 'small muted docs-owner', text: t('course.docs.owner', { owner: p.owner }) }) : null),
      docList(p)))),
    h('a', { class: 'link-arrow small', href: 'library.html' }, h('span', { text: t('course.docs.all') }), icon('arrow-right', 'sm')));
}

function renderField() {
  const c = S.course; const f = c.field || {};
  render(S.els.field,
    h('div', { class: 'row top' }, tile('edit'), h('div', { class: 'grow stack sm' },
      h('p', { class: 'eyebrow', text: t('course.field.eyebrow') }),
      h('h2', { id: 'field-title', class: 'title-sm', text: t('course.field.title') }),
      c.field_until ? h('p', { class: 'small muted', text: t('course.field.until', { date: fmtLongDate(c.field_until) }) }) : null)),
    h('dl', { class: 'kv' },
      f.en ? [h('dt', { text: t('course.field.task') }), h('dd', { text: getLang() === 'vi' ? (f.vi || f.en) : f.en })] : null,
      pick(f, 'evidence') ? [h('dt', { text: t('course.field.evidence') }), h('dd', { text: pick(f, 'evidence') })] : null,
      pick(c, 'kpi') ? [h('dt', { text: t('course.field.kpi') }), h('dd', { text: pick(c, 'kpi') })] : null),
    h('div', { class: 'panel stack sm' },
      h('p', { class: 'strong ink' }, icon('check-circle', 'sm'), ' ', t('course.field.signoff')),
      h('ul', { class: 'rubric-mini' }, RUBRIC.map((k) => h('li', null, h('b', { text: t(`course.rubric.${k}`) }), h('span', { text: t(`course.rubric.${k}_meets`) })))),
      h('p', { class: 'xs muted', text: t('course.field.signoff_note') })),
    c.teach_date ? h('div', { class: 'callout success teach-note' }, icon('users'),
      h('p', { class: 'small' }, h('b', { text: `${t('steps.teach')}: ` }),
        t('course.field.teach', { date: fmtLongDate(c.teach_date), title: pick(c.teach_session, 'title') || t('course.forum.eyebrow') }))) : null);
}

// ---------- side: checkpoint, predict, recall, key dates ----------
function gateMeter(best, passed) {
  const b = Math.max(0, Math.min(100, Number(best) || 0));
  const fill = h('i'); fill.style.width = `${b}%`;
  return h('div', { class: `gate${passed ? ' passed' : ''}` },
    h('div', { class: 'gate-track', role: 'img', 'aria-label': t('course.cp.meter_aria', { pct: b }) }, fill, h('b', { class: 'gate-mark' })),
    h('div', { class: 'gate-scale', 'aria-hidden': 'true' }, h('span', { text: t('course.cp.best', { pct: pct(b) }) }), h('span', { class: 'gate-pass', text: t('course.cp.pass_mark') })));
}
function rulesList(c) {
  return h('ul', { class: 'rules' },
    h('li', null, icon('list', 'sm'), h('span', { text: t('course.cp.rule_items') })),
    h('li', null, icon('refresh', 'sm'), h('span', { text: t('course.cp.rule_retake') })),
    h('li', null, icon('users', 'sm'), h('span', { text: t('course.cp.rule_third') })),
    c.checkpoint_close ? h('li', null, icon('calendar', 'sm'), h('span', { text: t('course.cp.rule_close', { date: fmtShortDate(c.checkpoint_close) }) })) : null);
}
function renderCheckpoint() {
  const c = S.course; const cp = c.checkpoint || {}; const p = courseProgress(c);
  const reviewHref = cp.last_attempt_id ? quizHref('checkpoint', `&review=${encodeURIComponent(cp.last_attempt_id)}`) : null;
  let stateChip; let body;
  const btn = (label, href, cls = 'btn-primary') => h('a', { class: `btn ${cls} btn-block`, href }, label, icon('arrow-right'));
  if (!c.open) {
    stateChip = chip(t('status.locked'), 'locked', 'lock');
    body = [h('p', { class: 'small muted', text: t('course.cp.locked', { date: fmtShortDate(c.online_from) }) }), rulesList(c)];
  } else if (cp.status === 'passed') {
    stateChip = chip(t('status.passed'), 'pass', 'check');
    body = [gateMeter(cp.best_pct, true),
      h('p', { class: 'small' }, t('course.cp.passed_on', { date: fmtShortDate(cp.passed_at) }), cp.attempts ? ` · ${t('course.cp.attempts', { count: cp.attempts })}` : ''),
      c.forum_date && c.forum_date >= todayVN() ? h('p', { class: 'small muted', text: t('course.cp.see_you', { date: fmtLongDate(c.forum_date) }) }) : null,
      reviewHref ? btn(t('course.cp.review'), reviewHref, 'btn-secondary') : null];
  } else if (cp.needs_unlock) {
    stateChip = chip(t('status.needs_unlock'), 'warn', 'users');
    body = [cp.best_pct !== null && cp.best_pct !== undefined ? gateMeter(cp.best_pct, false) : null,
      h('div', { class: 'callout warn' }, icon('users'), h('p', { class: 'small', text: t('course.cp.unlock') })),
      reviewHref ? btn(t('course.cp.revisit'), reviewHref, 'btn-secondary') : null];
  } else if (cp.gate_closed) {
    stateChip = chip(t('status.closed'), 'bad', 'alert');
    body = [cp.best_pct !== null && cp.best_pct !== undefined ? gateMeter(cp.best_pct, false) : null,
      h('div', { class: 'callout bad' }, icon('alert'), h('p', { class: 'small', text: t('course.cp.gate_closed', { date: fmtShortDate(c.late_until) }) })),
      reviewHref ? btn(t('course.cp.revisit'), reviewHref, 'btn-secondary') : null];
  } else if (cp.status === 'in_progress') {
    stateChip = chip(t('status.cp_in_progress'), 'info', 'edit');
    body = [h('p', { class: 'small', text: t('course.cp.in_progress') }), btn(t('cta.continue_checkpoint'), quizHref('checkpoint'))];
  } else if (cp.status === 'not_yet') {
    const wait = cp.next_retake_at && Date.parse(cp.next_retake_at) > serverNow();
    stateChip = chip(t('course.cp.not_yet'), 'warn', 'refresh');
    body = [gateMeter(cp.best_pct, false),
      h('p', { class: 'small' }, t('course.cp.attempts', { count: cp.attempts || 1 }), ' · ', t('course.cp.other_form')),
      wait ? h('div', { class: 'callout warn' }, icon('clock'), h('p', { class: 'small', text: t('course.cp.retake_from', { time: fmtDateTime(cp.next_retake_at) }) })) : btn(t('cta.retake'), quizHref('checkpoint')),
      reviewHref ? btn(t('course.cp.revisit'), reviewHref, wait ? 'btn-secondary' : 'btn-ghost') : null];
  } else {
    stateChip = chip(t('course.cp.not_started'), '', 'flag');
    const ready = p.total && p.watched === p.total;
    body = [rulesList(c),
      !ready ? h('p', { class: 'xs muted tip' }, icon('info', 'sm'), ' ', t('course.cp.tip_watch', { n: p.watched, total: p.total })) : null,
      btn(t('cta.checkpoint'), quizHref('checkpoint'))];
  }
  render(S.els.cp,
    h('div', { class: 'card-head' }, tile('flag'), h('h2', { id: 'cp-title', class: 'title-sm grow', text: t('course.cp.title') }), stateChip),
    h('div', { class: 'pad stack' }, body));
}

function renderPredict() {
  const c = S.course; const pr = c.predict || {};
  render(S.els.predict,
    h('div', { class: 'row' }, tile('zap'), h('h2', { id: 'pr-title', class: 'title-sm grow', text: t('course.pr.title') }),
      pr.done ? chip(t('course.pr.done'), 'pass', 'check') : null),
    h('p', { class: 'small muted', text: t('course.pr.body') }),
    !c.open ? null : pr.done
      ? h('div', { class: 'row between' },
        h('p', { class: 'small' }, t('course.pr.last', { pct: pct(pr.last_pct) }), pr.attempts > 1 ? ` · ${t('course.pr.tries', { count: pr.attempts })}` : ''),
        h('a', { class: 'btn btn-ghost', href: quizHref('predict') }, icon('refresh', 'sm'), t('course.pr.again')))
      : h('a', { class: 'btn btn-primary btn-block', href: quizHref('predict') }, t('cta.predict'), icon('arrow-right')));
}

function renderRecall() {
  const c = S.course; const passed = c.checkpoint && c.checkpoint.status === 'passed';
  const rows = (c.recall || []).slice().sort((a, b) => a.day - b.day);
  let body;
  if (!passed && !rows.length) {
    body = [h('p', { class: 'small muted', text: t('course.rc.locked') }),
      h('ul', { class: 'recall-list ghost' }, [2, 7, 30].map((d) => h('li', null, h('span', { class: 'day-pill', text: t('course.rc.day', { n: d }) }), h('span', { class: 'small muted', text: t('course.rc.after_forum', { n: d }) }))))];
  } else if (!rows.length) {
    body = [h('p', { class: 'small muted', text: t('course.rc.pending') })];
  } else {
    body = [h('ul', { class: 'recall-list' }, rows.map((r) => {
      let state;
      if (r.status === 'done') state = chip(t('course.rc.done', { pct: r.score_pct !== null && r.score_pct !== undefined ? pct(r.score_pct) : '' }).trim(), 'pass', 'check');
      else if (r.status === 'due') state = h('a', { class: 'btn btn-primary', href: quizHref('recall', `&day=${r.day}`), 'aria-label': t('course.rc.start_aria', { n: r.day }) }, t('course.rc.start'));
      else state = chip(relDay(r.due_date), 'locked', 'clock');
      return h('li', { class: r.status },
        h('span', { class: 'day-pill', text: t('course.rc.day', { n: r.day }) }),
        h('span', { class: 'grow' }, h('span', { class: 'small strong ink', text: fmtShortDate(r.due_date) }), h('span', { class: 'xs muted', text: r.status === 'due' ? ` · ${t('course.rc.due')}` : '' })),
        state);
    }))];
  }
  render(S.els.recall,
    h('div', { class: 'row' }, tile('refresh'), h('h2', { id: 'rc-title', class: 'title-sm grow', text: t('course.rc.title') })),
    h('p', { class: 'small muted', text: t('course.rc.body') }),
    body);
}

function renderDates() {
  const c = S.course; const today = todayVN();
  const passed = c.checkpoint && c.checkpoint.status === 'passed';
  const rows = [
    { k: 'online', d: c.online_from, end: c.online_to, label: fmtRange(c.online_from, c.online_to) },
    { k: 'close', d: hasTest(c, 'checkpoint') ? c.checkpoint_close : '' },
    { k: 'forum', d: c.forum_date },
    !passed && c.late_until && hasTest(c, 'checkpoint') ? { k: 'late', d: c.late_until } : null,
    { k: 'field', d: c.field_until },
    { k: 'teach', d: c.teach_date },
  ].filter((r) => r && r.d);
  const nextIdx = rows.findIndex((r) => (r.end || r.d) >= today);
  render(S.els.dates,
    h('div', { class: 'row' }, tile('calendar'), h('h2', { id: 'kd-title', class: 'title-sm grow', text: t('course.kd.title') })),
    h('ul', { class: 'kd-list' }, rows.map((r, i) => {
      const past = (r.end || r.d) < today;
      return h('li', { class: past ? 'past' : i === nextIdx ? 'next' : null },
        h('span', { class: 'kd-dot', 'aria-hidden': 'true' }, past ? icon('check', 'sm') : null),
        h('span', { class: 'grow' }, h('span', { class: 'kd-k', text: t(`course.kd.${r.k}`) }), h('span', { class: 'kd-v', text: r.label || fmtShortDate(r.d) })),
        i === nextIdx ? chip(t('course.kd.next'), 'info') : past ? h('span', { class: 'sr-only', text: t('course.kd.past') }) : null);
    })));
}
