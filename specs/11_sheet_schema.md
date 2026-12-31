# 11 · Google Sheet schema ("1pct-planner-data")

Create every tab with `setupSheet()` in `backend/Setup.gs` (idempotent: creates missing tabs and header rows, never deletes data). Row 1 = headers exactly as below. Booleans are `TRUE`/`FALSE`. Timestamps are ISO strings in Asia/Ho_Chi_Minh.

## Config
| key | value |
|---|---|
| wave | `2026-11` (baseline wave id; re-test uses `2027-12`) |
| pass_mark | `0.8` |
| retake_hours | `24` |
| max_free_attempts | `2` (third attempt needs an unlock) |
| team_view_min_n | `3` |
| session_hours | `6` |
| recall_days | `2,7,30` |
| p1_open / p2_open / p3_open | `FALSE` (Baseline v2: each part open for everyone while TRUE; menu **Baseline: open or close parts…**) |
| rating_open | `FALSE` (managers and admins rate their reports) |
| results_open | `FALSE` (learners see their profile; baseline team averages publish; hourly job builds Profiles) |
| p1_live / p1_backup | `B,C` / `A` (Part 1 forms; the backup only through an Overrides row) |
| p1_minutes / p2_minutes / p3_minutes / grace_minutes | `65` / `35` / `48` / `5` |
| p2_w_sjt / p2_w_mgr | `0.5` / `0.5` (charter index weights) |
| equate_threshold_pts | `5` (equate Part 1 when live-form means differ by more than this) |

The v1 keys `baseline_open_from`, `baseline_open_to`, `baseline_minutes` and `baseline_grace_minutes` are no longer read (left in place on an existing Sheet; not created on a new one). Full list with notes: `configDefaults_()` in `backend/Data.gs` and `backend/DEPLOY.md` step 7.

## Roster (private; HR maintains)
`employee_code, display_name, role_area (demand|supply|materials|cs), is_manager, manager_code, roles (learner;manager;panel;admin), pin_hash, pin_salt, must_change_pin, failed_logins, locked_until, active, lang`, then `preferred_name, lock_count, session_ver, consent_at, certificate, lock_history` (specs/19), `consent_version` (the version of the privacy notice the person accepted on `consent_at`; blank = version 1; F34) and `p3_module` (optional `DP|SP|RPM|CS`, overrides the Part 3 module from role_area). `manager_code` also decides who rates whom in Baseline Part 2 (Quân is the manager_code of the three managers and of his direct reports).

## Courses (import from `content-private/Courses.csv`)
`code, name_en, name_vi, self_en, self_vi, obj1_en, obj1_vi … obj6_en, obj6_vi` plus columns added by hand: `cycle, blink_url, online_from, checkpoint_close, forum_date, field_until, open (TRUE/FALSE), order, online_to`, and for the Firebase backend `hidden` (TRUE takes the course away from learners, F39). The Sheet owns the calendar: `order` and `cycle` set the order on My learning; `online_to` ends the "On Blink" window shown on the course page. Defaults come from `docs/data/courses.json` (Seed.gs) and only fill blank cells.

## Processes (Process library, F32: one row per official document)
| column | meaning |
|---|---|
| order | number; groups and processes are listed by their smallest order (blank: the row's position) |
| group_en, group_vi | the group (value chain) the process belongs to; `group_vi` blank → English |
| process_en, process_vi | the process; rows with the same `group_en` and `process_en` are one process with several documents |
| doc_title_en, doc_title_vi | name of this document (e.g. Procedure, Flow chart, Template); blank → "Official document" |
| url | the OneDrive / SharePoint link (`https`, on a site listed in Config `doc_hosts`). **Blank: the row waits; a process with no link is not shown on the Hub** |
| owner | who owns the process (a role or a name, as typed); taken from the first row of the process that has one |
| reviewed | date of the last review of this document (`YYYY-MM-DD`); over a year old → the Hub says so |
| courses | course codes this process belongs to (e.g. `P1` or `P4 A2`): the course page lists its documents |
| priority | blank = no; `TRUE` = a "Priority" badge; any other short text = that text as the badge (e.g. `FY27 priority`) |
| active | `FALSE` hides the row |

Private: process names, owners and links are never in the repository; `setupSheet` creates the tab empty.

## Weeks (weekly exercise packs, F33: one row per week)
| column | meaning |
|---|---|
| week | whole number (1–99). Every course counts its own weeks (F36, Firebase backend): one active row per course and week; a second one is ignored and listed. The Apps Script backend shows only the first row of each number |
| courses | course codes, e.g. `A2 A3`: the card shows on each of these course pages. The week's episodes come from `week` in `docs/data/courses.json` |
| labs | which labs the pack holds: any of `think`, `build`, `ai` (e.g. `think build ai`, or only `ai`). Blank → all three. `none` → nothing to hand in: the card shows episodes and readings only, no pack, form or record (Firebase backend). The card names these labs, and "Labs done" goes from 0 to their number. An unknown word is ignored and listed by Validate |
| boss | does the pack hold a boss simulator? Blank or `TRUE` → the card asks for its score (0–3); `FALSE` → it asks only for the labs done (weeks 9 and 10) |
| title_en, title_vi | name of the week; `title_vi` blank → English |
| opens | `YYYY-MM-DD`. Before this day the Hub shows the week with its dates but **no link is sent** to the browser. Blank → open at once |
| due | `YYYY-MM-DD`, shown on the card. A later submit is still accepted |
| pack_url | the pack (zip) on SharePoint: `https`, on a site in Config `doc_hosts` |
| submit_url | the Microsoft Forms form: `https`, on a site in Config `form_hosts` |
| key_url | the answer key: `https`, on a site in Config `doc_hosts` |
| key_from | `YYYY-MM-DD`: the first day `key_url` is sent to the browser (server clock, Vietnam). **Blank or unreadable: never sent** |
| note_en, note_vi | short note on the card; `note_vi` blank → English |
| active | `FALSE` hides the row |

Private: titles, notes and links are never in the repository; `setupSheet` creates the tab empty. Validate lists every row, date or link that is not shown.

## Submissions (weekly exercises, F33: one row per person and week)
`employee_code, week, submitted_at, boss_score (0–3; empty when the week has no boss simulator), ticks (labs done: 0 to the number of labs of that week)`. Written by `exercise_done`: self-reported by the learner after sending the Microsoft Forms form. A new submit updates the row, so `submitted_at` is the last one. No file, file name or link is stored. `Dash_Exercises` (menu: Weekly exercises report) shows learners × weeks.

## Sessions (offline sessions; the Hub's calendar of forums, Pitch Day and the War Room)
`date (YYYY-MM-DD), kind (kickoff|forum|pitch|warroom|other), courses (codes, e.g. "C1 P1"), title_en, title_vi, start (13:30), end (17:30), place, note_en, note_vi, active (TRUE/FALSE)`. Sent in `me.sessions` (active rows, oldest first). A course's forum card uses the session on its `forum_date`; its Teach stage is the first session after its field work (`field_until`). Pitch Day is the `pitch` row. Seeded once with the nine 2027 sessions when the tab is empty.

## Items (import from `content-private/Items.csv`; never exported to the repo)
`item_id, assessment (predict|checkpoint), course, form (PR|A|B), objective, case_id, stem_en, stem_vi, a_en, a_vi, b_en, b_vi, c_en, c_vi, d_en, d_vi, answer (a|b|c|d), why_en, why_vi, active`. Old `baseline` rows (v1) are ignored; the baseline lives in **BaselineItems**.

## Cases
`case_id, title_en, title_vi, context_en, context_vi` (CASE1 = "Shampoo X before Tết", from `content-private/item_bank.json` → `meta.case`)

## Attempts (one row per attempt)
`attempt_id, employee_code, assessment (predict|checkpoint|recall|baseline_p1|baseline_p2|baseline_p3), course, form, attempt_no, status (open|submitted|expired|void), started_at, last_saved_at, submitted_at, served_items (JSON array of item ids in served order), answers (JSON {item_id: option_id | {most, least} | 1..4 | "NR"}), n_items, n_correct, score_pct, by_objective (JSON), by_course (JSON; Part 1: {A1|A2|C1: {n, correct}}), passed (TRUE/FALSE/blank), wave, seed, self_ratings (JSON; Part 3 opener), graded_answers (JSON, frozen at submit)`, then for Baseline v2: `part (1|2|3), module (Part 3), section_locks (JSON {SJT: {at, answers}}: the frozen SJT answers), raw_pct, scaled_pct (Part 1, equated by buildProfiles), by_step, by_move (Part 1), by_charter (Part 2: {c: {sjt_points, sjt_max, self_mean}}), by_level, by_gate (Part 3; all {key: {n, correct}}), time_used_s, section_pct (JSON {A, B} | {SJT} | {CORE, MOD}), deadline_at (fixed at start)`. Part 2 stores SJT points in `n_correct` of `n_items` = 30 and SJT % in `score_pct`/`raw_pct`.

## SelfRatings (course self-ratings: the Baseline Part 3 opener)
`employee_code, wave, course, level (0–4), submitted_at`

## Unlocks (third and later checkpoint attempts)
`employee_code, course, unlocked_by, unlocked_at, reason`

## Recall
`employee_code, course, due_date, day (2|7|30), status (due|done), score_pct, done_at`

## Capstone
`team_id, project_title, members (employee codes, ;-separated), sponsor_code, soi_situation, soi_observation, soi_implication, kpi_name, kpi_before, kpi_after, kpi_unit, evidence_url, value_vnd, value_basis, lessons, submitted_by, submitted_at, stage (pitch|capstone)`

## PanelScores
`team_id, stage, judge_code, c1_problem, c2_structure, c3_result, c4_value, c5_communication, comment, scored_at`

## Summary (written by `buildSummary()`, read by `team_summary`)
`wave_or_course, group (all|demand|supply|materials|cs), n, metric (bl2_p1_pct|bl2_p2_sjt_pct|bl2_p2_mgr_mean|bl2_p3_core_pct, course = BL2, only while results_open | checkpoint_first_try_pass|checkpoint_pass_by_forum), course, value, updated_at, count`

## Baseline v2 tabs (specs/22 §2; private; cells plain text)

### BaselineItems
`item_id, assessment (baseline_p1|baseline_p2|baseline_p3), part, section (A|B for P1, SJT|RATE for P2, CORE|MOD for P3), module (DP|SP|RPM|CS|), item_type (mcq|sjt|rating), form (A|B|C for P1, ONE), order, case_id, exhibit_ids (;-separated), stem_en, stem_vi, a_en, a_vi, b_en, b_vi, c_en, c_vi, d_en, d_vi, answer, answer_most, answer_least, why_en, why_vi, self_en, self_vi, mgr_en, mgr_vi, anchor1_en, anchor1_vi, anchor4_en, anchor4_vi, allow_nr, step, move, objective, gate, level, charter (1–5|QWS), active`. Read by header name, so the column order does not matter.

### Exhibits
`exhibit_id, part, form, title_en, title_vi, md_en, md_vi` (Markdown tables, `- label: value` lists and chart blocks; rendered as text and as drawn charts, never HTML). `==text==` marks a table cell; a first cell `Total` / `Tổng` makes the row a total. **Chart block** (F35, format in specs/22 §6): a ```` ```chart ```` fence with option lines and a pipe table of plain numbers. The EN and VI text of an exhibit hold the same charts with the same numbers; **Validate** checks it.

### BaselineText
`key, en, vi`. Keys: `p1_title`, `p1_sec_A`, `p1_sec_A_intro` (optional), `p1_sec_B`, `p1_sec_B_intro_<form>`, `p1_case_<form>_<C1|C2>`, `p2_title`, `p2_sec_SJT`, `p2_sec_SJT_intro`, `p2_sec_RATE`, `p2_sec_RATE_intro`, `p2_scale_1`…`p2_scale_4`, `p2_scale_na`, `p2_scale_nr`, `p2_charter_1`…`p2_charter_5`, `p2_charter_QWS`, `p2_rater_guide`, `p3_title`, `p3_intro`, `p3_sec_CORE`, `p3_sec_DP|SP|RPM|CS` (and optional `…_intro`), `p3_glossary_1`…`p3_glossary_n`.

### Ratings
`wave, ratee_code, rater_code, rater_role (self|manager), item_id, value (1–4|NA|NR), saved_at`. One row per wave, ratee, rater, role and statement (edits update the row; a cleared value is blank). Self rows are written at the Part 2 submit; a voided Part 2 blanks them.

### Overrides
`employee_code, wave, part, form, reason, by, at` (written by **Assign a Part 1 form…**; the latest row for a person, wave and part 1 wins at their next start).

### Profiles
`employee_code, wave, built_at, json` (written by `buildProfiles()`: menu, or the hourly job while results_open; rows of other waves are kept).

## Pulse (forum feedback, optional Google Form linked here)
`forum_date, nps (0–10), useful (1–5), will_use, change_next, submitted_at` (anonymous: no code column)

## Log
`ts, action, employee_code, ok, message` (no answers, no PINs)
