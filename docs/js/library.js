// Process library (specs/19 F32): the official document links of each process, from `me.library`
// (the private Sheet's Processes tab). The Hub only keeps links; the files stay in the company OneDrive,
// which decides who may open them. Every link is checked again here (https only) and every text from
// the Sheet is inserted as text.
import { h, icon } from './ui.js';
import { t, pick, getLang } from './i18n.js';
import { todayVN } from './courses.js';

/** "15 Sep 2026" / "15 thg 9, 2026": a review date needs its year. */
function fmtReviewDate(d) {
  try {
    return new Intl.DateTimeFormat(getLang() === 'vi' ? 'vi-VN' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
  } catch (e) { return d; }
}

/** An https link without spaces or quotes, else '' (the server already allows only the company's sites). */
export function safeDocUrl(u) {
  const s = typeof u === 'string' ? u.trim() : '';
  return /^https:\/\/[^\s<>"'`\\]+$/i.test(s) && s.length <= 2000 ? s : '';
}

/** The groups of `me.library` with only processes that have at least one usable link. */
export function libraryOf(me) {
  const groups = Array.isArray(me && me.library) ? me.library : [];
  return groups.map((g) => ({
    ...g,
    processes: (Array.isArray(g.processes) ? g.processes : [])
      .map((p) => ({ ...p, courses: Array.isArray(p.courses) ? p.courses : [], docs: (Array.isArray(p.docs) ? p.docs : []).filter((d) => safeDocUrl(d.url)) }))
      .filter((p) => p.docs.length),
  })).filter((g) => g.processes.length);
}

export function libraryCounts(groups) {
  const processes = groups.reduce((n, g) => n + g.processes.length, 0);
  const docs = groups.reduce((n, g) => n + g.processes.reduce((m, p) => m + p.docs.length, 0), 0);
  return { processes, docs };
}

/** Processes tagged with a course code (for the course page). */
export function processesFor(me, code) {
  return libraryOf(me).flatMap((g) => g.processes.filter((p) => p.courses.includes(code)));
}

/** More than a year since the last review (or never dated: no flag). */
export function reviewDue(doc) {
  if (!doc.reviewed) return false;
  const y = new Date(`${todayVN()}T00:00:00Z`);
  y.setUTCFullYear(y.getUTCFullYear() - 1);
  return doc.reviewed < y.toISOString().slice(0, 10);
}

/** The name shown for a document: its title, or "Official document" (numbered when a process has several untitled ones). */
export function docTitle(doc, i, all) {
  const title = pick(doc, 'title');
  if (title) return title;
  const untitled = all.filter((d) => !pick(d, 'title'));
  return untitled.length > 1 ? t('library.doc_n', { n: untitled.indexOf(doc) + 1 }) : t('library.doc');
}

/** One document as a link that opens in a new tab (no referrer, no opener). */
export function docLink(doc, i, all) {
  const due = reviewDue(doc);
  return h('a', { class: 'doc-link', href: safeDocUrl(doc.url), target: '_blank', rel: 'noopener noreferrer' },
    h('span', { class: 'doc-ico', 'aria-hidden': 'true' }, icon('file', 'sm')),
    h('span', { class: 'doc-text' },
      h('span', { class: 'doc-title', text: docTitle(doc, i, all) }),
      doc.reviewed ? h('span', { class: `doc-rev${due ? ' due' : ''}` }, due ? icon('alert', 'sm') : null,
        t(due ? 'library.reviewed_due' : 'library.reviewed', { date: fmtReviewDate(doc.reviewed) })) : null),
    h('span', { class: 'doc-open', 'aria-hidden': 'true' }, icon('external', 'sm')),
    h('span', { class: 'sr-only', text: ` ${t('library.new_tab')}` }));
}

export function docList(p) {
  return h('ul', { class: 'doc-list' }, p.docs.map((d, i, all) => h('li', null, docLink(d, i, all))));
}
