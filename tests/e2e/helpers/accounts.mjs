// Who signs in for what. Demo accounts live in docs/js/mock-api.js (fresh localStorage per test, so
// they can be reused freely). Real accounts come from backend/tests/fixtures.js devRoster(); the dev
// server keeps one in-memory state for the whole run, so every real test gets its own account (and
// its own course) and never relies on what another test left behind.
export const PINS = { mock: '270127', real: '246810' };

export const ACCOUNTS = {
  //            demo (mock)  dev server (real)
  shell:      { mock: 'DEMO-L', real: 'T005' }, // My learning, EN/VI, 360 px, themes
  security:   { mock: 'DEMO-L', real: 'T005' }, // payload scans, ?next, hosts (course C1)
  onboarding: { mock: 'DEMO-N', real: 'T030' }, // must change PIN, then privacy consent
  consent:    { mock: 'DEMO-N', real: 'T004' }, // consent_required before the privacy notice (runs before lockout)
  notice:     { mock: 'DEMO-L', real: 'T040' }, // accepted the first privacy notice only (the demo account is set back in the test)
  lockout:    { mock: 'DEMO-L', real: 'T004' }, // five wrong PINs
  checkpoint: { mock: 'DEMO-L', real: 'T002' }, // not yet → retake wait → other form → pass → recall (course P4)
  resume:     { mock: 'DEMO-L', real: 'T003' }, // reload (P5), VI mid-quiz (A1), predict (P1), no reveal after close (P6)
  baseline:   { mock: 'DEMO-M', real: 'T006' }, // sits Parts 1, 2 and 3 (DEMO-L has done them in the demo)
  timeup:     { mock: 'DEMO-M', real: 'T005' }, // Part 1 and Part 2 run out of time with gaps
  blPhone:    { mock: 'DEMO-M', real: 'T010' }, // Part 1 on a phone (exhibits fold), left in progress
  blClosed:   { mock: 'DEMO-M', real: 'T001' }, // closed part (no attempt is started)
  noModule:   { mock: null, real: 'T050' },     // admin with no role area: Part 3 has no module
  admin:      { mock: 'DEMO-A', real: 'T050' }, // exhibit preview (F35)
  profile:    { mock: 'DEMO-L', real: 'T007' }, // all three parts done and rated by their manager
  manager:    { mock: 'DEMO-M', real: 'T010' }, // team page + manager gate table, most a11y scans
  panel:      { mock: 'DEMO-M', real: 'T020' }, // judge
  capstone:   { mock: 'DEMO-L', real: 'T001' }, // member of TEAM-DEMO / TEAM1
};

/**
 * Courses each flow uses. Real: no two tests share an (account, course) pair on the one dev server.
 * Mock: every test starts from a fresh demo seed, set in cycle 3: A1, A2 and A3 are behind (past their
 * late window; DEMO-L has two failed A3 attempts that need a coaching chat), C1 and P1 are open now.
 */
export const COURSES = {
  checkpoint:  { mock: 'P1', real: 'P4' },
  resume:      { mock: 'P1', real: 'P5' },
  viToggle:    { mock: 'P1', real: 'A1' },
  predict:     { mock: 'P1', real: 'P1' },
  lateReveal:  { mock: 'A3', real: 'P6' },
  security:    { mock: 'P1', real: 'C1' },
  unlock:      { mock: 'A3', real: 'P3' }, // with the capstone account (DEMO-L / T001)
  unlockUi:    { mock: 'A3', real: 'P2' }, // with the checkpoint account (DEMO-L / T002)
  a11yPredict: { mock: 'A2', real: 'A2' },
};

/**
 * Calendar order: the demo follows courses.json (A1 opens the year); the dev server keeps the frozen
 * fixture calendar of backend/tests/fixtures.js (FIXTURE_CALENDAR), so its order is the older one.
 */
export const ORDER = {
  mock: ['A1', 'A2', 'A3', 'C1', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6'],
  real: ['A2', 'A3', 'A1', 'P1', 'C1', 'P2', 'P3', 'P4', 'P5', 'P6'],
};
