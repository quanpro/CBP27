// Weekly exercises on the course page (specs/19 F33): one card per week from the Sheet's Weeks tab (dev
// server and demo: invented weeks), links that open in a new tab, the answer key only once released, and
// the person's own record. The work itself goes to Microsoft Forms: nothing is uploaded to the Hub.
import { readFileSync } from 'node:fs';
import { test, expect } from './helpers/hub.mjs';
import { waitReady } from './helpers/pages.mjs';
import { expectFullyTranslated, horizontalOverflow, axeSerious } from './helpers/inspect.mjs';

const CATALOG = JSON.parse(readFileSync(new URL('../../docs/data/courses.json', import.meta.url), 'utf8'));
const course = (c) => CATALOG.courses.find((x) => x.code === c);
const SEC = 'section[aria-labelledby="weeks-title"]';
const card = (page, n) => page.locator(`${SEC} .wk[data-week="${n}"]`);
const open = async (c) => { if (await c.getAttribute('open') === null) await c.locator('summary').click(); };

async function openCourse(hub, code = 'A2', who = 'shell') {
  expect(await hub.signIn(hub.account(who))).toBe('dash');
  const me = { ...hub.last('me') };
  me.weeks = me.weeks.filter((w) => w.courses.some((c) => ['A2', 'A3'].includes(c))); // other courses have weeks of their own
  await hub.goto(`course.html?c=${code}`);
  await waitReady(hub.page, '#weeks-title');
  return me;
}

test('the catalog: 16 + 10 episodes over ten weeks', () => {
  const by = (c) => course(c).episodes.map((e) => [e.ep, e.week]);
  expect(by('A2')).toEqual(Array.from({ length: 16 }, (_, i) => [i + 1, Math.floor(i / 2) + 1]));
  expect(by('A3')).toEqual(Array.from({ length: 10 }, (_, i) => [i + 1, i + 1]));
  for (const c of ['A2', 'A3']) for (const e of course(c).episodes) expect(e.title_en && e.title_vi && e.title_vi !== e.title_en).toBeTruthy();
});

test.describe('Weekly exercises', () => {
  test('current week first, its episodes, dates and safe links; no link before a week opens, no key before its release', async ({ page, hub }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const me = await openCourse(hub);
    expect(me.weeks.map((w) => [w.week, w.open])).toEqual([[1, true], [2, true], [3, true], [4, false]]);
    const cards = page.locator(`${SEC} .wk`);
    expect(await cards.evaluateAll((els) => els.map((e) => e.dataset.week))).toEqual(['3', '1', '2', '4']);
    await expect(card(page, 3)).toHaveAttribute('open', '');
    await expect(card(page, 1)).not.toHaveAttribute('open', '');
    await expect(card(page, 3).locator('.wk-no')).toContainText('This week');
    // titles and the week's episodes of both courses
    const LAB = { think: 'Think lab', build: 'Build lab', ai: 'AI lab' };
    expect(me.weeks.map((w) => w.labs.length)).toEqual([3, 1, 3, 3]);
    for (const w of me.weeks) {
      await expect(card(page, w.week).locator('.wk-labs dd')).toHaveText(w.labs.map((l) => LAB[l]).join(' · '));
      await expect(card(page, w.week).locator('.wk-title')).toHaveText(w.title_en);
      await open(card(page, w.week));
      const eps = w.courses.flatMap((c) => course(c).episodes.filter((e) => e.week === w.week).map((e) => `Ep ${e.ep} · ${e.title_en}`));
      await expect(card(page, w.week).locator('.wk-eps .link-btn')).toHaveText(eps);
      // exactly the links the server sent
      const hrefs = await card(page, w.week).locator('.wk-links a').evaluateAll((as) => as.map((a) => [a.getAttribute('href'), a.target, a.rel]));
      expect(hrefs).toEqual([w.pack_url, w.submit_url, w.key_url].filter(Boolean).map((u) => [u, '_blank', 'noopener noreferrer']));
    }
    expect(me.weeks[0].key_url).toMatch(/^https:/);
    await expect(card(page, 1).getByRole('link', { name: /Answer key/ })).toBeVisible();
    expect(me.weeks[2].key_url).toBe('');
    await expect(card(page, 3).getByRole('link', { name: /Answer key/ })).toHaveCount(0);
    // a week that is not open: dates only, nothing to press
    expect([me.weeks[3].pack_url, me.weeks[3].submit_url, me.weeks[3].key_url]).toEqual(['', '', '']);
    await expect(card(page, 4).locator('.wk-links, .wk-mark')).toHaveCount(0);
    await expect(card(page, 4)).toContainText('The pack and the submission form open on');
    // other courses have no section; the packs are not fetched
    await hub.goto('course.html?c=P1');
    await waitReady(page, '#course-title');
    await expect(page.locator(SEC)).toBeHidden();
    expect(hub.requests.filter((u) => /sharepoint|forms\.|example\.com/.test(u))).toEqual([]);
  });

  test('record a week: both numbers needed, saved, shown after a reload, then updated', async ({ page, hub }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openCourse(hub, 'A3', 'resume');
    const c = card(page, 3);
    await c.getByRole('button', { name: 'I have submitted: record it here' }).click();
    const boss = c.getByRole('group', { name: 'Boss simulator score' });
    const labs = c.getByRole('group', { name: 'Labs done' });
    await expect(boss.getByRole('radio').first()).toBeFocused();
    await boss.getByRole('radio', { name: '2' }).check();
    await c.getByRole('button', { name: 'Save' }).click();
    await expect(c.getByRole('alert')).toHaveText('Choose a number for both lines.');
    expect(hub.payloads('exercise_done')).toHaveLength(0);
    await expect(boss.getByRole('radio', { name: '2' })).toBeChecked();
    // the choice survives a language switch
    await hub.setLang('vi');
    await expect(c.locator('input[name="wk3-boss"][value="2"]')).toBeChecked();
    await hub.setLang('en');
    await labs.getByRole('radio', { name: '3' }).check();
    await c.getByRole('button', { name: 'Save' }).click();
    await expect(c.locator('.wk-chip')).toContainText('Submitted ✓');
    const res = hub.last('exercise_done');
    expect(res.week).toBe(3);
    expect([res.done.boss_score, res.done.ticks]).toEqual([2, 3]);
    await expect(c.locator('.wk-done')).toContainText('boss simulator 2 of 3 · labs 3 of 3');
    await page.reload();
    await waitReady(page, '#weeks-title');
    await expect(c.locator('.wk-chip')).toContainText('Submitted ✓');
    await c.getByRole('button', { name: 'Update' }).click();
    await expect(boss.getByRole('radio', { name: '2' })).toBeChecked();
    await boss.getByRole('radio', { name: '0' }).check();
    await c.getByRole('button', { name: 'Save' }).click();
    await expect(c.locator('.wk-done')).toContainText('boss simulator 0 of 3');
    // the same record on the other course of the week
    await hub.goto('course.html?c=A2');
    await waitReady(page, '#weeks-title');
    await expect(card(page, 3).locator('.wk-chip')).toContainText('Submitted ✓');
    // the server refuses what the page does not offer
    expect((await hub.callApi('exercise_done', { week: 4, boss_score: 1, ticks: 1 })).error.code).toBe('not_open');
    expect((await hub.callApi('exercise_done', { week: 3, boss_score: 4, ticks: 1 })).error.code).toBe('bad_request');
    expect((await hub.callApi('exercise_done', { week: 9, boss_score: 1, ticks: 1 })).error.code).toBe('not_found');
  });

  test('"Submit my work" opens the form in a new tab without a way back, and the record opens here', async ({ page, hub }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const me = await openCourse(hub, 'A2', 'resume');
    const url = me.weeks[1].submit_url;
    await page.context().route(url, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>form</title>' }));
    await open(card(page, 2));
    const [tab] = await Promise.all([page.context().waitForEvent('page'), card(page, 2).getByRole('link', { name: /Submit my work/ }).click()]);
    await tab.waitForLoadState();
    expect(tab.url()).toBe(url);
    expect(await tab.evaluate(() => [window.opener === null, document.referrer])).toEqual([true, '']);
    await tab.close();
    const form = card(page, 2).getByRole('form', { name: 'Record week 2' });
    await expect(form).toBeVisible();
    // a week with one lab and no boss simulator: one question, up to 1, and the server holds to it
    const n = (name) => form.getByRole('group', { name }).getByRole('radio');
    expect(me.weeks.map((w) => w.boss)).toEqual([true, false, true, true]);
    await expect(form.getByRole('group')).toHaveCount(1);
    await expect(n('Labs done')).toHaveCount(2);
    await expect(form).toContainText('This week has one lab: AI lab.');
    expect((await hub.callApi('exercise_done', { week: 2, boss_score: 1, ticks: 2 })).error.code).toBe('bad_request');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByRole('alert')).toHaveText('Choose a number first.');
    await expect(n('Labs done').first()).toBeFocused();
    await n('Labs done').nth(1).check();
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(card(page, 2).locator('.wk-done')).toContainText('labs 1 of 1');
    await expect(card(page, 2).locator('.wk-done')).not.toContainText('boss');
    expect(hub.last('exercise_done').done.boss_score).toBe(null);
    hub.requests = hub.requests.filter((u) => u !== url && !u.startsWith(new URL('/favicon.ico', url).href)); // the one link this test followed
  });

  test('a failed save keeps the choices and says so', async ({ page, hub }) => {
    test.skip(!hub.isReal, 'the answer of the API is replaced');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openCourse(hub);
    const c = card(page, 3);
    await c.locator('.wk-mark').click();
    await c.locator('input[name="wk3-boss"][value="1"]').check();
    await c.locator('input[name="wk3-ticks"][value="2"]').check();
    await page.route('**/api', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, server_now: new Date().toISOString(), error: { code: 'not_open', message: 'x' } }) }));
    await c.getByRole('button', { name: 'Save' }).click();
    await expect(c.getByRole('alert')).toContainText("Couldn't save that.");
    await expect(c.locator('input[name="wk3-ticks"][value="2"]')).toBeChecked();
    await page.unroute('**/api');
  });

  test('readings of an open week, in order, in a new tab; a week that is not open shows none', async ({ page, hub }) => {
    test.skip(!hub.isMock, 'the old backend has no readings; the way from the admin page to this list is in admin.spec');
    const me = await openCourse(hub);
    expect(me.weeks.map((w) => w.readings.length)).toEqual([0, 0, 2, 0]); // week 4 has one, but the server does not say so
    const links = card(page, 3).locator('.wk-read a');
    expect(await links.evaluateAll((as) => as.map((a) => [a.querySelector('.doc-title').textContent, a.getAttribute('href'), a.target, a.rel])))
      .toEqual(me.weeks[2].readings.map((r) => [r.title_en, r.url, '_blank', 'noopener noreferrer']));
    await expect(card(page, 3).getByRole('list', { name: 'Read this week' })).toBeVisible();
    await open(card(page, 1)); await open(card(page, 4));
    await expect(card(page, 1).locator('.wk-read')).toHaveCount(0);
    await expect(card(page, 4).locator('.wk-read')).toHaveCount(0);
    expect(await page.content()).not.toContain('Not open yet');
    await hub.setLang('vi');
    await expect(links.first().locator('.doc-title')).toHaveText(me.weeks[2].readings[0].title_vi);
  });

  test('links and text from the Sheet are checked in the browser too', async ({ page, hub }) => {
    test.skip(!hub.isReal, 'the kept `me` is rewritten in the tab (live mode only)');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openCourse(hub);
    await page.evaluate(() => {
      const c = JSON.parse(sessionStorage.getItem('hub.me'));
      c.data.weeks = [{ ...c.data.weeks[2], title_en: '<img src=x onerror="window.__x=1">Week', note_en: '<script>window.__x=2</script>',
        pack_url: 'javascript:window.__x=3', submit_url: 'http://forms.office.com/r/x', key_url: 'data:text/html,x',
        readings: [{ title_en: 'Bad', title_vi: 'Bad', url: 'javascript:window.__x=4' }, { title_en: '<img src=x onerror="window.__x=5">Read', title_vi: '', url: 'https://fixture.sharepoint.com/r' }] }];
      sessionStorage.setItem('hub.me', JSON.stringify(c));
    });
    await page.route('**/api', () => new Promise(() => {})); // the fresh `me` never arrives
    await hub.goto('course.html?c=A2');
    await expect(page.locator(`${SEC} .wk-title`)).toHaveText('<img src=x onerror="window.__x=1">Week');
    await expect(page.locator(`${SEC} .wk-links a, ${SEC} img, ${SEC} script`)).toHaveCount(0);
    await expect(page.locator(`${SEC} .wk-read a`)).toHaveCount(1);
    await expect(page.locator(`${SEC} .wk-read .doc-title`)).toHaveText('<img src=x onerror="window.__x=5">Read');
    await expect(page.locator(SEC)).toContainText('The pack link is coming soon.');
    expect(await page.evaluate(() => window.__x)).toBeUndefined();
    await page.unroute('**/api');
  });

  for (const theme of ['light', 'dark']) {
    test(`360 px and 1280 px, EN and VI, ${theme}: no sideways scroll, readable, fully translated`, async ({ page, hub }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openCourse(hub);
      await hub.setTheme(theme);
      for (const n of [1, 2, 4]) await open(card(page, n));
      await card(page, 2).locator('.wk-mark').click();
      await waitReady(page, '#weeks-title'); // colour transitions finish first
      expect(await axeSerious(page)).toEqual([]);
      if (theme === 'light') await expectFullyTranslated(hub, 'weekly exercises');
      await page.setViewportSize({ width: 360, height: 780 });
      for (const lang of ['vi', 'en']) {
        await hub.setLang(lang);
        expect(await horizontalOverflow(page), lang).toEqual([]);
      }
      const small = await page.locator(`${SEC} a, ${SEC} button, ${SEC} .wk-opts label, ${SEC} summary`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent));
      expect(small, 'tap targets of 44 px').toEqual([]);
      expect(await axeSerious(page)).toEqual([]);
    });
  }

  test('a course with weeks of its own: its own numbers and dates, nothing to hand in', async ({ page, hub }) => {
    test.skip(!hub.isMock, 'the old backend has one list of weeks; the new one is tested from the admin page in admin.spec');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openCourse(hub, 'C1');
    await expect(page.locator('#weeks-title')).toHaveText('Week by week');
    await expect(page.locator(`${SEC} .wk`)).toHaveCount(2);
    await expect(card(page, 1)).toHaveAttribute('open', '');
    await expect(card(page, 1).locator('.wk-chip')).toHaveText('Open');
    await expect(card(page, 1).locator('.wk-read a')).toHaveCount(1);
    await open(card(page, 2));
    await expect(card(page, 2).locator('.wk-chip')).toContainText('Opens');
    await expect(card(page, 2)).toContainText('This week opens on');
    await expect(page.locator(`${SEC} .wk-links, ${SEC} .wk-rec, ${SEC} .wk-mark, ${SEC} .wk-labs`)).toHaveCount(0);
    expect(await page.content()).not.toContain('Opens later (demo)');
    // the server: which course is needed when two have this week, and there is nothing to record
    const code = async (p) => (await hub.callApi('exercise_done', { boss_score: 1, ticks: 1, ...p })).error?.code;
    expect([await code({ week: 1 }), await code({ week: 1, course: 'C1' }), await code({ week: 1, course: 'P1' }), await code({ week: 1, course: 'A2' })]).toEqual(['bad_request', 'bad_request', 'not_found', undefined]);
    await expectFullyTranslated(hub, 'weeks of a course');
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await horizontalOverflow(page)).toEqual([]);
    expect(await axeSerious(page)).toEqual([]);
  });

  test('nothing about weeks before the own PIN and the privacy notice', async ({ hub }) => {
    test.skip(!hub.isMock, 'the backend rule is covered in backend/tests/api.test.js');
    await hub.signIn(hub.account('onboarding'), { consent: false });
    expect((await hub.callApi('me')).weeks).toEqual([]);
    expect((await hub.callApi('exercise_done', { week: 1, boss_score: 1, ticks: 1 })).error.code).toMatch(/pin_change_required|consent_required/);
  });
});
