#!/usr/bin/env node
// Unit tests for backend/Logic.gs (pure functions). Run: node backend/tests/logic.test.js
// Re-runs itself under TZ=UTC, America/New_York and Asia/Ho_Chi_Minh to prove the
// date logic never depends on the machine's time zone.
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const L = require(path.join(__dirname, '..', 'Logic.gs'));

let count = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function eq(a, b, msg) { count++; assert.deepStrictEqual(a, b, msg); }
function ok(v, msg) { count++; assert.ok(v, msg); }

const sha256 = (s) => Array.from(crypto.createHash('sha256').update(s, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b));
const hmac = (secret) => (msg) => crypto.createHmac('sha256', secret).update(msg, 'utf8').digest('base64url');
const T = (s) => Date.parse(s);

// ------------------------------------------------------------ fixtures (invented)
function fxItem(id, answer, extra) {
  return Object.assign({
    item_id: id, assessment: 'checkpoint', course: 'A2', form: 'A', objective: '1', case_id: '',
    stem_en: 'Fixture stem ' + id, stem_vi: 'VI fixture stem ' + id,
    a_en: 'opt a', a_vi: 'vi a', b_en: 'opt b', b_vi: 'vi b', c_en: 'opt c', c_vi: 'vi c', d_en: 'opt d', d_vi: 'vi d',
    answer: answer, why_en: 'because fixture', why_vi: 'vi because', active: 'TRUE'
  }, extra || {});
}
const formIds = Array.from({ length: 10 }, (_, i) => 'FX_A2_A_' + String(i + 1).padStart(2, '0'));
const keyMap = {}; const objMap = {};
formIds.forEach((id, i) => { keyMap[id] = 'abcd'[i % 4]; objMap[id] = String((i % 5) + 1); });

// ------------------------------------------------------------ serveItem
test('serveItem strips answer and why, keeps letters, deterministic shuffle', () => {
  const row = fxItem('FX_A2_A_01', 'c', { mockCorrect: 'c', correct: 'c', secret_col: 'x' });
  const s = L.serveItem(row, 'seed-1');
  const keys = Object.keys(s).sort();
  eq(keys, ['case_id', 'course', 'item_id', 'objective', 'options', 'stem_en', 'stem_vi']);
  const json = JSON.stringify(s);
  ok(!/"answer"|"why_en"|"why_vi"|"why"|"correct"|"mockCorrect"/.test(json), 'no key fields in served item');
  eq(s.options.map((o) => o.id).sort(), ['a', 'b', 'c', 'd']);
  eq(s.options.every((o) => Object.keys(o).sort().join() === 'en,id,vi'), true);
  eq(L.serveItem(row, 'seed-1').options, s.options, 'same seed → same option order');
  const orders = new Set();
  for (let i = 0; i < 30; i++) orders.add(L.serveItem(row, 'seed-' + i).options.map((o) => o.id).join(''));
  ok(orders.size > 5, 'different seeds give different orders');
  eq(L.serveItem(row, 'x').options.find((o) => o.id === 'c').en, 'opt c', 'letter keeps its own text');
  eq(L.serveItem(row).objective, 1);
});

// ------------------------------------------------------------ grade
test('grade: 8/10 passes, 7/10 fails, unanswered = wrong', () => {
  const answers8 = {}; formIds.forEach((id, i) => { answers8[id] = i < 8 ? keyMap[id] : (keyMap[id] === 'a' ? 'b' : 'a'); });
  const g8 = L.grade(formIds, answers8, keyMap, objMap);
  eq(g8.n_correct, 8); eq(g8.score_pct, 80); eq(L.isPass(g8.n_correct, g8.n_items, 0.8), true);
  const answers7 = Object.assign({}, answers8); delete answers7[formIds[7]];
  const g7 = L.grade(formIds, answers7, keyMap, objMap);
  eq(g7.n_correct, 7); eq(g7.score_pct, 70); eq(L.isPass(g7.n_correct, g7.n_items, 0.8), false);
  eq(g7.results[7].your, null, 'unanswered is null');
  eq(L.isPass(8, 10, '80'), true, 'pass mark given as percent');
  eq(g8.by_objective['4'], { n: 2, correct: 1 });
  eq(L.weakObjectives(g8.by_objective), [4, 5]);
  eq(L.grade(formIds, {}, keyMap, objMap).score_pct, 0);
  eq(L.cleanAnswers({ FX_A2_A_01: 'B', FX_A2_A_02: 'z', other: 'a' }, formIds), { FX_A2_A_01: 'b' });
});

test('calibration flags', () => {
  eq(L.calibrationFlag(3, 49), 'rates high, scores low');
  eq(L.calibrationFlag(1, 80), 'rates low, scores high');
  eq(L.calibrationFlag(2, 10), '');
});

// ------------------------------------------------------------ retake / gate
test('canRetake: 23h59m rejected, 24h allowed, attempt 3 needs unlock', () => {
  const last = T('2027-01-10T09:00:00+07:00');
  const r1 = L.canRetake(L.iso7(last), last + (23 * 60 + 59) * 60000, 24, 2, 2, false);
  eq(r1.ok, false); eq(r1.code, 'retake_too_soon'); eq(r1.next_retake_at, '2027-01-11T09:00:00+07:00');
  eq(L.canRetake(L.iso7(last), last + 24 * 3600000, 24, 2, 2, false).ok, true);
  const r3 = L.canRetake(L.iso7(last), last + 25 * 3600000, 24, 3, 2, false);
  eq(r3.code, 'unlock_needed');
  eq(L.canRetake(L.iso7(last), last + 25 * 3600000, 24, 3, 2, true).ok, true);
  eq(L.canRetake('', last, 24, 1, 2, false).ok, true, 'first attempt');
});

test('checkpointGate order and late window', () => {
  const now = T('2027-02-01T10:00:00+07:00');
  const late = L.dayEnd7('2027-02-02');
  const base = { nowMs: now, retakeHours: 24, maxFree: 2, lateUntilMs: late, unusedUnlocks: 0 };
  eq(L.checkpointGate(Object.assign({}, base, { passed: true })).code, 'already_passed');
  eq(L.checkpointGate(Object.assign({}, base, { attemptNo: 2, lastSubmittedMs: now - 3600000 })).code, 'retake_too_soon');
  eq(L.checkpointGate(Object.assign({}, base, { attemptNo: 3, lastSubmittedMs: now - 30 * 3600000 })).code, 'unlock_needed');
  eq(L.checkpointGate(Object.assign({}, base, { attemptNo: 3, lastSubmittedMs: now - 30 * 3600000, unusedUnlocks: 1 })), { ok: true, uses_unlock: true });
  const after = Object.assign({}, base, { nowMs: late + 1, attemptNo: 1 });
  eq(L.checkpointGate(after).code, 'gate_closed');
  eq(L.checkpointGate(Object.assign({}, after, { unusedUnlocks: 1 })).ok, true);
  eq(L.checkpointGate(Object.assign({}, base, { nowMs: late, attemptNo: 1 })).ok, true, 'still open at 23:59:59.999');
  eq(L.unlocksUsed([{ attempt_no: 1, started_ms: now }, { attempt_no: 3, started_ms: now }, { attempt_no: 2, started_ms: late + 5 }], 2, late), 2);
});

test('pickForm balances first attempts over 20 people and alternates later', () => {
  const counts = { A: 0, B: 0 };
  for (let i = 1; i <= 20; i++) {
    const f = L.pickForm(counts, [], 'T' + String(i).padStart(3, '0'), 'A2');
    counts[f]++;
  }
  eq(counts, { A: 10, B: 10 });
  eq(L.pickForm({ A: 3, B: 5 }, [], 'T001', 'A2'), 'A');
  eq(L.pickForm({ A: 5, B: 3 }, [], 'T001', 'A2'), 'B');
  eq(L.pickForm({ A: 0, B: 9 }, ['A'], 'T001', 'A2'), 'B', 'second attempt alternates');
  eq(L.pickForm({}, ['A', 'B'], 'T001', 'A2'), 'A');
  const firsts = ['A2', 'A3', 'A1', 'P1', 'C1', 'P2', 'P3', 'P4', 'P5', 'P6'].map((c) => L.pickForm({ A: 0, B: 0 }, [], 'T001', c));
  ok(firsts.includes('A') && firsts.includes('B'), 'tie-break varies across courses for one person');
  eq(L.pickForm({ A: 0, B: 0 }, [], 't001', 'A2'), L.pickForm({ A: 0, B: 0 }, [], 'T001', 'A2'), 'code is case-insensitive');
});

// ------------------------------------------------------------ shuffle
test('shuffle is deterministic and a permutation', () => {
  const a = Array.from({ length: 40 }, (_, i) => i);
  const s1 = L.shuffle(a, 'attempt-seed');
  eq(L.shuffle(a, 'attempt-seed'), s1);
  eq(s1.slice().sort((x, y) => x - y), a);
  ok(JSON.stringify(s1) !== JSON.stringify(a), 'order changed');
  ok(JSON.stringify(L.shuffle(a, 'other')) !== JSON.stringify(s1));
  eq(a[0], 0, 'input not mutated');
  eq(L.shuffle(['x', 'y', 'z'], 42), L.shuffle(['x', 'y', 'z'], '42'));
});

// ------------------------------------------------------------ recall (F11)
test('recall dates and items', () => {
  eq(L.recallDates('2027-03-23', '2027-03-10', [2, 7, 30]), ['2027-03-25', '2027-03-30', '2027-04-22']);
  eq(L.recallDates('2027-03-23', [2, 7, 30]), ['2027-03-25', '2027-03-30', '2027-04-22'], 'spec 12 signature');
  eq(L.recallDates('2027-03-23', '2027-03-26', [2, 7, 30]), ['2027-03-28', '2027-04-02', '2027-04-25'], 'late pass shifts');
  eq(L.recallDates('2027-12-30', '', [2]), ['2028-01-01']);
  eq(L.recallForm({ A: { taken: true, best_correct: 8 } }), 'B');
  eq(L.recallForm({ B: { taken: true, best_correct: 8 } }), 'A');
  eq(L.recallForm({ A: { taken: true, best_correct: 6 }, B: { taken: true, best_correct: 8 } }), 'A');
  eq(L.recallForm({ A: { taken: true, best_correct: 8, last_ms: 2 }, B: { taken: true, best_correct: 8, last_ms: 1 } }), 'B');
  const d0 = L.recallItems(formIds, 'T001:A2', 0), d1 = L.recallItems(formIds, 'T001:A2', 1), d2 = L.recallItems(formIds, 'T001:A2', 2);
  eq(d0.length, 3);
  eq(new Set(d0.concat(d1, d2)).size, 9, 'three different items per day');
  eq(L.recallItems(formIds.slice().reverse(), 'T001:A2', 0), d0, 'independent of input order');
});

// ------------------------------------------------------------ summarise
test('summarise drops small groups and every manager / test row', () => {
  const rows = [];
  const add = (group, v, extra) => rows.push(Object.assign({ group, roles: 'learner', is_manager: 'FALSE', values: { pct: v } }, extra || {}));
  add('demand', 50); add('demand', 60); add('demand', 70);
  add('supply', 40); add('supply', 50); add('supply', 60);
  add('materials', 90); add('materials', 80); add('cs', 10);
  add('demand', 0, { is_manager: 'TRUE', roles: 'learner;manager' });
  add('supply', 0, { roles: 'learner;manager' });
  add('demand', 0, { roles: 'learner;test' });
  const out = L.summarise(rows, 3);
  eq(out.map((g) => g.group), ['all', 'demand', 'supply'], 'materials (2) and cs (1) dropped');
  eq(out[0].n, 9, 'managers and test users never counted');
  eq(out[1].avg.pct, 60);
  eq(out[0].avg.pct, 510 / 9);
  // complementary rule: only cs (n=1) hidden → hiding 1 person is not enough; next smallest goes too
  const rows2 = rows.filter((r) => r.group !== 'materials' || r.values.pct !== 80).concat([
    { group: 'materials', roles: 'learner', values: { pct: 1 } }, { group: 'materials', roles: 'learner', values: { pct: 2 } }]);
  const out2 = L.summarise(rows2, 3);
  eq(out2.map((g) => g.group).includes('cs'), false);
  const hidden = out2[0].n - out2.slice(1).reduce((s, g) => s + g.n, 0);
  ok(hidden === 0 || hidden >= 3, 'all minus shown groups never reveals fewer than 3 people');
  eq(L.summarise(rows.slice(0, 2), 3), [], 'all suppressed when n < 3');
  const four = [{ group: 'demand', values: { pct: null } }, { group: 'demand', values: { pct: 5 } }, { group: 'demand', values: { pct: 7 } }, { group: 'demand', values: { pct: 9 } }];
  eq(L.summarise(four, 3)[0].avg.pct, 7, 'null values ignored in averages');
  eq(L.summarise(four, 3)[0].count.pct, 3, 'count = people with a value');
  eq(L.summarise(four.slice(0, 3), 3)[0].avg.pct, null, 'a metric only 2 people have is suppressed');
  eq(L.summarise(four.slice(0, 3), 3)[0].n, 3);
});

test('summarise: per-metric counts and complementary suppression (no single result exposed)', () => {
  // first-try pass: only one person in the whole team attempted → no group may show it
  const rows = [];
  ['demand', 'demand', 'demand', 'supply', 'supply', 'supply'].forEach((g, i) => rows.push({ group: g, values: { ftp: i === 0 ? 0 : null, pbf: i % 2 } }));
  let out = L.summarise(rows, 3);
  eq(out.map((g) => [g.group, g.n, g.avg.ftp, g.count.ftp]), [['all', 6, null, 1], ['demand', 3, null, 1], ['supply', 3, null, 0]]);
  eq(out[0].count.pbf, 6); eq(out[0].avg.pbf, 0.5);
  // 4 attempters: demand 3 shown would leave 1 supply person = all − demand → demand hidden too
  const rows2 = rows.map((r, i) => ({ group: r.group, values: { ftp: i < 4 ? 1 : null } }));
  out = L.summarise(rows2, 3);
  eq(out.map((g) => [g.group, g.avg.ftp]), [['all', 1], ['demand', null], ['supply', null]]);
  // 6 attempters, 3 + 3 → both shown
  out = L.summarise(rows.map((r, i) => ({ group: r.group, values: { ftp: i % 2 } })), 3);
  eq(out.map((g) => g.count.ftp), [6, 3, 3]); ok(out.every((g) => g.avg.ftp !== null));
});

test('panel weighting (F20)', () => {
  eq(L.panelWeighted('pitch', { c1: 3, c2: 3, c3: 3, c4: 3, c5: 5 }).toFixed(2), '3.67', 'communication counts double');
  eq(L.panelWeighted('capstone', { c1: 3, c2: 3, c3: 5, c4: 5, c5: 3 }).toFixed(2), '4.14', 'result and value count double');
  eq(L.panelWeighted('pitch', { c1: '5', c2: 5, c3: 5, c4: 5, c5: 5 }), 5);
  eq(L.panelWeighted('pitch', { c1: 3, c2: 3, c3: 3, c4: 3 }), null);
});

// ------------------------------------------------------------ dates (+07:00)
test('date helpers: +07:00 formatting and end-of-day windows', () => {
  eq(L.iso7(T('2026-11-16T02:30:00Z')), '2026-11-16T09:30:00+07:00');
  eq(L.date7(T('2026-11-15T17:00:00Z')), '2026-11-16', 'midnight +07:00 is the next day');
  eq(L.date7(T('2026-11-15T16:59:59Z')), '2026-11-15');
  eq(L.dayEndIso7('2026-11-27'), '2026-11-27T23:59:59+07:00');
  eq(L.iso7(L.dayEnd7('2026-11-27')), '2026-11-27T23:59:59+07:00');
  eq(L.windowState(T('2026-11-27T23:59:59+07:00'), '2026-11-16', '2026-11-27'), 'open');
  eq(L.windowState(T('2026-11-28T00:00:00+07:00'), '2026-11-16', '2026-11-27'), 'after');
  eq(L.windowState(T('2026-11-15T23:59:59+07:00'), '2026-11-16', '2026-11-27'), 'before');
  eq(L.windowState(T('2026-11-16T00:00:00+07:00'), '2026-11-16', '2026-11-27'), 'open');
  eq(L.addDays('2027-02-27', 2), '2027-03-01');
  eq(L.parseTime('2027-01-04'), T('2027-01-04T00:00:00+07:00'));
  eq(L.parseTime('2027-01-04 08:00'), T('2027-01-04T08:00:00+07:00'));
  eq(L.parseTime('2027-01-04T08:00:00+0700'), T('2027-01-04T08:00:00+07:00'));
  eq(Number.isNaN(L.parseTime('soon')), true);
  eq(L.cellToString(new Date(T('2027-01-04T00:00:00+07:00'))), '2027-01-04', 'coerced Sheet date');
  eq(L.cellToString(new Date(T('2027-01-04T08:15:00+07:00'))), '2027-01-04T08:15:00+07:00');
  eq(L.cellToString(true), 'TRUE');
  eq(L.normWave(new Date(T('2026-11-01T00:00:00+07:00'))), '2026-11');
  eq(L.normWave('2026-11'), '2026-11');
  eq(L.normDate('2027-01-04T23:30:00+07:00'), '2027-01-04');
});

test('ISO weeks in +07:00 and streak multiplier', () => {
  eq(L.isoWeekKey(T('2027-01-04T05:00:00+07:00')), '2027-W01', 'Monday +07:00 although Sunday in UTC');
  eq(L.isoWeekKey(T('2027-01-03T23:30:00+07:00')), '2026-W53');
  eq(L.isoWeekKey(T('2026-11-16T09:00:00+07:00')), '2026-W47');
  eq(L.isoWeekKey(T('2027-12-31T12:00:00+07:00')), '2027-W52');
  const now = T('2027-01-20T10:00:00+07:00'); // Wed, W03
  const s = L.streak([T('2027-01-05T10:00:00+07:00'), T('2027-01-12T10:00:00+07:00'), T('2027-01-13T10:00:00+07:00'), T('2027-01-19T10:00:00+07:00'), T('2026-12-01T10:00:00+07:00')], now);
  eq(s, { current_weeks: 3, active_this_week: true, active_weeks_total: 4, multiplier: 1.04, weeks_total_program: 52,
    recent: [false, false, false, false, true, false, false, false, false, true, true, true] }); // 2026-12-01 is 7 weeks back
  const s2 = L.streak([T('2027-01-12T10:00:00+07:00')], now);
  eq(s2.current_weeks, 1, 'last week still counts until this week ends');
  eq(s2.active_this_week, false);
  eq(L.streak([], now), { current_weeks: 0, active_this_week: false, active_weeks_total: 0, multiplier: 1, weeks_total_program: 52, recent: Array(12).fill(false) });
  const many = Array.from({ length: 52 }, (_, i) => T('2027-01-05T10:00:00+07:00') + i * 7 * 86400000);
  eq(L.streak(many, T('2027-12-30T10:00:00+07:00')).multiplier, 1.68, '1.01^52');
  // Tết week (Mon 2027-02-08) skipped: neither breaks nor adds
  const tet = ['2027-02-08'];
  const feb = [T('2027-02-01T10:00:00+07:00'), T('2027-02-15T10:00:00+07:00')];
  eq(L.streak(feb, T('2027-02-16T10:00:00+07:00')).current_weeks, 1, 'without the skip the gap breaks the streak');
  const sk = L.streak(feb, T('2027-02-16T10:00:00+07:00'), tet);
  eq(sk.current_weeks, 2, 'the skipped week does not break it');
  eq(sk.recent.slice(-3), [true, false, true], 'strip: W05 active, Tết week false, this week active');
  eq(L.streak(feb.concat([T('2027-02-10T10:00:00+07:00')]), T('2027-02-16T10:00:00+07:00'), tet).current_weeks, 2, 'activity in a skipped week adds nothing');
  eq(L.streak(feb.concat([T('2027-02-10T10:00:00+07:00')]), T('2027-02-16T10:00:00+07:00'), tet).active_weeks_total, 3, 'active_weeks_total unchanged');
  eq(L.streak([T('2027-02-01T10:00:00+07:00')], T('2027-02-10T10:00:00+07:00'), tet).current_weeks, 1, 'this week is the skipped week');
  eq(L.streak(feb, T('2027-02-16T10:00:00+07:00'), ['2027-02-10']).current_weeks, 2, 'any day of the week names it');
  eq(L.streak([T('2027-02-01T10:00:00+07:00')], T('2027-02-23T10:00:00+07:00'), tet).current_weeks, 0, 'a real missed week still breaks');
});

// ------------------------------------------------------------ crypto
test('hashPin with pepper and salt; tokens sign and verify', () => {
  const h = L.hashPin('pep', 'salt1', '246810', sha256);
  eq(h, crypto.createHash('sha256').update('pep:salt1:246810').digest('hex'));
  ok(h !== L.hashPin('pep', 'salt2', '246810', sha256), 'salt matters');
  ok(h !== L.hashPin('pep2', 'salt1', '246810', sha256), 'pepper matters');
  eq(L.constantTimeEqual('abc', 'abc'), true); eq(L.constantTimeEqual('abc', 'abd'), false); eq(L.constantTimeEqual('', ''), false);
  const now = T('2027-01-04T08:00:00+07:00');
  const tok = L.signToken({ c: 'T001', e: now + 6 * 3600000, v: 2 }, hmac('s3cret'));
  ok(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(tok));
  const v = L.verifyToken(tok, now, hmac('s3cret'));
  eq(v.ok, true); eq(v.payload.c, 'T001'); eq(v.payload.v, 2);
  eq(L.verifyToken(tok, now + 6 * 3600000 + 1, hmac('s3cret')).reason, 'expired');
  eq(L.verifyToken(tok, now, hmac('other')).reason, 'bad_signature');
  const parts = tok.split('.');
  const forged = 'v1.' + L.b64urlEncode(JSON.stringify({ c: 'T010', e: now + 1e9, v: 2 })) + '.' + parts[2];
  eq(L.verifyToken(forged, now, hmac('s3cret')).ok, false, 'payload swap rejected');
  eq(L.verifyToken('garbage', now, hmac('s3cret')).reason, 'malformed');
  eq(L.verifyToken(null, now, hmac('s3cret')).ok, false);
  eq(L.b64urlDecode(L.b64urlEncode('Mỗi tuần {x}')), 'Mỗi tuần {x}');
  eq(L.b64urlEncode('ab?'), Buffer.from('ab?').toString('base64url'));
});

test('lockout: 15 → 30 min within 7 days, 3rd lock in 7 days needs an admin, rolling window', () => {
  const t0 = T('2026-11-16T09:00:00+07:00');
  const l1 = L.nextLock([], t0);
  eq([l1.count, l1.hard, l1.locked_until - t0], [1, false, 15 * 60000]);
  const l2 = L.nextLock(l1.history, t0 + 3 * 86400000);
  eq([l2.count, l2.hard, l2.locked_until - (t0 + 3 * 86400000)], [2, false, 30 * 60000]);
  const l3 = L.nextLock(l2.history, t0 + 6 * 86400000);
  eq([l3.count, l3.hard, l3.locked_until], [3, true, Infinity], 'third lock within 7 days is permanent');
  eq(l3.history.length, 3);
  eq(L.nextLock(l1.history, t0 + 7 * 86400000 + 1).count, 1, 'older than 7 days no longer counts');
  eq(L.nextLock([t0 - 8 * 86400000, t0 - 86400000], t0).count, 2, 'rolling window, not per calendar day');
  eq(L.nextLock(['2026-11-15T09:00:00+07:00', 'junk'], t0).count, 2, 'ISO history accepted');
  eq(L.nextLock([t0, t0], t0 + 1000).count, 2, 'duplicates ignored');
  eq(L.lockMinutes(2), 30); eq(L.HARD_LOCK_AFTER, 3);
});

test('PIN strength, word count, codes, names, roles, reveal rule', () => {
  eq(L.pinProblem('135790'), null);
  ok(L.pinProblem('111111')); ok(L.pinProblem('123456')); ok(L.pinProblem('654321')); ok(L.pinProblem('12345')); ok(L.pinProblem('12a456'));
  ok(L.pinProblem('135790', '135790'), 'same as old');
  const p = L.pinFromHex('9f86d081884c7d65'); ok(p === null || /^\d{6}$/.test(p));
  eq(L.wordCount('  one two\nthree  '), 3); eq(L.wordCount(''), 0);
  eq(L.wordCount(Array(61).fill('w').join(' ')) <= 60, false);
  eq(L.isValidCode(' t001 '), true); eq(L.isValidCode('ab'), false); eq(L.isValidCode('T 01'), false);
  eq(L.firstName('Fixture Family Alpha', ''), 'Alpha'); eq(L.firstName('Fixture Alpha', 'Al'), 'Al');
  eq(L.publicRoles('learner;test;panel', true), ['learner', 'manager', 'panel']);
  eq(L.publicRoles('', false), ['learner'], 'blank roles = learner');
  eq(L.publicRoles('panel', false), ['panel'], 'a judge is not a learner');
  eq(L.toBool('true'), true); eq(L.toBool('1'), true); eq(L.toBool('FALSE'), false); eq(L.toBool(''), false);
  const lateEnd = L.dayEnd7('2027-02-02');
  eq(L.revealKey(false, lateEnd, '2027-02-02'), false, 'not passed');
  eq(L.revealKey(false, lateEnd + 365 * 86400000, '2027-02-02'), false, 'never revealed by time alone');
  eq(L.revealKey(true), true, 'passed');
  eq(L.guardCell('=HYPERLINK("x")'), ' =HYPERLINK("x")'); eq(L.guardCell('plain'), 'plain');
  eq(L.escapeHtml('<a href="x">'), '&lt;a href=&quot;x&quot;&gt;');
});

test('CSV parsing and bank validation', () => {
  const rows = L.parseCsv('﻿a,b,c\r\n1,"two, 2","say ""hi"""\n\n4,5,6');
  eq(rows, [['a', 'b', 'c'], ['1', 'two, 2', 'say "hi"'], ['4', '5', '6']]);
  const courses = [{ code: 'A2', self_en: 's', obj1_en: 'o1', obj2_en: 'o2', online_from: '2027-01-04', checkpoint_close: '2027-01-22', forum_date: '2027-01-26', field_until: '2027-02-26', order: '1' }];
  const items = [fxItem('FX_A2_A_01', 'b', { objective: '2' }), fxItem('FX_A2_A_01', 'e', { objective: '7' }), fxItem('FX_A2_A_03', 'a', { form: 'PR', case_id: 'NOPE' })];
  const v = L.validateBank(items, courses, []);
  ok(v.errors.some((e) => /duplicate item_id/.test(e)));
  ok(v.errors.some((e) => /answer must be/.test(e)));
  ok(v.errors.some((e) => /objective must be 1–2/.test(e)));
  ok(v.errors.some((e) => /form must be A or B/.test(e)));
  ok(v.errors.some((e) => /case_id NOPE/.test(e)));
  ok(v.warnings.some((e) => /expected 10/.test(e)));
  eq(L.validateBank([fxItem('FX_A2_A_09', 'a')], courses, []).errors, []);
  const old = L.validateBank([fxItem('FX_A2_A_09', 'a'), fxItem('FX_BL_OLD_01', 'z', { assessment: 'baseline', form: 'BL' })], courses, []);
  eq(old.errors, [], 'old v1 baseline rows in Items are ignored, not validated');
  ok(old.warnings.some((w) => /1 old baseline row/.test(w)));
});

// ------------------------------------------------------------ Baseline v2 (specs/22), invented items
const BL = require('./fixtures.js');
const BL_ITEMS = BL.buildBaselineItems().map((r, i) => L.normBaselineItem(r, i));
const BL_BYID = Object.fromEntries(BL_ITEMS.map((i) => [i.item_id, i]));
const blOf = (pred) => L.blSortItems(BL_ITEMS.filter(pred));

test('baseline items: normalised, sorted, served through a whitelist (no keys, step, move, gate, level, charter)', () => {
  const p1b = blOf((i) => i.assessment === 'baseline_p1' && i.form === 'B');
  eq(p1b.length, 32); eq(p1b.slice(0, 22).every((i) => i.section === 'A'), true); eq(p1b[22].item_id, 'MOCK-BL-1B-B01');
  const it = BL_BYID['MOCK-BL-1B-A03'];
  eq(it.exhibit_ids, ['MOCK-EX-B-C1-T1', 'MOCK-EX-B-C1-T2']); eq(it.part, 1); eq(it.order, 3);
  const s = L.serveBaselineItem(it, 'seed-1');
  eq(Object.keys(s).sort(), ['case_id', 'exhibit_ids', 'item_id', 'options', 'section', 'stem_en', 'stem_vi', 'type']);
  eq(s.type, 'mcq'); eq(s.options.map((o) => o.id).sort(), ['a', 'b', 'c', 'd']);
  eq(L.serveBaselineItem(it, 'seed-1').options, s.options, 'same seed → same order');
  const sj = L.serveBaselineItem(BL_BYID['MOCK-BL-2S01'], 'x');
  eq(Object.keys(sj).sort(), ['item_id', 'options', 'stem_en', 'stem_vi', 'type']); eq(sj.type, 'sjt');
  const r3 = L.serveBaselineItem(BL_BYID['MOCK-BL-2R03']);
  eq(Object.keys(r3).sort(), ['allow_nr', 'anchor1_en', 'anchor1_vi', 'anchor4_en', 'anchor4_vi', 'item_id', 'text_en', 'text_vi', 'type']);
  eq([r3.type, r3.allow_nr, r3.text_en], ['rating', true, 'I do mock behaviour 3.'], 'self wording');
  eq(L.serveBaselineItem(BL_BYID['MOCK-BL-2R04']).allow_nr, false);
  eq(L.managerRatingItem(BL_BYID['MOCK-BL-2R03']).text_en, 'He/she does mock behaviour 3.', 'manager wording');
  for (const x of BL_ITEMS) {
    const json = JSON.stringify([L.serveBaselineItem(x, 's'), L.managerRatingItem(x)]);
    for (const k of L.BL_PRIVATE_FIELDS) ok(!json.includes('"' + k + '"'), x.item_id + ' never carries ' + k);
    ok(!json.includes('Mock reason'), 'no why text');
  }
  eq(L.normCharter('3.0'), '3'); eq(L.normCharter('qws'), 'QWS'); eq(L.normCharter('7'), '');
  eq(L.blPart('baseline_p2'), 2); eq(L.blPart('baseline'), 0);
});

test('baseline answers: per-type cleaning, SJT lock rule (both picks, most ≠ least)', () => {
  const ids = ['MOCK-BL-1B-A01', 'MOCK-BL-2S01', 'MOCK-BL-2R01', 'MOCK-BL-2R03'];
  const c = L.cleanBlAnswers({
    'MOCK-BL-1B-A01': 'C', 'MOCK-BL-2S01': { most: 'B', least: 'z' }, 'MOCK-BL-2R01': 'NR', 'MOCK-BL-2R03': 'nr', other: 'a'
  }, ids, BL_BYID);
  eq(c, { 'MOCK-BL-1B-A01': 'c', 'MOCK-BL-2S01': { most: 'b' }, 'MOCK-BL-2R03': 'NR' }, 'NR only where allow_nr; partial SJT kept while saving');
  eq(L.cleanBlAnswers({ 'MOCK-BL-2R01': '4', 'MOCK-BL-2R03': 0 }, ids, BL_BYID), { 'MOCK-BL-2R01': 4 });
  eq(L.cleanBlValue(BL_BYID['MOCK-BL-2R01'], 2.5), undefined);
  eq(L.cleanBlValue(BL_BYID['MOCK-BL-2S01'], 'b'), undefined, 'an SJT answer is an object');
  const sjt = ['MOCK-BL-2S01', 'MOCK-BL-2S02'];
  eq(L.sjtLockProblem(sjt, { 'MOCK-BL-2S01': { most: 'a', least: 'b' } }), 'MOCK-BL-2S02');
  eq(L.sjtLockProblem(sjt, { 'MOCK-BL-2S01': { most: 'a', least: 'a' }, 'MOCK-BL-2S02': { most: 'a', least: 'b' } }), 'MOCK-BL-2S01', 'most = least rejected');
  eq(L.sjtLockProblem(sjt, { 'MOCK-BL-2S01': { most: 'a', least: 'c' }, 'MOCK-BL-2S02': { most: 'd', least: 'b' } }), null);
});

test('Part 1 form choice: override wins, balance by role, hash tie, re-test swap, backup never automatic', () => {
  eq(L.chooseP1Form({ override: 'a', live: ['B', 'C'], counts: { B: 0, C: 0 }, code: 'T1', wave: '2026-11' }), { form: 'A', reason: 'override' });
  eq(L.chooseP1Form({ override: 'Z', live: ['B', 'C'], counts: { B: 3, C: 2 }, code: 'T1', wave: '2026-11' }).form, 'C', 'invalid override ignored');
  eq(L.chooseP1Form({ live: ['B', 'C'], counts: { B: 1, C: 2 }, code: 'T1', wave: '2026-11' }), { form: 'B', reason: 'balance' });
  // 20 people arriving one by one within one role stay balanced; the backup is never chosen
  const counts = { B: 0, C: 0 };
  for (let i = 0; i < 20; i++) {
    const f = L.chooseP1Form({ live: ['B', 'C'], counts, code: 'P' + i, wave: '2026-11' }).form;
    ok(f === 'B' || f === 'C', 'never the backup');
    counts[f]++;
    ok(Math.abs(counts.B - counts.C) <= 1, 'balanced after ' + (i + 1));
  }
  const ties = new Set();
  for (let i = 0; i < 20; i++) ties.add(L.chooseP1Form({ live: ['B', 'C'], counts: { B: 0, C: 0 }, code: 'X' + i, wave: '2026-11' }).form);
  eq(ties.size, 2, 'the hash spreads ties over both live forms');
  eq(L.chooseP1Form({ live: ['B', 'C'], counts: {}, code: 'Q', wave: 'w' }), L.chooseP1Form({ live: ['B', 'C'], counts: {}, code: 'Q', wave: 'w' }), 'deterministic');
  eq(L.chooseP1Form({ live: ['B', 'C'], counts: { B: 0, C: 9 }, previousForm: 'B', code: 'T1', wave: '2027-12' }), { form: 'C', reason: 'retest_swap' });
  eq(L.chooseP1Form({ live: ['B', 'C'], counts: { B: 4, C: 1 }, previousForm: 'A', code: 'T1', wave: '2027-12' }), { form: 'C', reason: 'retest_balance' }, 'took the backup → fewer starts');
  eq(L.chooseP1Form({ live: [], counts: {} }).form, '');
});

test('Part 3 module routing: p3_module wins, else role_area', () => {
  eq(L.p3ModuleFor('', 'demand'), 'DP'); eq(L.p3ModuleFor('', 'supply'), 'SP'); eq(L.p3ModuleFor('', 'materials'), 'RPM'); eq(L.p3ModuleFor('', 'CS'), 'CS');
  eq(L.p3ModuleFor('rpm', 'demand'), 'RPM'); eq(L.p3ModuleFor('XX', 'supply'), 'SP'); eq(L.p3ModuleFor('', ''), '');
});

test('scoring: Part 1 by section/step/move/course, SJT points with most = least scoring 0, Part 3 level', () => {
  const served = blOf((i) => i.assessment === 'baseline_p1' && i.form === 'A').map((i) => i.item_id);
  const all = Object.fromEntries(served.map((id) => [id, BL_BYID[id].answer]));
  const r = L.scoreBlMcq(served, all, BL_BYID);
  eq([r.n, r.correct, r.pct], [32, 32, 100]);
  eq(r.by_section, { A: { n: 22, correct: 22 }, B: { n: 10, correct: 10 } });
  eq(Object.keys(r.by_move).sort(), ['ASK', 'CHECK', 'SHAPE', 'SIZE', 'SO WHAT'], 'the — move of Section B is not a move');
  eq(r.by_step['Logical reasoning'], { n: 10, correct: 10 });
  const a1 = served.filter((id) => [1, 2, 3, 4].includes(L.stepNumber(BL_BYID[id].step))).length;
  eq(r.by_course.A1.n, a1);
  const c1 = served.filter((id) => BL_BYID[id].move === 'SO WHAT' || L.stepNumber(BL_BYID[id].step) === 6).length;
  eq(r.by_course.C1.n, c1, 'C1: SO WHAT or step 6, each item counted once');
  const half = Object.fromEntries(served.slice(0, 16).map((id) => [id, BL_BYID[id].answer]));
  eq(L.scoreBlMcq(served, half, BL_BYID).pct, 50, 'unanswered = wrong');

  const sjt = blOf((i) => i.item_type === 'sjt').map((i) => i.item_id);
  const keyed = Object.fromEntries(sjt.map((id) => [id, { most: BL_BYID[id].answer_most, least: BL_BYID[id].answer_least }]));
  const sj = L.scoreSjt(sjt, keyed, BL_BYID);
  eq([sj.points, sj.max, sj.pct], [30, 30, 100]); eq(sj.by_charter['1'], { sjt_points: 6, sjt_max: 6 });
  const one = Object.assign({}, keyed, { 'MOCK-BL-2S01': { most: BL_BYID['MOCK-BL-2S01'].answer_most, least: BL_BYID['MOCK-BL-2S01'].answer_most } });
  eq(L.scoreSjt(sjt, one, BL_BYID).points, 28, 'most = least scores 0 for that item');
  const mostOnly = Object.assign({}, keyed, { 'MOCK-BL-2S02': { most: BL_BYID['MOCK-BL-2S02'].answer_most } });
  eq(L.scoreSjt(sjt, mostOnly, BL_BYID).points, 29);

  eq(L.blLevel({ BA: { n: 3, correct: 3 }, WK: { n: 6, correct: 5 }, FO: { n: 6, correct: 4 }, LE: { n: 3, correct: 3 } }), 'WK', 'FO 67 % < 70 stops the climb');
  eq(L.blLevel({ BA: { n: 3, correct: 2 }, WK: { n: 6, correct: 6 } }), null, 'BA below 70 → no level');
  eq(L.blLevel({ BA: { n: 10, correct: 7 }, WK: { n: 10, correct: 7 }, FO: { n: 10, correct: 7 }, LE: { n: 10, correct: 7 } }), 'LE', '70 % counts');
});

test('rating validation and means (NR, NA left out)', () => {
  const rate = blOf((i) => i.item_type === 'rating');
  eq(L.cleanRatingValues({ 'MOCK-BL-2R01': 4, 'MOCK-BL-2R02': 'na', 'MOCK-BL-2R03': '', 'MOCK-BL-ZZ': 1 }, rate, 'manager'),
    { values: { 'MOCK-BL-2R01': 4, 'MOCK-BL-2R02': 'NA', 'MOCK-BL-2R03': '' }, bad: null });
  eq(L.cleanRatingValues({ 'MOCK-BL-2R01': 5 }, rate, 'manager').bad, 'MOCK-BL-2R01');
  eq(L.cleanRatingValues({ 'MOCK-BL-2R01': 'NR' }, rate, 'manager').bad, 'MOCK-BL-2R01', 'NR is self only');
  eq(L.cleanRatingValues({ 'MOCK-BL-2R03': 'NR' }, rate, 'self').values, { 'MOCK-BL-2R03': 'NR' });
  eq(L.cleanRatingValues({ 'MOCK-BL-2R04': 'NR' }, rate, 'self').bad, 'MOCK-BL-2R04', 'NR only where allow_nr');
  eq(L.cleanRatingValues({ 'MOCK-BL-2R01': 'NA' }, rate, 'self').bad, 'MOCK-BL-2R01', 'NA is manager only');
  const m = L.ratingMeans({ 'MOCK-BL-2R01': 4, 'MOCK-BL-2R02': 2, 'MOCK-BL-2R03': 'NR', 'MOCK-BL-2R05': 'NA', 'MOCK-BL-2R06': 3 }, rate);
  eq([m.mean, m.n], [3, 3]); eq(m.by_charter['1'], { mean: 3, n: 2 }); eq(m.by_charter['2'], { mean: 3, n: 1 });
});

test('equating: mean-sigma onto Form A, pooled fallback, threshold', () => {
  eq(L.meanSd([50, 60, 70]), { n: 3, mean: 60, sd: 10 }); eq(L.meanSd([5]).sd, null);
  eq(L.equateLinear(70, { mean: 60, sd: 10 }, { mean: 50, sd: 20 }), 70, '50 + 20 × (70 − 60) / 10');
  eq(L.equateLinear(99, { mean: 50, sd: 5 }, { mean: 50, sd: 20 }), 100, 'clamped to 100');
  const near = L.equatingPlan({ B: [50, 60, 70], C: [54, 64, 74] }, ['B', 'C'], 5);
  eq([near.apply, near.diff], [false, 4], 'within 5 points: raw = scaled');
  eq(L.scaledFor(near, 'B', 61), 61);
  const far = L.equatingPlan({ A: [40, 50, 60], B: [50, 60, 70], C: [60, 70, 80] }, ['B', 'C'], 5);
  eq([far.apply, far.reference, far.diff], [true, 'A', 10]);
  eq([L.scaledFor(far, 'B', 60), L.scaledFor(far, 'C', 70), L.scaledFor(far, 'A', 55)], [50, 50, 55], 'each form onto Form A');
  const pooled = L.equatingPlan({ B: [50, 60, 70], C: [60, 70, 80] }, ['B', 'C'], 5);
  eq(pooled.reference, 'pooled', 'Form A unsat → the pooled live scale');
  const ps = L.meanSd([50, 60, 70, 60, 70, 80]);
  eq(L.scaledFor(pooled, 'B', 60), Math.round(ps.mean + ps.sd * 0));
  eq(L.scaledFor(L.equatingPlan({ B: [50], C: [80, 90] }, ['B', 'C'], 5), 'B', 50), 50, 'a form with one score keeps raw');
});

test('charter index, flags, bands, top development behaviours', () => {
  eq([L.sjtBand(33), L.sjtBand(50), L.sjtBand(67), L.sjtBand(83), L.sjtBand(null)], ['low', 'mid', 'mid', 'high', null]);
  const base = { sjt_points: 4, sjt_max: 6, min_rated: 2, w_sjt: 0.5, w_mgr: 0.5 };
  let c = L.charterSummary(Object.assign({}, base, { self_mean: 3.5, mgr_mean: 2.5, mgr_n: 3 }));
  eq([c.sjt_pct, c.index], [67, Math.round(0.5 * 67 + 0.5 * 50)]); eq(c.flags, ['blind_spot']);
  c = L.charterSummary(Object.assign({}, base, { self_mean: 4 / 3 + 1, mgr_mean: 4 / 3 + 2, mgr_n: 2 }));
  eq(c.flags, ['hidden_strength'], 'exactly 1.0 apart (float safe)');
  c = L.charterSummary(Object.assign({}, base, { sjt_points: 5, self_mean: 2.2, mgr_mean: 2.0, mgr_n: 2 }));
  eq(c.flags, ['knowing_doing'], 'SJT 83 % and manager < 2.5');
  c = L.charterSummary(Object.assign({}, base, { self_mean: 3, mgr_mean: 1, mgr_n: 1 }));
  eq([c.mgr_mean, c.index, c.flags], [null, null, []], 'one statement rated is not enough');
  c = L.charterSummary({ sjt_points: 0, sjt_max: 0, self_mean: 3, mgr_mean: 3, mgr_n: 3, min_rated: 3, w_sjt: 0.5, w_mgr: 0.5 });
  eq([c.sjt_band, c.index], [null, 67], 'QWS (no SJT items): the manager part alone');
  const rate = blOf((i) => i.item_type === 'rating');
  const dev = L.topDevelopment({ 'MOCK-BL-2R01': 2, 'MOCK-BL-2R02': 1, 'MOCK-BL-2R03': 2, 'MOCK-BL-2R04': 3 }, { 'MOCK-BL-2R01': 2, 'MOCK-BL-2R03': 4 }, rate);
  eq(dev.map((i) => i.item_id), ['MOCK-BL-2R02', 'MOCK-BL-2R03'], 'lowest manager, tie → larger self − manager gap');
  eq(L.topDevelopment({}, {}, rate), []);
});

test('course links, rates-high-scores-low flag, IDP gaps', () => {
  const order = ['A2', 'A3', 'A1', 'P1', 'C1', 'P2', 'P3', 'P4', 'P5', 'P6'];
  const links = L.courseLinks({ A2: 3, A1: 1, P1: 4, P4: 3, P3: 4 }, { A1: { n: 4, correct: 1 }, A2: { n: 10, correct: 4 }, C1: { n: 5, correct: 5 } },
    { core_pct: 40, module: 'DP', module_pct: 70 }, order);
  eq(Object.keys(links), order);
  eq(links.A2, { self: 3, score_pct: 40, flag: true }); eq(links.A1, { self: 1, score_pct: 25, flag: false });
  eq(links.P1, { self: 4, score_pct: 40, flag: true }, 'P1 ← P3 core'); eq(links.P4.score_pct, 70, 'P4 ← DP');
  eq(links.P3, { self: 4, score_pct: null, flag: false }, 'module not taken → null'); eq(links.A3.score_pct, null, 'A3 has no score');
  eq(L.courseLinks({}, null, null, order).C1, { self: null, score_pct: null, flag: false });
  const g = L.idpGaps([
    { area: 'p1_A', name_en: 'A', name_vi: 'A', pct: 50, self: 0.5 }, { area: 'p1_B', name_en: 'B', name_vi: 'B', pct: 40, self: 0.75 },
    { area: 'p2_1', name_en: 'C1', name_vi: 'C1', pct: 40, self: 0.25 }, { area: 'p3_core', name_en: 'Core', name_vi: 'Core', pct: null, self: 0 },
    { area: 'p3_mod', name_en: 'Mod', name_vi: 'Mod', pct: 50, self: null }]);
  eq(g.map((x) => x.area), ['p2_1', 'p1_B'], 'tie → lower self first');
  eq(Object.keys(g[0]).sort(), ['area', 'name_en', 'name_vi', 'pct']);
  eq(L.idpGaps([{ area: 'x', pct: 10, self: null }, { area: 'y', pct: 10, self: null }, { area: 'z', pct: 10, self: null }]).map((a) => a.area), ['x', 'y'], 'then the listed order');
});

test('buildBaselineProfile assembles the profile shape', () => {
  const rate = blOf((i) => i.item_type === 'rating');
  const self = Object.fromEntries(rate.map((i) => [i.item_id, 3]));
  self['MOCK-BL-2R03'] = 'NR';
  const mgr = Object.fromEntries(rate.map((i) => [i.item_id, i.charter === '2' ? 1 : 3]));
  const p = L.buildBaselineProfile({
    wave: '2026-11', built_at: 'x', order: ['A2', 'A3', 'A1', 'P1', 'C1', 'P2', 'P3', 'P4', 'P5', 'P6'], w_sjt: 0.5, w_mgr: 0.5,
    names: { p1_A: { en: 'Sec A', vi: 'Phần A' }, charter_2: { en: 'Charter two', vi: 'Hai' } },
    p1: { form: 'B', raw_pct: 60, scaled_pct: 58, by_section: { A: { n: 22, correct: 11 }, B: { n: 10, correct: 8 } }, by_step: { s: { n: 2, correct: 1 } }, by_move: { ASK: { n: 4, correct: 4 } }, by_course: {} },
    p2: { by_charter: { '1': { sjt_points: 6, sjt_max: 6 }, '2': { sjt_points: 2, sjt_max: 6 } }, points: 8, max: 12, items: rate, self, mgr },
    p3: { module: 'SP', total_pct: 50, core_pct: 60, module_pct: 44, by_level: { BA: { n: 5, correct: 5 }, WK: { n: 5, correct: 2 } }, by_gate: { G1: { n: 2, correct: 1 } } },
    self_courses: { P2: 4 }
  });
  eq(Object.keys(p).sort(), ['built_at', 'courses', 'gaps', 'p1', 'p2', 'p3', 'wave']);
  eq(p.p1, { form: 'B', raw_pct: 60, scaled_pct: 58, section_A_pct: 50, section_B_pct: 80, by_step: { s: 50 }, by_move: { ASK: 100 } });
  eq(Object.keys(p.p2).sort(), ['by_charter', 'mgr_mean', 'self_mean', 'sjt_pct', 'top_dev']);
  eq(Object.keys(p.p2.by_charter), ['1', '2', '3', '4', '5', 'QWS']);
  eq(p.p2.by_charter['2'], { name_en: 'Charter two', name_vi: 'Hai', sjt_band: 'low', self_mean: 3, mgr_mean: 1, index: Math.round(0.5 * 33 + 0), flags: ['blind_spot'] });
  eq(p.p2.by_charter['1'].flags, [], 'SJT 100 %, self 3 (NR left out), manager 3');
  eq(p.p2.top_dev.map((x) => x.item_id), ['MOCK-BL-2R05', 'MOCK-BL-2R06']);
  eq(p.p2.top_dev[0].text_en, 'I do mock behaviour 5.');
  eq(p.p3.level, 'BA'); eq(p.p3.by_level, { BA: 100, WK: 40 });
  eq(p.courses.P2, { self: 4, score_pct: 44, flag: true });
  eq(p.gaps.length, 2); eq(p.gaps[0].area, 'p2_2');
  const none = L.buildBaselineProfile({ wave: 'w', built_at: 'x', order: ['A2'], p1: null, p2: null, p3: null, self_courses: {} });
  eq([none.p1, none.p2, none.p3, none.gaps], [null, null, null, []]);
});

test('item analysis: p-value, point-biserial, distractor %', () => {
  const rows = [
    { score: 1, max: 1, total: 9, pick: 'a' }, { score: 1, max: 1, total: 8, pick: 'a' },
    { score: 0, max: 1, total: 3, pick: 'b' }, { score: 0, max: 1, total: 2, pick: '' }];
  const a = L.itemAnalysis(rows);
  eq([a.n, a.p_value], [4, 0.5]); ok(a.point_biserial > 0.9, 'discriminates'); eq(a.dist, { a: 50, b: 25, c: 0, d: 0, blank: 25 });
  eq(L.itemAnalysis([{ score: 1, max: 1, total: 1, pick: 'a' }]).point_biserial, null);
  eq(L.pearson([1, 2, 3], [2, 4, 6]), 1);
});

test('process library: only https links on allowed sites; grouping, order, owner, priority, courses', () => {
  const H = L.DOC_HOSTS_DEFAULT;
  for (const good of ['https://acme.sharepoint.com/:w:/s/x?e=1', 'https://sharepoint.com/a', 'https://1drv.ms/b/s!abc', 'HTTPS://Acme.SharePoint.com/x', 'https://acme-my.sharepoint.com:443/p#frag']) {
    eq(L.docUrlProblem(good, H), '', good);
  }
  for (const bad of ['', 'http://acme.sharepoint.com/x', 'javascript:alert(1)', 'data:text/html,x', '//acme.sharepoint.com/x', 'https://sharepoint.com.evil.example/x',
    'https://evilsharepoint.com/x', 'https://acme.sharepoint.com@evil.example/x', 'https://evil.example/?u=https://acme.sharepoint.com/', 'https://acme.sharepoint.com/a b',
    'https://acme.sharepoint.com/"onmouseover="x', 'https://acme.sharepoint.com/<script>', 'file:///c:/x', 'https://', 'https:///x', 'https://acme.sharepoint.com\\@evil.example', 'https://x/' + 'a'.repeat(2100)]) {
    ok(L.docUrlProblem(bad, H) !== '', 'rejected: ' + bad.slice(0, 60));
  }
  eq(L.parseDocHosts(' SharePoint.com ; *.example.org,bad host,, '), ['sharepoint.com', 'example.org', 'bad', 'host'].filter((h) => /\./.test(h)));
  eq(L.parseDocHosts(''), H);
  const rows = [
    { _row: 2, order: '20', group_en: 'B group', process_en: 'Second', url: 'https://a.sharepoint.com/2', owner: 'Owner B' },
    { _row: 3, order: '10', group_en: 'A group', group_vi: 'Nhóm A', process_en: 'First', process_vi: 'Một', doc_title_en: 'SOP', url: 'https://a.sharepoint.com/1', reviewed: '2026-09-30', courses: 'p1, zz', priority: 'x' },
    { _row: 4, order: '', group_en: 'a GROUP', process_en: 'first', doc_title_en: 'Flow', url: 'https://a.sharepoint.com/1b', owner: 'Owner A', priority: 'FY label' },
    { _row: 5, group_en: 'A group', process_en: 'No link yet', owner: 'x' },
    { _row: 6, group_en: 'A group', process_en: 'Off', url: 'https://a.sharepoint.com/off', active: 'FALSE' },
    { _row: 7, group_en: '', process_en: 'No group', url: 'https://a.sharepoint.com/g' },
    { _row: 8, group_en: 'A group', process_en: 'Bad', url: 'http://a.sharepoint.com/x' },
    { _row: 9, group_en: 'A group', process_en: 'First', url: 'https://a.sharepoint.com/1' }, // the same link twice
    { _row: 10 },
  ];
  const lib = L.buildLibrary(rows, { hosts: H, courses: ['P1', 'P2'] });
  eq(lib.groups.map((g) => g.name_en), ['A group', 'B group'], 'groups by their smallest order');
  eq(lib.groups[0].name_vi, 'Nhóm A'); eq(lib.groups[1].name_vi, 'B group');
  eq(lib.groups[0].processes.length, 1);
  const p = lib.groups[0].processes[0];
  eq([p.name_en, p.name_vi, p.owner, p.priority, p.priority_label, p.courses], ['First', 'Một', 'Owner A', true, '', ['P1']]);
  eq(p.docs, [{ title_en: 'SOP', title_vi: 'SOP', url: 'https://a.sharepoint.com/1', reviewed: '2026-09-30' }, { title_en: 'Flow', title_vi: 'Flow', url: 'https://a.sharepoint.com/1b', reviewed: '' }]);
  eq([lib.n_processes, lib.n_docs], [2, 3]);
  eq(lib.problems.length, 2);
  ok(/row 7: group_en and process_en/.test(lib.problems[0]) && /row 8 \(Bad\): the link must start with https/.test(lib.problems[1]), lib.problems.join(' | '));
  eq(L.buildLibrary([], {}).groups, []); eq(L.buildLibrary(null).n_processes, 0);
});

test('privacy notice: accepted, accepted an earlier version, never accepted', () => {
  const at = '2026-11-01T09:00:00+07:00', v = L.PRIVACY_NOTICE_VERSION;
  eq(v, 2);
  eq([{ consent_at: '' }, { consent_at: '', consent_version: '9' }, { consent_at: at, consent_version: '' }, { consent_at: at, consent_version: '1' }, { consent_at: at, consent_version: 'x' }, { consent_at: at, consent_version: String(v) }, { consent_at: at, consent_version: v + 1 }, { consent_at: at }].map(L.consentState),
    ['none', 'none', 'old', 'old', 'old', 'ok', 'ok', 'ok']);
});

test('weekly exercises: rows checked, links by allowed site, the key only from its day', () => {
  eq(L.parseDocHosts('', L.FORM_HOSTS_DEFAULT), ['forms.office.com', 'forms.microsoft.com']);
  eq(L.parseDocHosts('forms.example.org', L.FORM_HOSTS_DEFAULT), ['forms.example.org']);
  eq(['', ' ', '2027-01-11', new Date('2027-01-11T00:00:00+07:00'), '2027-02-30', '11/01/2027', 'soon'].map(L.strictDate), ['', '', '2027-01-11', '2027-01-11', null, null, null]);
  const S = 'https://a.sharepoint.com/', F = 'https://forms.office.com/r/';
  const row = (o) => Object.assign({ _row: 2, week: '1', courses: 'A2 A3', title_en: 'One', opens: '2027-01-11', due: '2027-01-17', pack_url: S + 'p', submit_url: F + 'x', key_url: S + 'k', key_from: '2027-01-18' }, o);
  const one = (o) => L.buildWeeks([row(o)], { courses: ['A2', 'A3'] });
  const clean = one({});
  eq([clean.problems, clean.warnings, clean.weeks.length], [[], [], 1]);
  eq(clean.weeks[0].title_vi, 'One', 'blank VI falls back to EN');
  // a form link must be on form_hosts, a pack or key link on doc_hosts: not the other way round
  eq(one({ submit_url: S + 'p' }).weeks[0].submit_url, '');
  eq(one({ pack_url: 'https://forms.microsoft.com/x' }).weeks[0].pack_url, '');
  for (const bad of ['http://forms.office.com/r/x', 'https://forms.office.com@evil.example/x', 'https://evilforms.office.com.evil.example/', 'https://office.com/r/x', 'javascript:alert(1)', F + 'a b']) {
    const r = one({ submit_url: bad });
    eq([r.weeks[0].submit_url, r.problems.length], ['', 1], bad);
  }
  // rows that are not shown, each listed
  const many = L.buildWeeks([row({ _row: 5, week: '3' }), row({ _row: 2, week: '2' }), row({ _row: 3, week: '2', title_en: 'Twice' }), row({ _row: 4, week: '0' }), row({ _row: 6, week: '4', opens: 'soon' }), row({ _row: 7, week: '5', courses: 'ZZ' }), row({ _row: 8, week: '6', active: 'no' }), { _row: 9 }, { _row: 10, active: 'TRUE' }], { courses: ['A2', 'A3'] });
  eq(many.weeks.map((w) => w.week), [2, 3]); eq(many.weeks[0].title_en, 'One');
  eq(many.problems.length, 5, many.problems.join(' | ')); // twice, 0, opens, unknown course + courses needed
  eq(one({ due: 'x' }).weeks[0].due, '');
  ok(/due is before opens/.test(one({ due: '2027-01-01' }).problems[0]));
  // labs of the week: blank = all three, any order and case, unknown words listed
  const labs = (v) => { const r = one({ labs: v }); return [r.weeks[0].labs.join(' '), r.problems.length]; };
  eq(['', undefined, 'think build ai', 'AI', 'ai; Think', 'ai ai', 'ai lab', 'none'].map(labs), [['think build ai', 0], ['think build ai', 0], ['think build ai', 0], ['ai', 0], ['think ai', 0], ['ai', 0], ['ai', 1], ['think build ai', 1]]);
  // boss simulator score: asked unless the cell says no
  eq(['', undefined, 'TRUE', 'yes', 'FALSE', 'no', '0', false, 'maybe'].map((v) => { const r = one({ boss: v }); return [r.weeks[0].boss, r.problems.length]; }),
    [[true, 0], [true, 0], [true, 0], [true, 0], [false, 0], [false, 0], [false, 0], [false, 0], [true, 1]]);
  eq(L.weeksFor(one({ boss: 'FALSE' }).weeks, '2027-01-11', { 1: { submitted_at: 'x', boss_score: 2, ticks: 1 } })[0].done.boss_score, null);
  // what the browser gets, day by day
  const at = (day, o) => L.weeksFor(one(o || {}).weeks, day)[0];
  const links = (w) => [w.open, !!w.pack_url, !!w.submit_url, !!w.key_url];
  eq(links(at('2027-01-10')), [false, false, false, false]);
  eq(links(at('2027-01-11')), [true, true, true, false]);
  eq(links(at('2027-01-17')), [true, true, true, false]);
  eq(links(at('2027-01-18')), [true, true, true, true]);
  eq(links(at('2030-01-01', { key_from: '' })), [true, true, true, false], 'no release date: never');
  eq(links(at('2030-01-01', { key_from: '18/01/2027' })), [true, true, true, false], 'unreadable release date: never');
  eq(links(at('2027-01-05', { key_from: '2027-01-01' })), [false, false, false, false], 'not before the week opens');
  eq(links(at('2020-01-01', { opens: '' })), [true, true, true, false], 'no opens date: open at once');
  ok(!('key_from' in at('2027-01-18')));
  eq(L.weeksFor(clean.weeks, '2027-01-11', { 1: { submitted_at: 'x', boss_score: 0, ticks: 1 } })[0].done, { submitted_at: 'x', boss_score: 0, ticks: 1 });
  eq(L.weeksFor(one({ labs: 'ai' }).weeks, '2027-01-11', { 1: { submitted_at: 'x', boss_score: 0, ticks: 3 } })[0].done, { submitted_at: 'x', boss_score: 0, ticks: 1 }, 'never more than the labs of the week');
  eq([[1, 1], ['1', 1], [2, 1], ['2', 1], [0, 1], [null, 1]].map(([v, m]) => L.scoreUpTo(v, m)), [1, 1, null, null, 0, null]);
  eq([0, 3, '2', ' 1 ', 4, -1, 1.5, '', null, undefined, true, NaN, '03'].map(L.score03), [0, 3, 2, 1, null, null, null, null, null, null, null, null, null]);
  eq(L.buildWeeks(null).weeks, []); eq(L.weeksFor(null, '2027-01-01'), []);
});

test('validateBaselineBank: the invented bank is clean; broken rows are caught', () => {
  const raw = BL.buildBaselineItems(), ex = BL.buildExhibits();
  eq(L.validateBaselineBank(raw, ex, { live: ['B', 'C'], backup: 'A' }), { errors: [], warnings: [], counts: L.validateBaselineBank(raw, ex, {}).counts });
  const bad = raw.map((r) => Object.assign({}, r));
  const at = (id) => bad.find((r) => r.item_id === id);
  at('MOCK-BL-2S01').answer_least = at('MOCK-BL-2S01').answer_most;
  at('MOCK-BL-2S02').answer_most = '';
  at('MOCK-BL-1B-A01').answer = 'e';
  at('MOCK-BL-2R01').mgr_en = '';
  at('MOCK-BL-1C-A02').exhibit_ids = 'MOCK-EX-NOPE';
  at('MOCK-BL-1B-B10').active = 'FALSE';
  bad.push(Object.assign({}, at('MOCK-BL-3DP01')));
  const v = L.validateBaselineBank(bad, ex, { live: ['B', 'C'], backup: 'A' });
  for (const re of [/2S01.*must differ/, /2S02.*answer_most and answer_least/, /1B-A01.*answer must be/, /2R01.*self_en and mgr_en/, /1C-A02.*MOCK-EX-NOPE/, /form B: 31 active items.*live/, /3DP01.*duplicate/]) {
    ok(v.errors.some((e) => re.test(e)), 'caught ' + re);
  }
  const w = L.validateBaselineBank(raw.filter((r) => r.item_id !== 'MOCK-BL-1A-B01'), ex, { live: ['B', 'C'], backup: 'A' });
  eq(w.errors, []); ok(w.warnings.some((x) => /form A: 31 .*backup/.test(x)), 'the backup form is a warning');
});

// ------------------------------------------------------------ F35 chart blocks (backend/Chart.gs = docs/js/chart-parse.js)
const CH = require(path.join(__dirname, '..', 'Chart.gs'));
const block = (options, table) => ['```chart'].concat(options, table, '```').join('\n');
const T2 = ['| Reason | Cases |', '|---|---|', '| Stock-out | 420 |', '| Late truck | 260 |'];

test('chart parser: options, defaults, text around the block, several blocks', () => {
  const md = 'Before\n\n' + block(['type: pareto', 'unit: cases', 'highlight: stock-out'], T2) + '\n\nBetween\n' + block(['Type: Line', 'labels: off', 'y_min: 0', 'table: show'], T2) + '\n- after';
  const parts = CH.splitChartFences(md);
  eq(parts.map((p) => p.kind), ['md', 'chart', 'md', 'chart', 'md']);
  const [p, l] = CH.chartBlocks(md);
  eq([p.ok, p.errors, p.type, p.unit, p.sort, p.table, p.highlight], [true, [], 'pareto', 'cases', 'desc', 'toggle', [0]]);
  eq([p.head, p.cats, p.series[0].name, p.series[0].cells.map((c) => c.v)], [['Reason', 'Cases'], ['Stock-out', 'Late truck'], 'Cases', [420, 260]]);
  eq([l.ok, l.type, l.labels, l.yMin, l.table, l.line], [true, 'line', 'off', 0, 'show', [0]]);
  eq(CH.chartBlocks('| a | b |\n|---|---|\n| x | 1,200 |'), [], 'an ordinary table is not a chart');
  eq(CH.CHART_TYPES.length, 8);
  // the example of the format, one per type, all without errors
  eq(BL.buildExhibits().filter((e) => /CHART/.test(e.exhibit_id)).map((e) => CH.chartBlocks(e.md_en)[0]).map((s) => [s.type, s.ok]).sort(), CH.CHART_TYPES.map((t) => [t, true]).sort());
});

test('chart parser: every mistake has a message that names it', () => {
  const errs = (options, table) => CH.chartBlocks(block(options, table || T2))[0].errors.join(' | ');
  const t = (...rows) => ['| Name | One | Two |', '|---|---|---|'].concat(rows);
  const cases = [
    [errs(['type: pie']), /unknown type "pie"/], [errs(['unit: x']), /type is missing/], [errs(['type: bar', 'colour: red']), /unknown option "colour"/],
    [errs(['type: bar', 'type: line']), /type is written twice/], [errs(['type: bar', 'just words']), /line not understood: "just words"/],
    [errs(['type: bar'], t('| a | 1 |')), /row 1 has 2 cells, the header has 3/], [errs(['type: bar'], t('| a | 1,200 | 2 |')), /row 1, column "One": "1,200" is not a plain number/],
    [errs(['type: bar'], t('| a | | 2 |')), /the cell is empty/], [errs(['type: bar'], t('| a | 1 | 2 |', '| b | 1 |', '| c | x | 2 |')), /row 2 has 2 cells.*row 3, column "One": "x"/],
    [errs(['type: bar'], t('| a | 5 | 95% |')), /with % and without % share the left axis/], [errs(['type: bar'], ['| N | V |', '|---|---|', '| a | 5 |', '| b | 5% |']), /mixes numbers with % and without %/],
    [errs(['type: scatter']), /scatter needs 3 columns: label, x and y \(now 2\)/], [errs(['type: waterfall'], t('| a | 1 | 2 |')), /waterfall needs 2 columns/], [errs(['type: pareto'], t('| a | 1 | 2 |')), /pareto needs 2 columns/],
    [errs(['type: waterfall'], ['| N | V |', '|---|---|', '| a | total |', '| b | 5 |']), /first row of a waterfall must be a number/], [errs(['type: pareto'], ['| N | V |', '|---|---|', '| a | -1 |']), /pareto cannot have negative/],
    [errs(['type: bar'], ['| N | V |', '|---|---|', '| a | total |']), /"total" is not a plain number/], [errs(['type: bar', 'highlight: Nope']), /highlight: "Nope" is not a category/],
    [errs(['type: combo', 'line: Nope'], t('| a | 1 | 2 |')), /line: "Nope" is not a series/], [errs(['type: bar', 'axis2: Cases']), /axis2 does not work with type bar/],
    [errs(['type: line', 'axis2: Cases']), /at least one series must stay on the left axis/], [errs(['type: bar', 'target: 9,5']), /target must be a plain number/],
    [errs(['type: bar', 'y_min: 300']), /y_min 300 is above the smallest value on the axis \(260\)/], [errs(['type: bar', 'labels: maybe']), /labels must be on or off/],
    [errs(['type: bar'], ['| N | a | b | c | d | e |', '|---|---|---|---|---|---|', '| x | 1 | 2 | 3 | 4 | 5 |']), /at most 4 series/], [errs(['type: bar'], ['| N | V |', '|---|---|']), /at least one data row/],
    [CH.chartBlocks('```chart\ntype: bar\n' + T2.join('\n'))[0].errors.join(), /closing ``` line is missing/], [CH.chartBlocks('```\ntype: bar\n' + T2.join('\n') + '\n```')[0].errors.join(), /unknown block/],
  ];
  cases.forEach(([got, re], i) => ok(re.test(got), `case ${i}: ${re} in "${got}"`));
  eq(CH.chartBlocks('```chart\ntype: bar\n' + T2.join('\n') + '\nText below')[0].tableLines.length, 4, 'an unclosed block keeps its table');
  eq(CH.splitChartFences('```chart\ntype: bar\n' + T2.join('\n') + '\nText below')[1].text, 'Text below', 'and the text below it stays text');
});

test('chart numbers: plain in the Sheet, formatted per language', () => {
  eq(['1200', '3.1', '-40', '95%', '-2.50%'].map((s) => CH.parseChartNumber(s)), [{ v: 1200, pct: false, dec: 0 }, { v: 3.1, pct: false, dec: 1 }, { v: -40, pct: false, dec: 0 }, { v: 95, pct: true, dec: 0 }, { v: -2.5, pct: true, dec: 2 }]);
  ['1,200', '1.200,5', '3,1', '+5', '.5', '5.', '1 200', '1e3', '5 %', '−4', '', 'x', null].forEach((s) => eq(CH.parseChartNumber(s), null, 'not plain: ' + s));
  const f = CH.formatChartNumber;
  eq([f(1200, 'en'), f(1200, 'vi'), f(3.1, 'en'), f(3.1, 'vi')], ['1,200', '1.200', '3.1', '3,1']);
  eq([f(-1234567.25, 'en', { dec: 2 }), f(-1234567.25, 'vi', { dec: 2 })], ['-1,234,567.25', '-1.234.567,25']);
  eq([f(95, 'vi', { pct: true }), f(3, 'vi', { dec: 1 }), f(250, 'en', { plus: true }), f(0, 'en', { plus: true }), f(-0.001, 'en', { dec: 1 }), f(0.1 + 0.2, 'en')], ['95%', '3,0', '+250', '0', '0.0', '0.3']);
});

test('chart sums: pareto order and cumulative %, waterfall subtotals', () => {
  const p = CH.chartBlocks(block(['type: pareto'], ['| R | V |', '|---|---|', '| a | 10 |', '| b | 60 |', '| c | 10 |', '| d | 20 |']))[0];
  eq(CH.chartOrder(p), [1, 3, 0, 2], 'largest first, ties in Sheet order'); eq(CH.paretoCumulative(p), [60, 80, 90, 100]);
  const w = CH.chartBlocks(block(['type: waterfall'], ['| S | V |', '|---|---|', '| a | 50.1 |', '| b | -20 |', '| c | Total |', '| d | 5.2 |', '| e | total |']))[0];
  eq(CH.waterfallSteps(w).map((x) => [x.from, x.to, x.total]), [[0, 50.1, false], [50.1, 30.1, false], [0, 30.1, true], [30.1, 35.3, false], [0, 35.3, true]]);
});

test('validateBaselineBank: chart errors by exhibit_id; EN and VI must show the same chart', () => {
  const raw = BL.buildBaselineItems(), ex = BL.buildExhibits();
  const v = (id, patch) => { const list = ex.map((e) => (e.exhibit_id === id ? Object.assign({}, e, patch(e)) : e)); return L.validateBaselineBank(raw, list, { live: ['B', 'C'], backup: 'A' }); };
  const id = 'MOCK-EX-B-C1-T1';
  eq(v(id, (e) => ({ md_vi: e.md_vi.replace('| 100 |', '| 101 |') })).errors, [`Exhibits ${id}: chart, row 1, column 2: EN 100, VI 101`]);
  eq(v(id, (e) => ({ md_vi: e.md_vi.replace('type: bar', 'type: hbar') })).errors, [`Exhibits ${id}: chart: type differs between EN (bar) and VI (hbar)`]);
  eq(v(id, () => ({ md_vi: 'Không có biểu đồ' })).errors, [`Exhibits ${id}: md_en has 1 chart(s), md_vi has 0`]);
  eq(v(id, (e) => ({ md_en: e.md_en.replace('type: bar', 'type: pie') })).errors.length, 2);
  ok(/^Exhibits MOCK-EX-B-C1-T1: md_en chart: unknown type "pie"/.test(v(id, (e) => ({ md_en: e.md_en.replace('type: bar', 'type: pie') })).errors[0]));
  eq(v(id, (e) => ({ md_vi: e.md_vi.replace('target: 110', 'target: 115') })).errors.length, 1, 'the target is a number too');
  eq(v(id, (e) => ({ md_vi: e.md_vi.replace('| M2 | 120 |\n', '') })).errors, [`Exhibits ${id}: chart: EN has 2 rows × 1 series, VI has 1 × 1`]);
  const w = v('MOCK-EX-B-C2-T1', (e) => ({ md_vi: e.md_vi.replace('highlight: Mẫu một', 'highlight: Mẫu hai') }));
  eq(w.errors, []); ok(/highlight points to different rows/.test(w.warnings[0]), 'names may differ; pointing elsewhere is a warning');
  const thousands = v(id, (e) => ({ md_en: e.md_en.replace('| 100 |', '| 1.200 |'), md_vi: e.md_vi.replace('| 100 |', '| 1.200 |') }));
  eq(thousands.errors, []); ok(/1\.200 is read as 1\.2/.test(thousands.warnings[0]), 'a thousands dot is pointed out');
  eq(v(id, () => ({ md_vi: '' })).errors, [], 'no VI text: not compared'); 
});

// ------------------------------------------------------------ run
let failed = 0;
for (const t of tests) {
  try { t.fn(); } catch (e) { failed++; console.error('✖ ' + t.name + '\n  ' + (e && e.stack || e)); }
}
const tz = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;
if (failed) { console.error(`✖ logic tests: ${failed} failed (${count} assertions ran, TZ=${tz})`); process.exit(1); }
console.log(`✔ logic tests: ${tests.length} tests, ${count} assertions passed (TZ=${tz})`);

if (!process.env.LOGIC_TZ_CHILD) {
  for (const zone of ['UTC', 'America/New_York', 'Asia/Ho_Chi_Minh']) {
    const r = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { TZ: zone, LOGIC_TZ_CHILD: '1' }), encoding: 'utf8' });
    process.stdout.write('  ' + (r.stdout || '').trim() + '\n');
    if (r.status !== 0) { console.error(r.stderr); console.error(`✖ logic tests failed under TZ=${zone}`); process.exit(1); }
  }
}
