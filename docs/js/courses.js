// Course catalogue (docs/data/courses.json, public) merged with the learner's live state from `me`.
// Shared status rules so every page shows the same chip, progress and next step.
import { t, pick } from './i18n.js';
import { serverNow } from './api.js';

let catalogPromise = null;

export function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = fetch(new URL('../data/courses.json', import.meta.url))
      .then((r) => { if (!r.ok) throw new Error(`courses.json HTTP ${r.status}`); return r.json(); });
  }
  return catalogPromise;
}

export const familyClass = (code) => `fam-${String(code || 'A').charAt(0)}`;

/** Today's date (YYYY-MM-DD) in Vietnam, from the server-corrected clock. */
export function todayVN(ms = serverNow()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

export function objectiveEpisodes(course, n) {
  const o = (course.objectives || []).find((x) => Number(x.n) === Number(n));
  return o && Array.isArray(o.episodes) ? o.episodes : [];
}

/** Does the course have this test ('predict' | 'checkpoint')? The first ten always do; a later course may not (F37). */
export const hasTest = (c, kind) => !(c && c.no_tests || []).includes(kind);

/** A course that was added on the admin page (F37). The catalogue does not know it: its texts come with `me`. */
function laterCourse(l) {
  const i = l.info || {};
  const two = (to, from) => ({ [`${to}_en`]: i[`${from}_en`] || i[`${from}_vi`] || '', [`${to}_vi`]: i[`${from}_vi`] || '' });
  return {
    code: l.code, later: true, family: String(l.code).charAt(0), order: 999, cycle: l.cycle, has_trailer: false,
    ...['name', 'promise', 'problem', 'used_at', 'kpi'].reduce((o, k) => ({ ...o, ...two(k, k) }), {}),
    objectives: [1, 2, 3, 4, 5, 6].map((n) => ({ n, en: i[`obj${n}_en`] || i[`obj${n}_vi`] || '', vi: i[`obj${n}_vi`] || '', episodes: [] })).filter((o) => o.en),
    episodes: [], forum: { ...two('title', 'forum_title'), ...two('summary', 'forum_text') },
    field: { en: i.field_en || i.field_vi || '', vi: i.field_vi || '', ...two('evidence', 'evidence') },
  };
}
/** Codes of the catalogue's courses that the owner has hidden (F39). A hidden later course is simply not in `me`. */
const hiddenOf = (me) => new Set((me && me.hidden_courses) || []);
/** The catalogue plus what only `me` knows: courses and episodes that were added later, the week of an episode, and what is hidden. */
export function withLive(cat, me) {
  const live = new Map(((me && me.courses) || []).map((c) => [c.code, c]));
  const full = (c) => {
    const eps = (live.get(c.code) || {}).episodes || [], known = new Set((c.episodes || []).map((e) => Number(e.ep)));
    const week = new Map(eps.filter((e) => e.week).map((e) => [Number(e.ep), e.week]));
    const more = eps.filter((e) => Number(e.ep) > 0 && !known.has(Number(e.ep)) && e.title_en)
      .map((e) => ({ ep: Number(e.ep), title_en: e.title_en, title_vi: e.title_vi || '', ideas_en: e.ideas_en || '', ideas_vi: e.ideas_vi || '', try_en: e.try_en || '', try_vi: e.try_vi || '' }));
    if (!week.size && !more.length) return c;
    return { ...c, has_trailer: c.has_trailer, episodes: [...(c.episodes || []), ...more].map((e) => (week.has(Number(e.ep)) ? { ...e, week: week.get(Number(e.ep)) } : e)) };
  };
  const codes = new Set(cat.courses.map((c) => c.code));
  const later = [...live.values()].filter((l) => l.info && !codes.has(l.code)).map((l) => ({ ...laterCourse(l), has_trailer: (l.episodes || []).some((e) => Number(e.ep) === 0) }));
  const hidden = hiddenOf(me);
  return { ...cat, courses: [...cat.courses.filter((c) => !hidden.has(c.code)), ...later].map(full) };
}

/** Merge static course data with the live course row from `me` (live wins for dates and flags). */
export function mergeCourse(staticCourse, live) {
  const liveEps = new Map(((live && live.episodes) || []).map((e) => [Number(e.ep), e]));
  const eps = [];
  if (staticCourse.has_trailer) eps.push({ ep: 0, title_en: 'Trailer', title_vi: 'Trailer', ideas_en: '', ideas_vi: '', trailer: true });
  (staticCourse.episodes || []).forEach((e) => eps.push({ ...e }));
  const episodes = eps.map((e) => {
    const l = liveEps.get(Number(e.ep)) || {};
    return { ...e, minutes: l.minutes || e.minutes || null, blink_url: l.blink_url || '', embed_url: l.embed_url || '', watched: !!l.watched };
  });
  return {
    ...staticCourse,
    ...(live || {}),
    name_en: staticCourse.name_en, name_vi: staticCourse.name_vi,
    episodes,
    predict: (live && live.predict) || { done: false, attempts: 0, last_pct: null },
    checkpoint: (live && live.checkpoint) || { status: 'not_started', attempts: 0 },
    recall: (live && live.recall) || [],
    open: live ? !!live.open : false,
  };
}

/**
 * The offline sessions (forums, Pitch Day, War Room), oldest first: the Sheet's Sessions tab (sent in
 * `me`) when it has any, otherwise the catalogue defaults. { date, kind, courses: [codes], title_en, … }
 */
export function programSessions(me, cat) {
  const live = me && Array.isArray(me.sessions) && me.sessions.length ? me.sessions : null;
  const list = live || (cat && cat.program && cat.program.sessions) || [], hidden = hiddenOf(me);
  return list.filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')))
    .map((x) => ({ ...x, kind: x.kind || 'forum', courses: Array.isArray(x.courses) ? x.courses : String(x.courses || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean) }))
    .filter((x) => !x.courses.length || x.courses.some((c) => !hidden.has(c))) // the server has left them out already; the catalogue has not
    .map((x) => (hidden.size ? { ...x, courses: x.courses.filter((c) => !hidden.has(c)) } : x))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
/** Date of the first session of a kind (pitch | warroom), falling back to the catalogue's program dates. */
export function sessionDate(sessions, kind, cat) {
  const s = (sessions || []).find((x) => x.kind === kind);
  if (s) return s.date;
  const p = (cat && cat.program) || {};
  return (kind === 'pitch' ? p.pitch_day : kind === 'warroom' ? p.capstone_day : '') || '';
}

export async function journey(me) {
  const cat = withLive(await loadCatalog(), me);
  const live = new Map(((me && me.courses) || []).map((c) => [c.code, c]));
  const sessions = programSessions(me, cat);
  // Course order and cycles come from the Sheet when it sends them (Courses.order), else courses.json.
  const ord = (c) => { const l = live.get(c.code); return l && Number(l.order) > 0 ? Number(l.order) : c.order; };
  return cat.courses.slice().sort((a, b) => ord(a) - ord(b)).map((c) => {
    const m = mergeCourse(c, live.get(c.code));
    // The forum's own session (title, time, place from the Sheet) and Teach: show-and-tell of the field results.
    m.session = sessions.find((x) => x.date === m.forum_date && (!x.courses.length || x.courses.includes(m.code))) || null;
    // field results are shown at the first session after the field work ends (after the forum if no field date)
    const after = m.later && !m.field_until ? '' : [m.forum_date, m.field_until].filter(Boolean).sort().pop();
    const next = after ? sessions.find((x) => x.date > after) : null;
    m.teach_date = next ? next.date : '';
    m.teach_session = next || null;
    return m;
  });
}

const lessonEps = (c) => c.episodes.filter((e) => !e.trailer);

/** Counts behind the stepper and the status chips (no course-progress percentage is shown anywhere). */
export function courseProgress(c) {
  const eps = lessonEps(c);
  const watched = eps.filter((e) => e.watched).length;
  const recallDone = (c.recall || []).filter((r) => r.status === 'done').length;
  const passed = c.checkpoint && c.checkpoint.status === 'passed';
  return { watched, total: eps.length, recallDone, passed };
}

/** True when Predict is done and every episode is ticked (the Learn stage, before the checkpoint). */
export function learnDone(c) {
  const p = courseProgress(c);
  return hasTest(c, 'predict') ? !!(c.predict && c.predict.done) && (p.total > 0 || !!c.later) && p.watched === p.total : p.total > 0 && p.watched === p.total;
}
/** Is there something to tick or answer in the Learn stage? A later course may have only weeks to read. */
const hasLearn = (c) => hasTest(c, 'predict') || courseProgress(c).total > 0;
/** Nothing left to do online: the checkpoint is passed, or without one the Learn stage is over. */
export function courseFinished(c, today = todayVN()) {
  if (hasTest(c, 'checkpoint')) return !!(c.checkpoint && c.checkpoint.status === 'passed');
  return hasLearn(c) ? learnDone(c) : !c.online_to || c.online_to < today;
}

/**
 * The five stages of every course (slide "How each course runs"): done | current | todo.
 * Learn (Predict + episodes) → Prove (checkpoint; recall keeps it fresh) → Apply (forum) →
 * Do (field work until field_until) → Teach (show-and-tell at the first session after the field work).
 * Passing the checkpoint counts Learn as done; a stage whose date has passed counts as done.
 * A course that was added later has only the stages that it has a test or a date for.
 */
export function courseSteps(c, today = todayVN()) {
  const p = courseProgress(c);
  const forumPassed = !!c.forum_date && today > c.forum_date;
  const fieldPassed = !!c.field_until && today > c.field_until;
  const teachPassed = c.teach_date ? today > c.teach_date : fieldPassed;
  const has = { learn: true, prove: hasTest(c, 'checkpoint'), apply: !!c.forum_date, do: !!c.field_until, teach: !!c.teach_date };
  const steps = [
    { key: 'learn', done: learnDone(c) || p.passed || (!hasLearn(c) && !!c.online_to && today > c.online_to) },
    { key: 'prove', done: p.passed },
    { key: 'apply', done: forumPassed },
    { key: 'do', done: fieldPassed },
    { key: 'teach', done: !!teachPassed },
  ].filter((s) => !c.later || has[s.key]);
  const firstTodo = steps.findIndex((s) => !s.done);
  return steps.map((s, i) => ({ ...s, state: s.done ? 'done' : (i === firstTodo && c.open ? 'current' : 'todo') }));
}

/**
 * Where the learner is in the five stages, for the mini stepper: "Stage 2 of 5 · Prove".
 * { steps, n (1-based, the first step not done), total, key, done: count, all: every step done }
 */
export function stepInfo(c, today = todayVN()) {
  const steps = courseSteps(c, today);
  const idx = steps.findIndex((s) => !s.done);
  const doneN = steps.filter((s) => s.done).length;
  return { steps, n: idx < 0 ? steps.length : idx + 1, total: steps.length, key: idx < 0 ? null : steps[idx].key, done: doneN, all: idx < 0 };
}

/**
 * Status chip + call to action for one course.
 * Returns { key, variant: pass|warn|bad|info|locked, icon, label, cta?: {label, href} }.
 */
export function courseStatus(c, now = serverNow()) {
  const today = todayVN(now);
  const cp = c.checkpoint || {};
  const href = (type, extra = '') => `quiz.html?type=${type}&c=${encodeURIComponent(c.code)}${extra}`;
  if (!c.open) {
    const opens = c.online_from && c.online_from > today;
    return { key: 'locked', variant: 'locked', icon: 'lock', label: opens ? t('status.opens', { date: fmtShortDate(c.online_from) }) : t('status.locked') };
  }
  if (cp.status === 'passed') {
    const due = (c.recall || []).find((r) => r.status === 'due');
    if (due) return { key: 'recall', variant: 'info', icon: 'refresh', label: t('status.recall_due'), cta: { label: t('cta.recall'), href: href('recall', `&day=${due.day}`) } };
    return { key: 'passed', variant: 'pass', icon: 'check', label: t('status.passed') };
  }
  // A third try and a late try both reopen after a 15-minute chat with the manager (unlock_retake).
  if (cp.needs_unlock) return { key: 'unlock', variant: 'warn', icon: 'users', label: t('status.needs_unlock') };
  if (cp.gate_closed) return { key: 'closed', variant: 'bad', icon: 'alert', label: t('status.closed') };
  if (cp.status === 'in_progress') return { key: 'cp_progress', variant: 'info', icon: 'edit', label: t('status.cp_in_progress'), cta: { label: t('cta.continue_checkpoint'), href: href('checkpoint') } };
  if (cp.status === 'not_yet') {
    if (cp.next_retake_at && Date.parse(cp.next_retake_at) > now) {
      return { key: 'retake_wait', variant: 'warn', icon: 'clock', label: t('status.retake_at', { time: fmtDateTime(cp.next_retake_at) }) };
    }
    return { key: 'retake', variant: 'warn', icon: 'refresh', label: t('status.retake_now'), cta: { label: t('cta.retake'), href: href('checkpoint') } };
  }
  if (hasTest(c, 'predict') && !(c.predict && c.predict.done)) return { key: 'predict', variant: 'info', icon: 'zap', label: t('status.predict_first'), cta: { label: t('cta.predict'), href: href('predict') } };
  const p = courseProgress(c);
  if (p.watched < p.total) return { key: 'watch', variant: 'info', icon: 'play', label: t('status.watch', { n: p.watched, total: p.total }), cta: { label: t('cta.watch'), href: `course.html?c=${encodeURIComponent(c.code)}#episodes` } };
  if (!hasTest(c, 'checkpoint')) return p.total || hasTest(c, 'predict') ? { key: 'learned', variant: 'pass', icon: 'check', label: t('status.learned') } : { key: 'open', variant: 'info', icon: 'book', label: t('status.open') };
  return { key: 'checkpoint', variant: 'info', icon: 'flag', label: t('status.checkpoint_ready'), cta: { label: t('cta.checkpoint'), href: href('checkpoint') } };
}

/**
 * The single most useful next step for the dashboard hero.
 * { kind: baseline|checkpoint|recall|course|wait|done, course?, label, body, cta? }
 */
export function nextStep(me, courses, now = serverNow()) {
  const today = todayVN(now);
  // Baseline v2 (specs/22): a part in progress first, then the first open part not yet taken.
  const b = me && me.baseline;
  const parts = b && b.parts ? [1, 2, 3].map((n) => ({ n, ...(b.parts[`p${n}`] || {}) })) : [];
  const blPart = parts.find((p) => p.status === 'in_progress') || parts.find((p) => p.open && p.status === 'not_started');
  if (blPart) {
    const going = blPart.status === 'in_progress';
    return { kind: 'baseline', minutes: blPart.minutes, title: t(going ? 'next.baseline_continue' : 'next.baseline', { n: blPart.n, name: t(`baseline.part${blPart.n}.name`) }),
      body: t(going ? 'next.baseline_body_going' : 'next.baseline_body', { min: blPart.minutes || '' }),
      cta: { label: t(going ? 'cta.continue' : 'cta.start_part', { n: blPart.n }), href: `baseline.html?part=${blPart.n}` } };
  }
  const inProg = courses.find((c) => c.open && c.checkpoint && c.checkpoint.status === 'in_progress');
  if (inProg) return { kind: 'checkpoint', course: inProg, ...fromStatus(inProg, now) };
  const recall = courses.find((c) => (c.recall || []).some((r) => r.status === 'due'));
  if (recall) return { kind: 'recall', course: recall, ...fromStatus(recall, now) };
  const active = courses.find((c) => c.open && !courseFinished(c, today));
  if (active) return { kind: 'course', course: active, ...fromStatus(active, now) };
  const upcoming = courses.find((c) => !c.open && c.online_from && c.online_from >= today);
  if (upcoming) return { kind: 'wait', course: upcoming, title: t('next.wait', { code: upcoming.code, name: pick(upcoming, 'name') }), body: t('next.wait_body', { date: fmtLongDate(upcoming.online_from) }) };
  return { kind: 'done', title: t('next.done'), body: t('next.done_body') };
}

function fromStatus(c, now) {
  const s = courseStatus(c, now);
  return { title: `${c.code} · ${pick(c, 'name')}`, body: s.label, status: s, cta: s.cta || { label: t('cta.open_course'), href: `course.html?c=${encodeURIComponent(c.code)}` } };
}

// ---- Date formatting (Vietnam time, EN/VI) ----
const TZ = 'Asia/Ho_Chi_Minh';
const locale = () => (document.documentElement.lang === 'vi' ? 'vi-VN' : 'en-GB');
function toDate(v) {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00+07:00`);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** "Tue 26 Jan" / "T3, 26/1"; the year is added when it is not the current year ("Tue 26 Jan 2027"). */
export function fmtShortDate(v) {
  const d = toDate(v); if (!d) return '';
  const year = (x) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric' }).format(x);
  const otherYear = year(d) !== year(new Date(serverNow()));
  if (locale() === 'vi-VN') {
    const wd = new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, weekday: 'short' }).format(d);
    const dm = new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, day: 'numeric', month: 'numeric', ...(otherYear ? { year: 'numeric' } : {}) }).format(d);
    return `${wd}, ${dm}`;
  }
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', ...(otherYear ? { year: 'numeric' } : {}) }).format(d).replace(',', '');
}
/** "Tuesday 26 January 2027" / "Thứ Ba, 26 tháng 1, 2027" */
export function fmtLongDate(v) {
  const d = toDate(v); if (!d) return '';
  return new Intl.DateTimeFormat(locale(), { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}
/** "Tue 26 Jan, 09:30" */
export function fmtDateTime(v) {
  const d = toDate(v); if (!d) return '';
  const time = new Intl.DateTimeFormat(locale(), { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${fmtShortDate(v)}, ${time}`;
}
/** Whole days from today (VN) to a date: 0 = today, 1 = tomorrow, −1 = yesterday. */
export function daysUntil(dateStr, now = serverNow()) {
  if (!dateStr) return null;
  const a = Date.parse(`${todayVN(now)}T00:00:00+07:00`);
  const b = Date.parse(`${String(dateStr).slice(0, 10)}T00:00:00+07:00`);
  return Math.round((b - a) / 86400000);
}
