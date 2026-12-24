# 18 · Security and privacy checklist (tick before launch)

- [ ] The repository contains no names, employee codes, scores, answer keys, item texts or Marico business data (search: `answer`, `why_en`, `Shampoo X before`, `bn VND`, `lost sales`, `budget`, digits patterns of employee codes).
- [ ] `content-private/` is ignored by git and the pre-commit check is installed.
- [ ] The Sheet is shared only with Quân (owner) and HR L&D (editor). Link sharing is OFF.
- [ ] Apps Script deployment: Execute as Me; Anyone; the script never logs PINs or answers.
- [ ] `start` responses contain no `answer` or `why` field (automated test + manual check in the browser network tab).
- [ ] PINs are hashed with a per-person salt; 5 failures lock for 15 minutes; first login forces a PIN change.
- [ ] Session tokens expire after 6 hours; logout clears `sessionStorage`.
- [ ] The tab's copy of the person's own `me` (F29) lives only in `sessionStorage`, is tied to the session token, expires after 15 minutes and is removed on sign-out; it holds no answers or keys. The `me` that comes with `login` (F31) is kept the same way and never in the stored session.
- [ ] Process library (F32): process names, owners and OneDrive links live only in the Sheet (never in the repository); only `https` links on the allowed sites (Config `doc_hosts`) are sent to the browser, and only to a signed-in person who has accepted the privacy notice; links open with `rel="noopener noreferrer"`; the Hub stores no files.
- [ ] Weekly exercises (F33): titles, notes and links live only in the Sheet; only `https` links on Config `doc_hosts` (pack, answer key) and `form_hosts` (form) are sent, only after the own PIN and the privacy notice, and none before `opens`; the answer key link is left out by the **server** until `key_from`; `me` carries only the person's own submission; the weeks × people view exists only in the Sheet (`Dash_Exercises`); no file passes through the Hub or Google. The SharePoint permissions of the key file are the real lock: keep it facilitator-only until the release day.
- [ ] Privacy notice version (F34): when what the Hub keeps, or who sees it, changes, raise `PRIVACY_NOTICE_VERSION` in `backend/Logic.gs` (and `NOTICE` in `docs/js/mock-api.js`), rewrite the `onboard.update_*` texts (EN and VI) and the Privacy & help page. The server refuses everything else until the person accepts it again.
- [ ] Exhibit charts (F35): chart text and numbers from the Sheet are drawn with DOM methods only (no `innerHTML`, no library, CSP unchanged); `exhibit_preview` answers `admin` only and returns Exhibits columns only, never items or keys; no real exhibit is in the repository (demo and tests are invented).
- [ ] Team views suppress groups with n < 3 and always exclude managers.
- [ ] Managers' own results are visible only to themselves, Quân and HR.
- [ ] No third-party scripts on the Hub (only Google Fonts CSS).
- [ ] The about page states plainly who sees what, in EN and VI.
- [ ] IT has confirmed that Google Apps Script web apps and GitHub Pages are allowed on Marico devices (or the Microsoft Forms fallback is in place).
- [ ] Data retention agreed with HR: Attempts and SelfRatings kept until the program ends (Dec 2027) + 12 months, then deleted or anonymised.
