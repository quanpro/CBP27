// Process library (library.html, specs/19 F32): the official document links of each process, from the
// Sheet's Processes tab (dev server: invented fixtures; demo: invented examples). Only processes with a
// usable link are shown; links are https, open in a new tab and never carry the Hub as referrer.
import { test, expect } from './helpers/hub.mjs';
import { waitReady } from './helpers/pages.mjs';
import { expectFullyTranslated, horizontalOverflow } from './helpers/inspect.mjs';

async function openLibrary(hub, who = 'shell') {
  expect(await hub.signIn(hub.account(who))).toBe('dash');
  const me = hub.last('me');
  await hub.goto('library.html');
  await waitReady(hub.page, '#lib-results .lib-card');
  return me;
}
const procs = (me) => me.library.flatMap((g) => g.processes);

test.describe('Process library', () => {
  test('every linked process by group, with owner, courses, priority and safe links that open in a new tab', async ({ page, hub }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const me = await openLibrary(hub);
    expect(me.profile.library).toBe(procs(me).length);
    expect(me.library.length).toBeGreaterThan(1);
    await expect(page.locator('.lib-group-h > span:first-child')).toHaveText(me.library.map((g) => g.name_en));
    await expect(page.locator('.lib-card h3')).toHaveText(procs(me).map((p) => p.name_en));
    const nDocs = procs(me).reduce((n, p) => n + p.docs.length, 0);
    await expect(page.locator('.lib-count')).toHaveText(`${procs(me).length} processes · ${nDocs} documents`);
    const links = page.locator('.lib-card .doc-link');
    await expect(links).toHaveCount(nDocs);
    for (const a of await links.all()) {
      expect(await a.getAttribute('href')).toMatch(/^https:\/\//);
      expect(await a.getAttribute('target')).toBe('_blank');
      expect(await a.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(procs(me).flatMap((p) => p.docs.map((d) => d.url)));
    // first process: owner, course chip to its course page, priority badge, titled documents with the review date
    const p0 = procs(me)[0];
    const card = page.locator('.lib-card').first();
    await expect(card.locator('.lib-meta')).toContainText(p0.owner);
    await expect(card.locator('.lib-course').first()).toHaveAttribute('href', `course.html?c=${p0.courses[0]}`);
    await expect(card.locator('.chip')).toHaveText(p0.priority_label || 'Priority');
    await expect(card.locator('.doc-title').first()).toHaveText(p0.docs[0].title_en);
    await expect(card.locator('.doc-rev').first()).toContainText('Reviewed');
    // a document without a title gets a plain name
    const untitled = procs(me).find((p) => p.docs.length === 1 && !p.docs[0].title_en);
    await expect(page.locator('.lib-card', { hasText: untitled.name_en }).locator('.doc-title')).toHaveText('Official document');
    // the menu has the library, and it is the current page
    await expect(page.locator('.nav-primary a[href="library.html"]')).toHaveAttribute('aria-current', 'page');
    // the page asks no site but the Hub itself (links are not followed or prefetched)
    expect(hub.requests.filter((u) => /sharepoint|1drv|example\.com/.test(u))).toEqual([]);
  });

  test('search (also without accents), group filter, priority filter and the empty result', async ({ page, hub }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const me = await openLibrary(hub);
    const all = procs(me);
    const target = all[1];
    const word = target.name_en.split(' ').find((w) => w.length > 4 && all.filter((p) => p.name_en.includes(w)).length === 1) || target.name_en;
    await page.locator('#lib-q').fill(word.toUpperCase());
    await expect(page.locator('.lib-card h3')).toHaveText([target.name_en]);
    await expect(page.locator('#lib-q')).toBeFocused();
    await page.locator('#lib-q').fill('zzz-nothing');
    await expect(page.locator('.lib-card')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'No process matches' })).toBeVisible();
    await page.getByRole('button', { name: 'Show all' }).click();
    await expect(page.locator('.lib-card')).toHaveCount(all.length);
    // group pill
    const g = me.library[1];
    await page.locator('.lib-pills .lib-pill', { hasText: g.name_en }).click();
    await expect(page.locator('.lib-card h3')).toHaveText(g.processes.map((p) => p.name_en));
    await expect(page.locator('.lib-pills .lib-pill', { hasText: g.name_en })).toHaveAttribute('aria-pressed', 'true');
    await page.locator('.lib-pills .lib-pill').first().click();
    // priority only
    await page.locator('.lib-pill-prio').click();
    await expect(page.locator('.lib-card h3')).toHaveText(all.filter((p) => p.priority).map((p) => p.name_en));
    await page.locator('.lib-pill-prio').click();
    // Vietnamese: names switch, and a search without accents finds the accented name
    await hub.setLang('vi');
    await expect(page.locator('.lib-card h3').first()).toHaveText(all[0].name_vi);
    const vi = all.find((p) => p.name_vi !== p.name_en && /[^\x00-\x7f]/.test(p.name_vi));
    const plain = vi.name_vi.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
    await page.locator('#lib-q').fill(plain);
    await expect(page.locator('.lib-card h3')).toContainText([vi.name_vi]);
    await hub.setLang('en');
  });

  test('a course page lists the documents of its processes and links to the library', async ({ page, hub }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    expect(await hub.signIn(hub.account('shell'))).toBe('dash');
    const me = hub.last('me');
    const withCourse = procs(me).find((p) => p.courses.length);
    const code = withCourse.courses[0];
    const mine = procs(me).filter((p) => p.courses.includes(code));
    await hub.goto(`course.html?c=${code}`);
    await waitReady(page, '#course-title');
    const sec = page.locator('section[aria-labelledby="docs-title"]');
    await expect(sec).toBeVisible();
    await expect(sec.locator('.docs-proc > span:first-child')).toHaveText(mine.map((p) => p.name_en));
    await expect(sec.locator('.doc-link')).toHaveCount(mine.reduce((n, p) => n + p.docs.length, 0));
    await expect(sec.locator('a[href="library.html"]')).toBeVisible();
    // a course with no tagged process has no such section
    const none = me.courses.map((c) => c.code).find((c) => !procs(me).some((p) => p.courses.includes(c)));
    await hub.goto(`course.html?c=${none}`);
    await waitReady(page, '#course-title');
    await expect(page.locator('section[aria-labelledby="docs-title"]')).toBeHidden();
  });

  test('phone: the tab bar keeps five tabs with the library, no sideways scroll, VI complete', async ({ page, hub }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await openLibrary(hub);
    await expect(page.locator('.tabbar a')).toHaveCount(5);
    await expect(page.locator('.tabbar a[href="library.html"]')).toHaveAttribute('aria-current', 'page');
    expect(await horizontalOverflow(page)).toEqual([]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectFullyTranslated(hub, 'library');
  });

  test('a judge with six other menu items finds the library in the user menu on a phone', async ({ page, hub }) => {
    test.skip(!hub.isMock, 'the demo manager is also a panel judge');
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await hub.signIn(hub.account('manager'))).toBe('dash');
    await expect(page.locator('.tabbar a')).toHaveCount(5);
    await expect(page.locator('.tabbar a[href="library.html"]')).toHaveCount(0);
    await page.locator('.user-btn').click();
    await expect(page.getByRole('menuitem', { name: 'Process library' })).toBeVisible();
  });

  test('links from the Sheet are checked in the browser too: only https is drawn, text stays text', async ({ page, hub }) => {
    test.skip(!hub.isReal, 'the kept `me` is rewritten in the tab (live mode only)');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openLibrary(hub);
    await page.evaluate(() => {
      const c = JSON.parse(sessionStorage.getItem('hub.me'));
      c.data.library = [{ name_en: '<img src=x onerror="window.__x=1">Group', name_vi: 'G', processes: [
        { name_en: 'Good <b>one</b>', name_vi: 'Good', owner: '<script>window.__x=2</script>', priority: true, priority_label: '', courses: [], docs: [
          { title_en: 'ok', title_vi: 'ok', url: 'https://fixture.sharepoint.com/ok', reviewed: '' },
          { title_en: 'js', title_vi: 'js', url: 'javascript:window.__x=3', reviewed: '' },
          { title_en: 'http', title_vi: 'http', url: 'http://fixture.sharepoint.com/plain', reviewed: '' },
          { title_en: 'quote', title_vi: 'quote', url: 'https://fixture.sharepoint.com/"onclick="window.__x=4', reviewed: '' }] },
        { name_en: 'Only bad links', name_vi: 'x', owner: '', priority: false, priority_label: '', courses: [], docs: [{ title_en: 'd', title_vi: 'd', url: 'data:text/html,<script>1</script>', reviewed: '' }] }] }];
      sessionStorage.setItem('hub.me', JSON.stringify(c));
    });
    await page.route('**/api', (route) => new Promise(() => { void route; })); // the fresh `me` never arrives: the page keeps the rewritten copy
    await hub.goto('library.html');
    await expect(page.locator('.lib-card')).toHaveCount(1);
    await expect(page.locator('.lib-card h3')).toHaveText('Good <b>one</b>');
    await expect(page.locator('.lib-card .doc-link')).toHaveCount(1);
    await expect(page.locator('.lib-card .doc-link')).toHaveAttribute('href', 'https://fixture.sharepoint.com/ok');
    await expect(page.locator('.lib-group-h img, .lib-card b, .lib-card script')).toHaveCount(0);
    expect(await page.evaluate(() => window.__x)).toBeUndefined();
    await page.unroute('**/api');
  });
});
