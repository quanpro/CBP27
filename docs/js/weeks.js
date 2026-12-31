// Weekly exercises (specs/19 F33) and readings (F36): the pack, the Microsoft Forms link and, once released, the answer key of
// each week, from `me.weeks` (the private Sheet's Weeks tab). The Hub keeps only links and the person's own
// record (date, two self-reported numbers); the work itself goes to Microsoft Forms. The server decides
// what is open and when the key link is sent; every link is checked again here (https only) and every text
// from the Sheet is inserted as text.
import { safeDocUrl } from './library.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LABS = ['think', 'build', 'ai'];
/** An empty list: a week with nothing to hand in. */
const labsOf = (v) => { const l = LABS.filter((x) => Array.isArray(v) && v.includes(x)); return l.length || (Array.isArray(v) && !v.length) ? l : LABS; };
const date = (v) => (DATE.test(v || '') ? v : '');
/** The readings of an open week that have a title and a safe link. */
const readingsOf = (w) => (w.open && Array.isArray(w.readings) ? w.readings : [])
  .map((r) => ({ title_en: r.title_en, title_vi: r.title_vi, url: safeDocUrl(r.url) })).filter((r) => r.url && r.title_en);

/** The weeks of a course, the current one first (the last week that has opened), the rest by number. */
export function weeksFor(me, code) {
  const list = (Array.isArray(me && me.weeks) ? me.weeks : [])
    .filter((w) => w && Number.isInteger(w.week) && Array.isArray(w.courses) && w.courses.includes(code))
    .map((w) => ({
      ...w, labs: labsOf(w.labs), boss: w.boss !== false, opens: date(w.opens), due: date(w.due),
      pack_url: safeDocUrl(w.pack_url), submit_url: safeDocUrl(w.submit_url), key_url: safeDocUrl(w.key_url), readings: readingsOf(w),
    }))
    .sort((a, b) => a.week - b.week);
  const cur = currentWeek(list);
  return cur ? [cur, ...list.filter((w) => w !== cur)] : list;
}

/** The open week that opened last (same day: the higher number); before the first one opens, the first week. */
export function currentWeek(list) {
  const open = list.filter((w) => w.open);
  if (!open.length) return list[0] || null;
  return open.reduce((a, b) => (b.opens > a.opens || (b.opens === a.opens && b.week > a.week) ? b : a));
}

/** locked · open (nothing to hand in) · done · late (past the due date, nothing recorded) · todo */
export function weekStatus(w, today) {
  if (!w.labs.length) return w.open ? 'open' : 'locked';
  if (w.done) return 'done';
  if (!w.open) return 'locked';
  return w.due && w.due < today ? 'late' : 'todo';
}

/** That week's episodes in the catalog: [{code, ep}] in the week's course order. */
export function weekEpisodes(w, catalog) {
  return w.courses.flatMap((code) => {
    const c = catalog.courses.find((x) => x.code === code);
    return ((c && c.episodes) || []).filter((e) => e.week === w.week).map((e) => ({ code, e }));
  });
}
