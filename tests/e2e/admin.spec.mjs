// admin.html, the owner's page (cbp27-backend/docs/admin_page.md): sign-in, dates, readings, people, Excel, history.
// Its function is not in this repository. The sign-in tests run everywhere; the others need the server of cbp27-backend
// ("npm run test:hub" there), which has the function and stands in for Google's sign-in page. All data is invented.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from './helpers/hub.mjs';
import { ORIGIN } from './helpers/devapi.mjs';
import { horizontalOverflow, axeSerious } from './helpers/inspect.mjs';

const CLIENT = '000000000002-invented.apps.googleusercontent.com';
const CONFIG = readFileSync(new URL('../../docs/config.js', import.meta.url), 'utf8');
const withClient = (page, id) => page.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG.replace(/(ADMIN_CLIENT_ID = )"[^"]*"/, `$1"${id}"`) }));
const hasFunction = async () => (await fetch(`${ORIGIN}/admin`, { method: 'POST', body: '{}' })).status === 403; // no website named: refused
const area = (page, name) => page.locator(`.adm-area[data-area="${name}"]`);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const review = (page) => page.locator('dialog.adm-dialog[open]').last();
const toast = (page, text) => expect(page.locator('.toast', { hasText: text }).last()).toBeVisible();

async function signIn(page) {
  await page.goto(`/admin.html?admin=${encodeURIComponent(`${ORIGIN}/admin`)}`);
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.getByRole('tab', { name: 'Dates' })).toHaveAttribute('aria-selected', 'true');
}
const weekFold = (page, week, courses) => area(page, 'weeks').locator('details.adm-fold:not(.adm-gen)', { has: page.locator('summary b', { hasText: new RegExp(`^${week}$`) }) }).filter({ has: page.locator('summary .strong', { hasText: new RegExp(`^${courses}$`) }) });
const tab = (page, name) => page.getByRole('tab', { name }).click();
/** Check changes → Save. */
async function save(page, where) {
  await area(page, where).getByRole('button', { name: 'Check changes' }).click();
  await review(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('dialog')).toHaveCount(0); // not only the message: that of the save before may still be there
  await expect(area(page, where).locator('.adm-bar')).toBeHidden();
  await toast(page, 'Saved.');
}
/** Discard → Discard, until the page has put everything back (and the focus on the heading). */
async function discard(page, where) {
  await area(page, where).getByRole('button', { name: 'Discard' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Discard' }).click();
  await expect(area(page, where).locator('.adm-bar')).toBeHidden();
}
async function undoLast(page, label, n = 1) {
  await tab(page, 'History');
  await page.getByRole('button', { name: label, exact: true }).click();
  for (let i = 0; i < n; i += 1) {
    const e = page.locator('.adm-history > li').nth(2 * i); // the undo itself comes on top
    const no = await e.getAttribute('data-n');
    await e.getByRole('button', { name: `Undo number ${no}`, exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.locator('.adm-history > li').first()).toContainText(`Undo of number ${no}`);
  }
}

test.describe('Admin page · sign-in', () => {
  test('switched off without a client id: no button, no request, no data', async ({ page, hub }) => {
    await withClient(page, '');
    await page.goto('/admin.html');
    await expect(page.locator('main')).toContainText('This page is not switched on yet.');
    await expect(page.getByRole('button')).toHaveCount(0);
    expect(hub.requests.filter((u) => !u.startsWith(ORIGIN) && !u.includes('fonts.'))).toEqual([]);
  });

  test('Google is asked for an identity token only; an answer to another question is refused, and leaves the address', async ({ page, hub }) => {
    await withClient(page, CLIENT);
    let asked = null;
    await page.context().route('https://accounts.google.com/**', (r) => { asked = new URL(r.request().url()); return r.fulfill({ body: 'Google' }); });
    const goToGoogle = async () => { await page.getByRole('button', { name: 'Sign in with Google' }).click(); await page.waitForURL('https://accounts.google.com/**'); };
    await page.goto('/admin.html?admin=https://evil.example/admin'); // another address for the function is not listened to
    await goToGoogle();
    const q = Object.fromEntries(asked.searchParams);
    expect(asked.origin + asked.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect({ ...q, state: 0, nonce: 0 }).toEqual({ client_id: CLIENT, redirect_uri: `${ORIGIN}/admin.html`, response_type: 'id_token', scope: 'openid email', prompt: 'select_account', state: 0, nonce: 0 });
    expect(q.state).toMatch(/^[0-9a-f]{32}$/);
    expect(q.nonce).toMatch(/^[0-9a-f]{32}$/);

    const jwt = (nonce) => ['{}', JSON.stringify({ nonce, email: 'owner@example.com', exp: Date.now() / 1000 + 3600 }), 'x'].map((x) => Buffer.from(x).toString('base64url')).join('.');
    const calls = [];
    await page.route('**/admin', (r) => { calls.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: false, error: { code: 'forbidden', message: 'This Google account may not use the admin page.' } } }); });
    const back = async (params) => { await page.goto(`/admin.html#${new URLSearchParams(params)}`); };
    for (const [params, says] of [
      [{ state: 'other', id_token: jwt(q.nonce) }, 'did not work'], [{ state: q.state, id_token: jwt('other') }, 'did not work'], [{ state: q.state, id_token: 'rubbish' }, 'did not work'], [{ state: q.state, error: 'access_denied' }, 'was cancelled'],
    ]) {
      await page.goto('/index.html?mock=1');
      await page.evaluate((x) => sessionStorage.setItem('hub.admin.signin', x), JSON.stringify({ state: q.state, nonce: q.nonce }));
      await back(params);
      await expect(page.getByRole('alert')).toContainText(says);
      expect(page.url()).toBe(`${ORIGIN}/admin.html`);
      expect(await page.evaluate(() => sessionStorage.getItem('hub.admin.signin'))).toBeNull(); // each question is good for one answer
    }
    expect(calls).toEqual([]);

    // the right answer goes to the function, which decides
    await page.goto('/index.html?mock=1');
    await page.evaluate((x) => sessionStorage.setItem('hub.admin.signin', x), JSON.stringify({ state: q.state, nonce: q.nonce }));
    const token = jwt(q.nonce);
    await page.unroute('**/admin');
    await page.context().route('https://asia-southeast1-cbp27-hub.cloudfunctions.net/**', (r) => { calls.push(r.request().postDataJSON()); return r.fulfill({ headers: { 'Access-Control-Allow-Origin': ORIGIN }, json: { ok: false, error: { code: 'forbidden', message: 'This Google account may not use the admin page.' } } }); });
    await back({ state: q.state, id_token: token });
    await expect(page.getByRole('alert')).toContainText('may not use the admin page');
    expect(calls).toEqual([{ action: 'load', token }]);
    expect(page.url()).toBe(`${ORIGIN}/admin.html`);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain(token);
    // these two hosts are this test's own business; the guard of every other test still refuses them
    hub.requests = hub.requests.filter((u) => !/^https:\/\/(accounts\.google\.com|asia-southeast1-cbp27-hub\.cloudfunctions\.net)\//.test(u));
  });

  test('stricter than the other pages: no frames, no forms, no Apps Script; and no link to it in the Hub', async ({ hub }) => {
    const read = (f) => readFileSync(new URL(`../../docs/${f}`, import.meta.url), 'utf8');
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(read('admin.html'))[1];
    expect(csp).toContain("frame-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
    expect(csp).toContain("connect-src 'self' https://asia-southeast1-cbp27-hub.cloudfunctions.net;");
    for (const f of ['js/ui.js', 'index.html', 'about.html']) expect(read(f)).not.toContain('admin.html');
    void hub;
  });
});

test.describe('Admin page · with its function', () => {
  test.beforeEach(async ({ page, hub }) => {
    test.skip(!hub.isReal || !(await hasFunction()), 'needs the server of cbp27-backend');
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  test('dates: check, warnings, save, a save that is out of date, undo', async ({ page, context }) => {
    await signIn(page);
    const courses = area(page, 'courses'), until = courses.getByRole('group', { name: /^P6/ }).getByLabel('Field work until');
    const was = await until.inputValue(), bar = courses.locator('.adm-bar');
    await expect(bar).toBeHidden();
    await until.fill('2028-02-01');
    await expect(bar).toBeVisible();
    await expect(page.getByRole('tab', { name: /Dates.*not saved/ })).toBeVisible();
    await until.fill(was); // back to what it was: nothing to save
    await expect(bar).toBeHidden();

    const from = courses.getByRole('group', { name: /^P6/ }).getByLabel('Online from');
    await from.fill('2028-01-03');
    await courses.getByRole('button', { name: 'Check changes' }).click();
    await expect(review(page)).toContainText('P6 closes for learners now and opens again on Mon, 3 Jan 2028.');
    await expect(review(page).locator('.callout.warn')).toContainText('P6: "Online to"');
    await expect(review(page).locator('.adm-changes > li')).toHaveCount(1);
    await expect(review(page).locator('.adm-now')).toHaveText('Mon, 3 Jan 2028');
    await review(page).getByRole('button', { name: 'Back' }).click();

    // the same page on another device saves first
    const other = await context.newPage();
    await signIn(other);
    await area(other, 'courses').getByRole('group', { name: /^P6/ }).getByLabel('Field work until').fill('2028-02-01');
    await save(other, 'courses');
    await expect(area(other, 'courses')).toContainText('This page is in charge here since');
    await undoLast(other, 'Course dates');
    await tab(other, 'Dates');
    await area(other, 'courses').getByRole('group', { name: /^P6/ }).getByLabel('Field work until').fill('2028-02-02');
    await save(other, 'courses');
    await courses.getByRole('button', { name: 'Check changes' }).click();
    const said = page.locator('dialog[open]');
    await expect(said).toContainText('This changed in the meantime');
    await expect(from).toHaveValue('2028-01-03'); // what was typed is still there
    await said.getByRole('button', { name: /Load the newest data/ }).click();
    await expect(until).toHaveValue('2028-02-02');
    await expect(bar).toBeHidden();
    await undoLast(other, 'Course dates');
    await other.close();
  });

  test('a problem stops the save and says where; sessions are added, copied, hidden and removed', async ({ page }) => {
    await signIn(page);
    const s = area(page, 'sessions'), rows = s.locator('details.adm-fold'), n = await rows.count();
    await s.getByRole('button', { name: 'Add a session' }).click();
    await expect(rows.nth(n).getByLabel('Date')).toBeFocused();
    await rows.nth(n).getByLabel('Title (English)').fill('Added <b>here</b>');
    await s.getByRole('button', { name: 'Check changes' }).click();
    await expect(review(page)).toContainText(`Sessions row ${n + 1}: the date is empty`);
    await expect(review(page).getByRole('button', { name: 'Save' })).toBeHidden();
    await review(page).getByRole('button', { name: 'Back' }).click();
    await rows.nth(n).getByLabel('Date').fill('2028-05-25');
    await rows.nth(n).getByText('A2', { exact: true }).click();
    await rows.nth(n).getByRole('button', { name: 'Copy' }).click();
    await expect(rows).toHaveCount(n + 2);
    await rows.nth(n + 1).getByLabel('Show in the Hub').uncheck();
    await expect(rows.nth(n + 1).locator('summary')).toContainText('Hidden');
    await save(page, 'sessions');
    await expect(rows.nth(n).locator('summary')).toContainText('Added <b>here</b>'); // text, not markup
    await rows.nth(n + 1).locator('summary').click();
    await rows.nth(n + 1).getByRole('button', { name: 'Remove' }).click();
    await s.getByRole('button', { name: 'Check changes' }).click();
    await expect(review(page).locator('.adm-changes > li')).toHaveCount(1);
    await expect(review(page).locator('.adm-changes')).toContainText('Removed');
    await review(page).getByRole('button', { name: 'Back' }).click();
    await discard(page, 'sessions');
    await expect(rows).toHaveCount(n + 2);
    await undoLast(page, 'Sessions');
    await tab(page, 'Dates');
    await expect(rows).toHaveCount(n);
  });

  test('readings: six at most, in order, and a learner sees them on the week card', async ({ page, hub, context }) => {
    await signIn(page);
    await tab(page, 'Readings');
    const week = weekFold(page, 'Week 3', 'A2 A3');
    await week.locator('summary').click();
    const add = week.getByRole('button', { name: 'Add a reading' }), row = (n) => week.getByRole('listitem', { name: `Reading ${n}`, exact: true });
    for (let i = 1; i <= 6; i += 1) {
      await add.click();
      await expect(row(i).getByLabel('Title (English)')).toBeFocused();
      await row(i).getByLabel('Title (English)').fill(`Read ${i}`);
      await row(i).getByLabel('Link', { exact: true }).fill(`https://fixture.sharepoint.com/sites/lab/read${i}`);
    }
    await expect(add).toBeDisabled();
    await expect(row(1).getByRole('link', { name: 'Open the link' })).toHaveAttribute('rel', 'noopener noreferrer');
    await row(6).getByLabel('Link', { exact: true }).fill('https://evil.example/x');
    await area(page, 'weeks').getByRole('button', { name: 'Check changes' }).click();
    await expect(review(page)).toContainText('Week 3 (A2 A3), reading 6');
    await review(page).getByRole('button', { name: 'Back' }).click();
    await row(6).getByRole('button', { name: 'Remove reading 6' }).click();
    await row(2).getByRole('button', { name: 'Move reading 2 up' }).click();
    await expect(row(1).getByLabel('Title (English)')).toHaveValue('Read 2');
    await save(page, 'weeks');
    await expect(week.locator('summary')).toContainText('5 readings');

    await hub.moveServerClock(0.05); // the Hub looks for new content once a minute
    const learner = await context.newPage();
    hub.page = learner;
    expect(await hub.signIn(hub.account('shell'))).toBe('dash');
    await hub.goto('course.html?c=A2');
    await expect(learner.locator('.wk[data-week="3"] .wk-read .doc-title')).toHaveText(['Read 2', 'Read 1', 'Read 3', 'Read 4', 'Read 5']);
    await expect(learner.locator('.wk[data-week="3"] .wk-read a').first()).toHaveAttribute('href', 'https://fixture.sharepoint.com/sites/lab/read2');
    hub.page = page;
    await undoLast(page, 'Weeks and readings');
  });

  test('weeks for a course that has none: one a week from its first day, each with its own date; learners see only the open ones', async ({ page, hub, context }) => {
    await signIn(page);
    const p1 = area(page, 'courses').getByRole('group', { name: /^P1/ }), from = await p1.getByLabel('Online from').inputValue();
    await tab(page, 'Readings');
    const weeks = area(page, 'weeks'), pills = weeks.getByRole('group', { name: 'Weeks of which course' }), list = weeks.locator('details.adm-fold:not(.adm-gen)');
    await pills.getByRole('button', { name: 'P1 · 0' }).click();
    await expect(weeks).toContainText('P1 has no week yet.');
    const gen = weeks.locator('.adm-gen');
    await gen.locator('> summary').click();
    const add = gen.getByRole('button', { name: 'Add these weeks' });
    await expect(add).toBeDisabled();
    await gen.getByLabel(/^P1/).check(); await gen.getByLabel(/^C1/).check();
    await expect(gen).toContainText('P1: weeks 1 to '); // until the course closes
    await expect(gen).toContainText('C1: week'); // goes on after its week 2
    await gen.getByLabel(/^C1/).uncheck();
    await gen.getByLabel('How many weeks').fill('0');
    await expect(gen).toContainText('P1 can get 1 to 52 weeks at once.');
    await expect(add).toBeDisabled();
    await gen.getByLabel('How many weeks').fill('3');
    await expect(gen).toContainText('P1: weeks 1 to 3, one each week from');
    await add.click();
    await expect(list).toHaveCount(3); // only this course is listed now
    await expect(pills.getByRole('button', { name: 'P1 · 3' })).toHaveAttribute('aria-pressed', 'true');
    await list.nth(1).locator('summary').click();
    const plus7 = new Date(Date.parse(from) + 7 * 86400000).toISOString().slice(0, 10);
    await expect(list.nth(1).getByLabel('Opens', { exact: true })).toHaveValue(plus7);
    await expect(list.nth(1).getByLabel('Pack link')).toHaveCount(0);
    await list.nth(1).getByLabel('Learners hand in work this week').check();
    await expect(list.nth(1).getByLabel('Pack link')).toBeVisible();
    await list.nth(1).getByLabel('Learners hand in work this week').uncheck();
    await expect(list.nth(1).getByLabel('Pack link')).toHaveCount(0);
    // the third one opens in 2 years; the first two are open already, and week 1 gets a reading
    await list.nth(2).locator('summary').click();
    await list.nth(2).getByLabel('Opens', { exact: true }).fill('2029-01-01');
    await list.nth(0).locator('summary').click();
    await list.nth(0).getByRole('button', { name: 'Add a reading' }).click();
    await list.nth(0).getByRole('listitem', { name: 'Reading 1' }).getByLabel('Title (English)').fill('P1 only');
    await list.nth(0).getByRole('listitem', { name: 'Reading 1' }).getByLabel('Link', { exact: true }).fill('https://fixture.sharepoint.com/sites/lab/p1');
    // the same week twice is refused, by its name
    await weeks.getByRole('button', { name: 'Add one week' }).click();
    await expect(list.nth(3).getByLabel('Week number')).toBeFocused();
    await expect(list.nth(3).getByLabel('Week number')).toHaveValue('4');
    await list.nth(3).getByLabel('Week number').fill('1');
    await list.nth(3).getByLabel('Title (English)').fill('Twice');
    await weeks.getByRole('button', { name: 'Check changes' }).click();
    await expect(review(page)).toContainText('P1 has week 1 twice');
    await expect(review(page)).not.toContainText('Weeks row');
    await review(page).getByRole('button', { name: 'Back' }).click();
    await list.nth(3).getByRole('button', { name: 'Remove this week' }).click();
    await save(page, 'weeks');
    await expect(list).toHaveCount(3);

    await hub.moveServerClock(0.1); // not 0.05 again: the test before put the clock back, and the server would think it had just looked
    hub.page = await context.newPage();
    expect(await hub.signIn(hub.account('shell'))).toBe('dash');
    await hub.goto('course.html?c=P1');
    const card = (n) => hub.page.locator(`.wk[data-week="${n}"]`);
    await expect(hub.page.locator('#weeks-title')).toHaveText('Week by week');
    await expect(hub.page.locator('.wk')).toHaveCount(3);
    await expect(card(3).locator('.wk-chip')).toContainText('1 Jan 2029');
    if (await card(1).getAttribute('open') === null) await card(1).locator('summary').click();
    await expect(card(1).locator('.wk-read .doc-title')).toHaveText(['P1 only']);
    await expect(card(1).locator('.wk-links, .wk-rec, .wk-labs')).toHaveCount(0);
    await hub.goto('course.html?c=A2'); // its own week 1 is as before
    await expect(card(1).locator('.wk-title')).toHaveText('Dev week one');
    hub.page = page;
    await undoLast(page, 'Weeks and readings');
  });

  test('questions: download, change, check, publish, take back; no answer in the page', async ({ page }, info) => {
    await signIn(page);
    await tab(page, 'Excel');
    const box = area(page, 'excel'), file = page.locator('#x-file'), check = box.getByRole('button', { name: 'Check the file' }), publish = box.getByRole('button', { name: 'Publish to the Hub' });
    await expect(box).toContainText('it holds every question with its answer.');
    await expect(check).toBeDisabled();
    const [d] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'Download the questions' }).click()]);
    expect(d.suggestedFilename()).toMatch(/^hub-questions-\d{4}-\d\d-\d\d\.xlsx$/);
    const path = info.outputPath('questions.xlsx');
    await d.saveAs(path);
    await file.setInputFiles(path);
    await check.click();
    await expect(box).toContainText('Nothing new: the file says the same as the Hub.');
    await expect(publish).toHaveCount(0);

    // the function's own reader and writer play Excel
    const { readXlsx, writeXlsx } = await import(pathToFileURL(join(process.env.BACKEND_DIR, 'functions/src/xlsx.js')).href);
    const changed = (change) => { const { sheets } = readXlsx(readFileSync(path)); change(Object.fromEntries(sheets.map((s) => [s.name, s.values]))); return { name: 'questions.xlsx', mimeType: XLSX, buffer: writeXlsx(sheets) }; };
    const set = (values, row, column, v) => { values[row][values[0].indexOf(column)] = v; };
    await file.setInputFiles(changed((s) => set(s.Items, 1, 'answer', 'x')));
    await expect(box.locator('.adm-step').last()).not.toContainText('Nothing new'); // an old result never stands beside another file
    await check.click();
    await expect(box).toContainText('This file cannot be published yet.');
    await expect(publish).toHaveCount(0);

    const id = readXlsx(readFileSync(path)).sheets[0].values[1][0];
    await file.setInputFiles(changed((s) => { set(s.Items, 1, 'stem_en', 'A secret new stem'); s.Cases.push(s.Cases[0].map((h) => (h === 'case_id' ? 'NEW-CASE' : h === 'active' ? 'TRUE' : `new ${h}`))); }));
    await check.click();
    await expect(box.locator('.adm-changes')).toContainText(`${id} (stem_en)`);
    await expect(box.locator('.adm-changes')).toContainText('NEW-CASE');
    await publish.click();
    await expect(box).toContainText('Published. Learners see it within about a minute.');
    await expect(box.locator('[data-tab="Items"]')).toContainText('this page is in charge since');
    await expect(box.locator('[data-tab="Exhibits"]')).toContainText('the Sheet is in charge');
    await expect(check).toBeDisabled();
    expect(await page.content()).not.toContain('secret new stem');
    // a file checked before somebody else published is refused
    await file.setInputFiles(path); await check.click();
    await expect(publish).toBeDisabled(); // a case goes away: say yes first
    await box.getByLabel('Yes, take away 1 row of Cases.').check();
    await page.route('**/admin', async (r) => { const b = r.request().postDataJSON(); await r.continue({ postData: JSON.stringify(b.action === 'excel_publish' ? { ...b, ticket: 'old' } : b) }); });
    await publish.click();
    await expect(box).toContainText('Check the file again; nothing was published.');
    await expect(publish).toBeHidden();
    await page.unroute('**/admin');
    await undoLast(page, 'Excel');
    await expect(page.locator('.adm-history')).toContainText('Undone');
    await tab(page, 'Excel');
    await file.setInputFiles(path); await check.click();
    await expect(box).toContainText('Nothing new');
  });

  /** The planning file as the page gives it, changed and given back. change({sheet: rows}, add(sheet, {column: text}), cell(sheet, row, column, text)) */
  async function planFile(page, info, change) {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download the planning file' }).click()]);
    expect(d.suggestedFilename()).toMatch(/^hub-planning-\d{4}-\d\d-\d\d\.xlsx$/);
    const path = info.outputPath('planning.xlsx');
    await d.saveAs(path);
    const { readXlsx, writeXlsx } = await import(pathToFileURL(join(process.env.BACKEND_DIR, 'functions/src/xlsx.js')).href);
    const { sheets } = readXlsx(readFileSync(path), () => true, () => true), by = Object.fromEntries(sheets.map((s) => [s.name, s.values]));
    change(by, (sheet, row) => by[sheet].push(by[sheet][0].map((k) => row[k] ?? '')), (sheet, row, column, v) => { by[sheet][row][by[sheet][0].indexOf(column)] = v; });
    return { name: 'planning.xlsx', mimeType: XLSX, buffer: writeXlsx(sheets) };
  }

  test('planning file: a new course, people with PINs shown once, and what a learner sees of the course', async ({ page, hub, context }, info) => {
    await signIn(page);
    await page.getByRole('button', { name: 'Add a course with Excel' }).click();
    await expect(page.getByRole('tab', { name: 'Excel' })).toHaveAttribute('aria-selected', 'true');
    const box = area(page, 'excel'), file = page.locator('#x-file'), check = box.getByRole('button', { name: 'Check the file' }), publish = box.getByRole('button', { name: 'Publish to the Hub' });
    const code = `X${String(Date.now()).slice(-6)}`, today = new Date(Date.now() + 7 * 3600000), day = (n) => new Date(today.getTime() + n * 86400000).toISOString().slice(0, 10);
    const lab = 'https://fixture.sharepoint.com/sites/lab/';
    await file.setInputFiles(await planFile(page, info, () => {}));
    await check.click();
    await expect(box).toContainText('Nothing new: the file says the same as the Hub.');
    await file.setInputFiles(await planFile(page, info, (by, add) => {
      add('Courses', { code: 'A4', cycle: '9', name_en: 'Fixture Course', name_vi: 'Khóa thử', promise_en: 'A fixture promise.', self_en: 'I can do it.', obj1_en: 'Do the fixture thing', online_from: day(-1), online_to: day(20), forum_date: day(25), blink_url: '' });
      add('Episodes', { course: 'A4', ep: '1', week: '1', title_en: 'Fixture episode', title_vi: 'Tập thử', minutes: '4', blink_url: 'https://example.com/a4' });
      add('Weeks', { week: '1', courses: 'A4', opens: day(-1), title_en: 'Fixture week' });
      add('Weeks', { week: '2', courses: 'A4', opens: day(6), title_en: 'Later week' });
      add('Readings', { week: '1', course: 'A4', title_en: 'Fixture text', url: `${lab}a4` });
      add('People', { employee_code: code, display_name: 'Fixture From Excel', role_area: 'supply', manager_code: 'T010' });
    }));
    await check.click();
    await expect(box).toContainText('A4 is a new course: learners see it now.');
    await expect(box).toContainText('1 new person gets a PIN');
    for (const [name, n] of [['Courses', '1 new'], ['Episodes', '1 new'], ['Weeks', '2 new'], ['People', '1 new']]) await expect(box.locator(`[data-changes="${name}"] > summary`)).toContainText(n);
    await expect(box.locator('.adm-sure')).toHaveCount(0);
    await publish.click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('1 PIN for new people');
    const pin = (await dlg.locator('.adm-pins td b').textContent());
    expect(pin).toMatch(/^\d{6}$/);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'I have the PINs' }).click();
    await expect(page.locator('dialog')).toHaveCount(0);
    expect(await page.content()).not.toContain(pin);
    await expect(box).toContainText('Published. Learners see it within about a minute.');
    await expect(box.locator('[data-tab="Courses"]')).toContainText('11 rows · this page is in charge since');
    expect((await hub.callApi('login', { code, pin }, null)).ok).toBe(true);
    await tab(page, 'Dates');
    await expect(area(page, 'courses').getByRole('group', { name: /^A4/ })).toContainText('Fixture Course');

    await hub.moveServerClock(0.15);
    const learner = await context.newPage();
    hub.page = learner;
    expect(await hub.signIn(hub.account('shell'))).toBe('dash');
    await hub.goto('course.html?c=A4');
    await expect(learner.locator('#course-title')).toHaveText('Fixture Course');
    await expect(learner.locator('.steps > li')).toHaveCount(2); // Learn and Apply: no checkpoint, no field work
    await expect(learner.locator('.eps-card .ep-title')).toContainText('Fixture episode');
    await expect(learner.locator('.wk')).toHaveCount(2);
    await expect(learner.locator('.wk[data-week="1"] .wk-eps')).toContainText('Fixture episode');
    await expect(learner.locator('.wk[data-week="1"] .wk-read .doc-title')).toHaveText(['Fixture text']);
    await expect(learner.locator('.cp-card, .pr-card, .rc-card, section[aria-labelledby="field-title"]').filter({ visible: true })).toHaveCount(0);
    await learner.locator('.eps-card .tick').click();
    await expect(learner.locator('.course-hero')).toContainText('All done online');
    await expect(learner.locator('.guide-slot')).toContainText('Come to the forum');
    await expect(learner.locator('.kd-list li')).toHaveCount(2);
    for (const [width, scheme] of [[360, 'dark'], [1280, 'light']]) {
      await learner.setViewportSize({ width, height: 900 });
      await learner.emulateMedia({ colorScheme: scheme });
      await learner.waitForTimeout(400); // colours fade over
      expect(await horizontalOverflow(learner), `${width}`).toEqual([]);
      expect(await axeSerious(learner), `${width}`).toEqual([]);
    }
    await hub.goto('path.html');
    await expect(learner.locator('[data-domain="think"] .dm-course')).toHaveCount(4);
    await expect(learner.locator('[data-domain="think"] .dm-count')).toContainText('/3');
    await hub.goto('quiz.html?type=checkpoint&c=A4');
    await expect(learner.locator('main')).not.toContainText('Start');
    await hub.goto('course.html?c=A5'); // not there
    await expect(learner.locator('.course-missing')).toBeVisible();
    await learner.close();
    hub.page = page;
    await undoLast(page, 'Excel');
    await undoLast(page, 'People');
    expect((await hub.callApi('login', { code, pin }, null)).ok).toBe(false);
  });

  test('planning file: a course of every group has its name, its colour and its place on My path (F38)', async ({ page, hub, context }, info) => {
    const { COURSE_GROUPS } = await import(pathToFileURL(join(process.env.BACKEND_DIR, 'functions/src/content.js')).href);
    const added = Object.keys(COURSE_GROUPS).filter((k) => !'ACP'.includes(k)), box = area(page, 'excel');
    expect(added.join('')).toBe('BLMT');
    await signIn(page);
    await tab(page, 'Excel');
    await page.locator('#x-file').setInputFiles(await planFile(page, info, (by, add) => {
      for (const k of added) add('Courses', { code: `${k}1`, cycle: '9', name_en: `Fixture ${k}`, name_vi: `Khóa ${k}`, obj1_en: 'Do it', open: 'TRUE', online_from: '2026-01-05', online_to: '2030-01-05' });
    }));
    await box.getByRole('button', { name: 'Check the file' }).click();
    await expect(box.locator('[data-changes="Courses"] > summary')).toContainText('4 new');
    await box.getByRole('button', { name: 'Publish to the Hub' }).click();
    await expect(box).toContainText('Published. Learners see it within about a minute.');
    await hub.moveServerClock(0.2); // not 0.15 again, see above
    const learner = await context.newPage();
    hub.page = learner;
    expect(await hub.signIn(hub.account('shell'))).toBe('dash');
    const colours = new Set();
    for (const [width, colorScheme] of [[360, 'dark'], [1280, 'light']]) {
      await learner.setViewportSize({ width, height: 900 });
      await learner.emulateMedia({ colorScheme });
      await hub.goto('path.html');
      for (const [domain, codes] of [['work', ['B1', 'C1', 'T1']], ['mind', ['L1', 'M1']]]) await expect.poll(async () => (await learner.locator(`[data-domain="${domain}"] .dm-course .code-badge`).allTextContents()).sort()).toEqual(codes); // the ten first, the later ones with `me`
      for (const k of Object.keys(COURSE_GROUPS)) colours.add(await learner.locator('.dm-course .code-badge', { hasText: `${k}1` }).evaluate((e) => getComputedStyle(e).backgroundColor));
      await learner.waitForTimeout(400); // colours fade over
      expect(await horizontalOverflow(learner), `path ${width}`).toEqual([]);
      expect(await axeSerious(learner), `path ${width}`).toEqual([]);
      for (const k of added) {
        await hub.goto(`course.html?c=${k}1`);
        await expect(learner.locator('.course-hero')).toContainText(COURSE_GROUPS[k], { ignoreCase: true });
        await learner.waitForTimeout(400);
        expect(await axeSerious(learner), `${k}1 ${width}`).toEqual([]);
      }
    }
    expect(colours.size).toBe(14); // seven groups, light and dark
    await learner.close();
    hub.page = page;
    await undoLast(page, 'Excel');
  });

  test('planning file: a hidden course is gone from every page of a learner, and comes back (F39)', async ({ page, hub, context }, info) => {
    const box = area(page, 'excel');
    await signIn(page);
    await tab(page, 'Excel');
    await page.locator('#x-file').setInputFiles(await planFile(page, info, (by, add, cell) => {
      for (const code of ['A3', 'C1']) cell('Courses', by.Courses.findIndex((r) => r[0] === code), 'hidden', 'TRUE');
    }));
    await box.getByRole('button', { name: 'Check the file' }).click();
    await expect(box).toContainText('A3 is hidden from learners now. Their results are kept.');
    await expect(box).toContainText('The certificate counts 8 checkpoints from now on, not 10.');
    await box.getByRole('button', { name: 'Publish to the Hub' }).click();
    await expect(box).toContainText('Published. Learners see it within about a minute.');
    await tab(page, 'Dates');
    await expect(area(page, 'courses').getByRole('group', { name: /^A3/ })).toContainText('Hidden');
    await expect(area(page, 'courses').getByRole('group', { name: /^A2/ })).not.toContainText('Hidden');
    await hub.moveServerClock(0.25); // another step than in the tests above
    const learner = await context.newPage();
    hub.page = learner;
    expect(await hub.signIn(hub.account('shell'))).toBe('dash');
    const badges = (where = 'main') => learner.locator(`${where} .code-badge`).allTextContents();
    await expect(learner.locator('main .code-badge').first()).toBeAttached();
    expect((await badges()).filter((x) => /A3|C1/.test(x))).toEqual([]);
    expect(await learner.locator('main').textContent()).not.toMatch(/AI at Work|Effective Communication/);
    await hub.goto('path.html');
    await expect(learner.locator('[data-domain="think"] .dm-course .code-badge')).toHaveText(['A2', 'A1']);
    await expect(learner.locator('[data-domain="work"]')).toContainText('No course here at the moment.');
    expect(await learner.locator('main').textContent()).not.toMatch(/AI at Work|Effective Communication/);
    for (const [width, colorScheme] of [[360, 'dark'], [1280, 'light']]) {
      await learner.setViewportSize({ width, height: 900 });
      await learner.emulateMedia({ colorScheme });
      await learner.waitForTimeout(400); // colours fade over
      expect(await horizontalOverflow(learner), `${width}`).toEqual([]);
      expect(await axeSerious(learner), `${width}`).toEqual([]);
    }
    await hub.goto('course.html?c=A3');
    await expect(learner.locator('.course-missing')).toBeVisible();
    await hub.goto('quiz.html?type=checkpoint&c=A3');
    await expect(learner.locator('main')).not.toContainText('Start');
    await hub.goto('about.html');
    await expect(learner.locator('main')).not.toContainText('AI at Work');
    await hub.goto('team.html');
    await expect(learner.locator('main h1').first()).toBeVisible();
    await expect.poll(async () => (await badges()).filter((x) => /A3|C1/.test(x))).toEqual([]);
    await learner.close();
    hub.page = page;
    await undoLast(page, 'Excel');
    await tab(page, 'Dates');
    await expect(area(page, 'courses').getByRole('group', { name: /^A3/ })).not.toContainText('Hidden');
  });

  test('planning file: a moved date, a row that goes away only with a tick, and a mistake named with its row', async ({ page }, info) => {
    await signIn(page);
    await tab(page, 'Excel');
    const box = area(page, 'excel'), file = page.locator('#x-file'), check = box.getByRole('button', { name: 'Check the file' }), publish = box.getByRole('button', { name: 'Publish to the Hub' });
    await file.setInputFiles(await planFile(page, info, (by, add, cell) => cell('Sessions', 1, 'date', '30/2/2027')));
    await check.click();
    await expect(box).toContainText('This file cannot be published yet.');
    await expect(box.locator('.callout.bad')).toContainText('Sessions row 2');
    await expect(publish).toHaveCount(0);
    let was = '';
    await file.setInputFiles(await planFile(page, info, (by, add, cell) => { const i = by.Courses.findIndex((r) => r[0] === 'P6'); was = by.Courses[i][by.Courses[0].indexOf('field_until')]; cell('Courses', i, 'field_until', '2028-02-07'); by.Weeks.pop(); }));
    await check.click();
    const course = box.locator('[data-changes="Courses"]');
    await expect(course.locator('dt')).toHaveText(['Field work until']);
    await expect(course.locator('.adm-now')).toHaveText('Mon, 7 Feb 2028');
    await expect(box.locator('[data-changes="Weeks"] > summary')).toContainText('1 removed');
    await expect(publish).toBeDisabled();
    await box.getByLabel('Yes, take away 1 row of Weeks.').check();
    await publish.click();
    await expect(box).toContainText('Published.');
    await tab(page, 'Dates');
    const until = area(page, 'courses').getByRole('group', { name: /^P6/ }).getByLabel('Field work until');
    await expect(until).toHaveValue('2028-02-07');
    await undoLast(page, 'Excel');
    await tab(page, 'Dates');
    await expect(until).toHaveValue(was);
  });

  test('baseline: opened and closed for everybody, seen by a learner, in the history without Undo (F40)', async ({ page, hub, context }) => {
    for (const k of ['p1_open', 'p2_open', 'p3_open', 'rating_open', 'results_open']) await hub.setSwitch(k, 'FALSE');
    const box = area(page, 'baseline'), row = (k) => box.locator(`[data-part="${k}"]`), ask = page.locator('dialog[open]');
    await signIn(page);
    await tab(page, 'Baseline');
    await expect(box.locator('.adm-switch')).toHaveCount(5);
    await expect(box.locator('.chip', { hasText: 'Closed' })).toHaveCount(5);
    await expect(row('p1_open')).toContainText(/65 minutes\.\s*Done by \d+ of \d+ people/);
    // Cancel changes nothing
    await row('p1_open').getByRole('button', { name: /^Open Part 1/ }).click();
    await expect(ask).toContainText(/Everybody on the Hub can start it \(\d+ people now\), not only one group\. Each person can do it once, and has 65 minutes/);
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(row('p1_open')).toContainText('Closed');
    await row('p1_open').getByRole('button', { name: /^Open Part 1/ }).click();
    await ask.getByRole('button', { name: 'Open it' }).click();
    await expect(row('p1_open').getByRole('button', { name: /^Close Part 1/ })).toBeFocused();
    await expect(box.locator('.chip', { hasText: 'Open' })).toHaveCount(1);
    await toast(page, 'Open. The Hub follows within about a minute.');
    // results while a part is open: a word of warning
    await row('results_open').getByRole('button', { name: /^Open Results/ }).click();
    await expect(ask).toContainText('Some parts are still open.');
    await ask.getByRole('button', { name: 'Cancel' }).click();

    await hub.moveServerClock(0.3); // another step than in the tests above
    const learner = await context.newPage();
    hub.page = learner;
    expect(await hub.signIn(hub.account('blClosed'))).toBe('dash');
    const parts = hub.last('me').baseline.parts;
    expect([parts.p1.open, parts.p2.open, parts.p3.open]).toEqual([true, false, false]);
    await learner.close();
    hub.page = page;

    await row('p1_open').getByRole('button', { name: /^Close Part 1/ }).click();
    await expect(ask).toContainText('Nobody new can start.');
    await ask.getByRole('button', { name: 'Close it' }).click();
    await expect(row('p1_open')).toContainText('Closed');
    await tab(page, 'History');
    await page.getByRole('button', { name: 'Baseline', exact: true }).click();
    const entries = page.locator('.adm-history > li');
    await expect(entries.nth(0)).toContainText('Part 1 · Problem solving with data: closed');
    await expect(entries.nth(1)).toContainText('Part 1 · Problem solving with data: opened');
    await expect(page.locator('.adm-history').getByRole('button')).toHaveCount(0);

    // no answer: the page does not claim anything, and Refresh shows how it is
    await tab(page, 'Baseline');
    await expect(row('p2_open')).toContainText('Closed');
    await page.route('**/admin', async (r) => { if (r.request().postDataJSON().action === 'baseline_set') { await r.fetch(); await r.abort(); } else await r.continue(); });
    await row('p2_open').getByRole('button', { name: /^Open Part 2/ }).click();
    await ask.getByRole('button', { name: 'Open it' }).click();
    await expect(ask).toContainText('The change may or may not have been saved.');
    await page.keyboard.press('Escape');
    await expect(box).toContainText('Press Refresh to see whether it was changed.');
    await box.getByRole('button', { name: 'Refresh' }).click();
    await expect(row('p2_open').locator('.chip')).toHaveText('Open');
  });

  test('people: add with a PIN shown once, change, reset, clear a lock, deactivate, undo', async ({ page, hub }) => {
    const code = `T9${String(Date.now()).slice(-6)}`; // nobody is ever deleted, so a new one each time
    await signIn(page);
    await tab(page, 'People');
    const people = area(page, 'people'), box = page.locator('dialog[open]').last();
    await people.getByRole('button', { name: 'Add a person' }).click();
    await box.getByLabel('Employee code').fill('t001');
    await box.getByLabel('Full name').fill('Fixture New Person');
    await box.getByLabel('Role area').selectOption('cs');
    await box.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(box).toContainText('already on the Roster');
    await box.getByLabel('Employee code').fill(code.toLowerCase());
    await box.getByLabel('Manager', { exact: true }).nth(0).selectOption('T010');
    await box.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(box).toContainText(`Fixture New Person (${code})`);
    await box.getByRole('button', { name: 'Add and show the PIN' }).click();
    const pin = await box.locator('.adm-pin').textContent();
    expect(pin).toMatch(/^\d{6}$/);
    await page.keyboard.press('Escape');
    await expect(box.locator('.adm-pin')).toBeVisible(); // not closed by accident
    await box.getByRole('button', { name: 'I have it, close' }).click();
    await expect(page.locator('dialog')).toHaveCount(0);
    expect(await page.content()).not.toContain(pin);
    const login = (p) => hub.callApi('login', { code, pin: p }, null);
    expect((await login(pin)).ok).toBe(true);
    const wrong = pin === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i += 1) await login(wrong);
    expect((await login(pin)).error.code).toBe('locked');

    await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page);
    await tab(page, 'People');
    await people.getByLabel('Search by name or code').fill(code);
    await expect(people.locator('.adm-person')).toHaveCount(1);
    await expect(people.locator('.adm-person')).toContainText('Locked');
    await people.locator('.adm-person').click();
    await box.getByRole('button', { name: 'Clear the lock' }).click();
    await box.getByRole('button', { name: 'Clear the lock' }).click();
    await toast(page, 'The lock is cleared.');
    await expect(box.getByRole('button', { name: 'Clear the lock' })).toHaveCount(0);
    expect((await login(pin)).ok).toBe(true);
    await box.getByRole('button', { name: 'Reset PIN' }).click();
    await box.getByRole('button', { name: 'Make a new PIN' }).click();
    const second = await box.locator('.adm-pin').textContent();
    await box.getByRole('button', { name: 'I have it, close' }).click();
    expect((await login(second)).ok).toBe(true);

    await expect(box.getByRole('button', { name: 'Check changes' })).toBeDisabled();
    await box.getByLabel('Name shown in the Hub').fill('Newcomer');
    await page.keyboard.press('Escape'); // asks first
    await box.getByRole('button', { name: 'Keep editing' }).click();
    await box.getByLabel('Active: can sign in').uncheck();
    await box.getByRole('button', { name: 'Check changes' }).click();
    await expect(box.locator('.adm-changes dt')).toHaveText(['Name shown in the Hub', 'Active']);
    await box.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('dialog')).toHaveCount(0);
    await expect(people.locator('.adm-person')).toHaveCount(0); // the list shows active people
    expect((await login(second)).ok).toBe(false);

    await tab(page, 'History');
    await page.getByRole('button', { name: 'People', exact: true }).click();
    await expect(page.locator('.adm-history > li').filter({ hasText: code }).locator('> div:first-child b')).toHaveText(['Change', 'PIN reset', 'Lock cleared', 'New person']);
    await expect(page.locator('.adm-history > li').nth(1).getByRole('button')).toHaveCount(0); // a PIN reset cannot be undone
    expect(await page.content()).not.toContain(second);
    await undoLast(page, 'People');
    expect((await login(second)).ok).toBe(true);
    await tab(page, 'People');
    await people.locator('.adm-person').click();
    await box.getByLabel('Active: can sign in').uncheck();
    await box.getByRole('button', { name: 'Check changes' }).click();
    await box.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('dialog')).toHaveCount(0);
  });

  test('when the hour is over, a second tab renews the sign-in and nothing typed is lost; a reload signs out', async ({ page, context }) => {
    await signIn(page);
    const place = area(page, 'courses').getByRole('group', { name: /^P6/ }).getByLabel('Field work until');
    const was = await place.inputValue();
    await place.fill('2028-02-03');
    let refused = 0;
    await page.route('**/admin', (r) => { if (refused) return r.continue(); refused = 1; return r.fulfill({ json: { ok: false, error: { code: 'unauthorized', message: 'expired' } } }); });
    await area(page, 'courses').getByRole('button', { name: 'Check changes' }).click();
    await expect(page.locator('dialog[open]')).toContainText('Please sign in again');
    const [second] = await Promise.all([context.waitForEvent('page'), page.locator('dialog[open]').getByRole('button', { name: 'Sign in again' }).click()]);
    await second.waitForEvent('close');
    await expect(review(page)).toContainText('Thu, 3 Feb 2028'); // the check went on by itself
    await review(page).getByRole('button', { name: 'Back' }).click();
    await expect(place).toHaveValue('2028-02-03');
    await place.fill(was);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/eyJ|owner@example/);
  });

  test('no answer: says so, keeps what was typed, and does not send a change twice', async ({ page }) => {
    await signIn(page);
    const until = area(page, 'courses').getByRole('group', { name: /^P6/ }).getByLabel('Field work until');
    await until.fill('2028-02-04');
    await area(page, 'courses').getByRole('button', { name: 'Check changes' }).click();
    let sent = 0;
    await page.route('**/admin', (r) => { sent += 1; return r.abort(); });
    await review(page).getByRole('button', { name: 'Save' }).click();
    await expect(review(page)).toContainText('may or may not have been saved');
    await expect(review(page).getByRole('button', { name: 'Save' })).toBeHidden();
    expect(sent).toBe(1);
    await page.unroute('**/admin');
    await review(page).getByRole('button', { name: 'Back' }).click();
    await expect(until).toHaveValue('2028-02-04');
    page.on('dialog', (d) => d.accept()); // "leave this page?"
  });

  for (const [name, viewport, colorScheme] of [['laptop', { width: 1280, height: 900 }, 'light'], ['iPad upright', { width: 820, height: 1180 }, 'dark'], ['small iPad', { width: 744, height: 1133 }, 'light'], ['iPad on its side', { width: 1180, height: 820 }, 'light'], ['phone', { width: 360, height: 780 }, 'dark']]) {
    test(`${name}, ${colorScheme}: nothing sticks out, readable, big enough to touch, usable with the keyboard`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme });
      await signIn(page);
      const look = async (what) => {
        await page.waitForTimeout(100);
        expect(await horizontalOverflow(page), what).toEqual([]);
        expect(await axeSerious(page), what).toEqual([]);
        const small = await page.locator('main button:visible, main input:visible, main select:visible, main summary:visible, dialog[open] button:visible, dialog[open] input:visible').evaluateAll((els) => els
          .map((e) => (e.type === 'checkbox' ? e.closest('label') : e)).filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 90)));
        expect(small, `${what}: too small to touch`).toEqual([]);
      };
      await area(page, 'courses').getByRole('group', { name: /^P6/ }).getByLabel('Field work until').fill('2028-02-05');
      await area(page, 'sessions').locator('summary').first().click();
      await look('Dates');
      await area(page, 'courses').getByRole('button', { name: 'Check changes' }).click();
      await expect(review(page)).toBeVisible();
      await look('Check');
      await review(page).getByRole('button', { name: 'Back' }).click();
      await discard(page, 'courses');
      await page.getByRole('tab', { name: 'Dates' }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('tab', { name: 'Readings' })).toBeFocused();
      await area(page, 'weeks').locator('.adm-gen > summary').click();
      await area(page, 'weeks').locator('.adm-gen').getByLabel(/^P1/).check();
      await weekFold(page, 'Week 1', 'C1').locator('summary').click();
      await area(page, 'weeks').getByRole('button', { name: 'Add a reading' }).click();
      await look('Readings');
      await discard(page, 'weeks');
      await tab(page, 'People');
      await look('People');
      await page.locator('.adm-person[data-code="T010"]').click();
      await look('A person');
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog')).toHaveCount(0);
      await tab(page, 'Baseline');
      await expect(area(page, 'baseline').locator('.adm-switch')).toHaveCount(5);
      await look('Baseline');
      await area(page, 'baseline').locator('.adm-switch button').first().click();
      await look('Open or close');
      await page.keyboard.press('Escape');
      await tab(page, 'Excel');
      await page.locator('#x-file').setInputFiles({ name: 'x.xlsx', mimeType: XLSX, buffer: Buffer.from('no Excel file') });
      await page.getByRole('button', { name: 'Check the file' }).click();
      await expect(area(page, 'excel')).toContainText('This is not an Excel file');
      for (const x of await area(page, 'excel').locator('details > summary').all()) await x.click();
      await look('Excel');
      await tab(page, 'History');
      await expect(page.locator('main [role="status"]')).toHaveCount(0);
      await look('History');
    });
  }
});
