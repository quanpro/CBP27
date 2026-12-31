// What the admin page works on: the data as loaded (base) and as edited here (draft), per area.
import { call } from './session.js';

export const S = { who: '', people: [], names: [], choices: {}, excel: { tabs: [] }, base: {}, draft: {}, seen: {}, since: {} };
const AREAS = ['courses', 'sessions', 'weeks'];
const copy = (v) => JSON.parse(JSON.stringify(v));
const order = {
  courses: (rows) => rows,
  sessions: (rows) => [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
  weeks: (rows) => [...rows].sort((a, b) => Number(a.week) - Number(b.week) || (a.courses < b.courses ? -1 : 1)),
};

export const isDirty = (area) => JSON.stringify(S.draft[area]) !== JSON.stringify(S.base[area]);
export const dirtyAreas = () => AREAS.filter(isDirty);
export function discard(area) { S.draft[area] = copy(S.base[area]); }
export function setArea(area, view) {
  S.base[area] = order[area](view.rows); S.seen[area] = view.seen; S.since[area] = view.page_since;
  discard(area);
}
export function setPerson(p) {
  const i = S.people.findIndex((x) => x.code === p.code);
  if (i < 0) S.people.push(p); else S.people[i] = p;
}
/** Loads everything. Areas with unsaved changes keep them, and with them the old fingerprint: a save then says "stale". */
export async function loadAll() {
  const r = await call('load');
  for (const area of AREAS) if (!S.base[area] || !isDirty(area)) setArea(area, r[area]);
  S.who = r.who; S.people = r.people; S.names = r.names; S.choices = r.choices; S.excel = r.excel;
}
export const isHidden = (code) => !!(S.names.find((c) => c.code === code) || {}).hidden;
export const nameOfPerson = (code) => (S.people.find((p) => p.code === code) || {}).display_name || code;
export const nameOf = (code) => (S.names.find((c) => c.code === code) || {}).name_en || code;
