// Charts in exhibits (specs/19 F35): the admin preview shows every chart type at 360 and 1280 px, light
// and dark, EN and VI; the Part 1 demo shows them beside the questions; the numbers behind a chart; a
// block that cannot be drawn; the preview is for admins only and carries no question or key.
// Real accounts: T050 (admin) previews, T005 is refused.
import { test, expect } from './helpers/hub.mjs';
import { axeSerious, enText, expectFullyTranslated, horizontalOverflow } from './helpers/inspect.mjs';

const TYPES = ['bar', 'combo', 'hbar', 'line', 'pareto', 'scatter', 'stacked', 'waterfall'];
const svgs = (page) => page.locator('svg.ch-svg[role="img"]');
const typesOn = (page) => page.evaluate(() => [...new Set([...document.querySelectorAll('.ch[data-type]')].map((c) => c.dataset.type))].sort());

/** What is wrong with the drawings on the page: empty, wider than their box, text cut off or too small, NaN. */
const drawingProblems = (page) => page.evaluate(() => {
  const out = [];
  document.querySelectorAll('.ch[data-type]').forEach((c) => {
    const svg = c.querySelector('svg.ch-svg'); const name = c.dataset.type;
    if (!svg) { out.push(`${name}: not drawn`); return; }
    const box = svg.getBoundingClientRect(); const card = c.getBoundingClientRect();
    if (box.width < 180 || box.right > card.right + 0.5) out.push(`${name}: ${Math.round(box.width)} px in a card of ${Math.round(card.width)}`);
    if (!svg.querySelector('.ch-bar, .ch-line, .ch-dot')) out.push(`${name}: no marks`);
    if (/NaN|undefined|Infinity/.test(svg.outerHTML)) out.push(`${name}: a bad number in the drawing`);
    svg.querySelectorAll('text').forEach((t) => {
      const b = t.getBoundingClientRect();
      if (b.left < card.left || b.right > card.right || b.top < box.top - 2 || b.bottom > box.bottom + 2) out.push(`${name}: "${t.textContent}" is cut off`);
      if (parseFloat(getComputedStyle(t).fontSize) < 11) out.push(`${name}: "${t.textContent}" is too small`);
    });
    // number labels never print over each other
    const labels = [...svg.querySelectorAll('.ch-val')].map((t) => ({ s: t.textContent, b: t.getBoundingClientRect() }));
    labels.forEach((x, i) => labels.slice(i + 1).forEach((y) => {
      const w = Math.min(x.b.right, y.b.right) - Math.max(x.b.left, y.b.left); const h = Math.min(x.b.bottom, y.b.bottom) - Math.max(x.b.top, y.b.top);
      if (w > 2 && h > 5) out.push(`${name}: "${x.s}" and "${y.s}" overlap`);
    }));
  });
  return out;
});

async function openPreview(hub, query = '') {
  expect(await hub.signIn(hub.account('admin'))).toBe('dash');
  await hub.goto(`baseline.html?preview=1${query}`);
  await expect(svgs(hub.page).first()).toBeVisible();
}

for (const width of [360, 1280]) {
  for (const theme of ['light', 'dark']) {
    test(`preview: every chart type, EN and VI · ${width}px · ${theme}`, async ({ page, hub }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: width < 600 ? 780 : 900 });
      await openPreview(hub);
      await hub.setTheme(theme);
      expect(await typesOn(page)).toEqual(TYPES);
      expect(await page.locator('.pv-problems, .ch-fail').count(), 'every demo and fixture chart passes the validator').toBe(0);
      await expect(page.locator(width < 960 ? 'details.bl2-ex-panel' : 'aside.bl2-ex-panel.is-sticky').first()).toBeVisible(); // the panel of the sitting
      for (const lang of ['en', 'vi']) {
        if (lang === 'vi') await hub.setLang('vi');
        await expect(svgs(page).first()).toHaveAttribute('aria-label', lang === 'vi' ? /Biểu đồ/ : /chart/);
        expect(await drawingProblems(page), lang).toEqual([]);
        expect(await horizontalOverflow(page), lang).toEqual([]);
        expect(await axeSerious(page), lang).toEqual([]);
      }
      await hub.setLang('en');
      await expectFullyTranslated(hub, 'exhibit preview');
    });
  }
}

test('preview: 320 px still reads, and a chart is drawn again when its box changes', async ({ page, hub }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPreview(hub);
  const bar = page.locator('.ch[data-type="bar"] svg.ch-svg').first();
  const wide = Number(await bar.getAttribute('width'));
  await page.locator('[data-fk="pv-phone"]').click(); // the phone layout on a laptop
  await expect(page.locator('.pv-phone details.bl2-ex-panel').first()).toBeVisible();
  await expect.poll(async () => Number(await bar.getAttribute('width'))).toBeLessThan(wide);
  expect(await drawingProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 700 });
  await expect.poll(async () => Number(await bar.getAttribute('width'))).toBeLessThan(270);
  expect(await drawingProblems(page)).toEqual([]);
  expect(await horizontalOverflow(page)).toEqual([]);
});

test('preview: only for admins; exhibits only, the ids asked for, unknown ones named', async ({ page, hub }) => {
  const [first, second] = hub.isMock ? ['MOCK-BL-G-LINE', 'MOCK-BL-EX1'] : ['MOCK-EX-CHART-line', 'MOCK-EX-B-C1-T1'];
  await openPreview(hub, `&ids=${first};${second};NOT-THERE`);
  await expect(page.locator('.pv-id')).toHaveText([first, second]);
  await expect(page.locator('.callout.warn')).toContainText('NOT-THERE');
  const res = hub.last('exhibit_preview');
  expect(Object.keys(res).sort()).toEqual(['exhibits', 'missing', 'ok', 'server_now']);
  for (const e of res.exhibits) expect(Object.keys(e).sort()).toEqual(['form', 'id', 'md_en', 'md_vi', 'part', 'title_en', 'title_vi']);
  expect(hub.payloads('start'), 'no sitting starts').toHaveLength(0);
  // a learner is refused by the server, and the page says so
  await page.evaluate(() => sessionStorage.clear());
  expect(await hub.signIn(hub.account('security'))).toBe('dash');
  await hub.goto('baseline.html?preview=1');
  await expect(page.locator('h1')).toHaveText(enText('preview.forbidden_title'));
  const no = await hub.callApi('exhibit_preview');
  expect(no.ok).toBe(false); expect(no.error.code).toBe('forbidden'); expect(no.exhibits).toBeUndefined();
});

test('Part 1 demo: every chart type beside the questions, numbers stay open, language switches the format', async ({ page, hub }) => {
  test.skip(hub.isReal, 'the gallery belongs to the demo; the real flow is in baseline.spec');
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(await hub.signIn(hub.account('baseline'))).toBe('dash');
  await hub.goto('baseline.html?part=1');
  await page.locator('[data-fk="begin"]').click();
  await page.locator('dialog.modal[open] .btn-primary').click();
  await expect(svgs(page).first()).toBeVisible();
  // the numbers: always on the page, behind a button
  const toggle = page.locator('.ch-toggle').first();
  const numbers = page.locator('.ch-numbers').first();
  await expect(toggle).toHaveText('Show the numbers'); await expect(numbers).toBeHidden();
  await expect(numbers.locator('td').first()).toHaveText('1,200');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true'); await expect(numbers).toBeVisible();
  await expect(svgs(page).first().locator('.ch-val').first()).toHaveText('1,200');
  await hub.setLang('vi');
  await expect(page.locator('.ch-toggle').first()).toHaveText('Ẩn số liệu');
  await expect(page.locator('.ch-numbers').first().locator('td').first()).toHaveText('1.200');
  await expect(svgs(page).first().locator('.ch-val').first()).toHaveText('1.200');
  await hub.setLang('en');
  await expectFullyTranslated(hub, 'Part 1 question with charts');
  await hub.setLang('en');
  // through the six case questions
  const seen = new Set();
  for (let i = 0; i < 6; i += 1) {
    await expect(svgs(page).first()).toBeVisible();
    (await typesOn(page)).forEach((x) => seen.add(x));
    expect(await drawingProblems(page), `question ${i + 1}`).toEqual([]);
    if (i === 1) await expect(page.locator('.ch-numbers').first(), 'the same exhibit on the next question keeps its numbers open').toBeVisible();
    if (i < 5) await page.locator('[data-fk="nav-next"]').click();
  }
  expect([...seen].sort()).toEqual(TYPES);
});

test('a block that cannot be drawn, text from the Sheet, the sheet look of ordinary tables', async ({ page, hub }) => {
  await hub.goto('index.html');
  await expect(page.locator('#login-code')).toBeVisible();
  const r = await page.evaluate(async () => {
    const { mdView } = await import('./js/md.js');
    const show = (md) => { const el = mdView(md, { caption: 'T' }); document.querySelector('#app').replaceChildren(el); return el; };
    const chart = (options, rows) => ['```chart', ...options, ...rows, '```'].join('\n');
    const rows = ['| <b>Name</b> | Value |', '|---|---|', '| <img src=x onerror=window.pwned=1> | 5 |', '| B | 7 |'];
    const frame = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 50)));
    const out = {};
    out.failed = show(`Before\n${chart(['type: pie'], ['| A | V |', '|---|---|', '| x | 1,200 |'])}\nAfter`).innerText;
    out.failedTables = document.querySelectorAll('.ch-fail table').length;
    const el = show(chart(['type: bar', 'unit: <i>u</i>', 'table: hidden'], rows)); await frame();
    out.injected = el.querySelectorAll('img, b, i:not(.ch-tip-key)').length + (window.pwned ? 1 : 0);
    out.label = el.querySelector('svg').getAttribute('aria-label');
    out.hidden = { sr: el.querySelector('.ch-numbers').classList.contains('sr-only'), cells: el.querySelectorAll('td').length, tab: el.querySelectorAll('[tabindex]').length, btn: el.querySelectorAll('button').length };
    out.shown = show(chart(['type: bar', 'table: show'], rows)).querySelector('.ch-numbers').hidden;
    show('| SKU | Gap |\n|---|---|\n| A | -40 |\n| B | ==12== |\n| Tổng | -28 |\n\na == b, 5 - 3');
    out.neg = [...document.querySelectorAll('td.neg')].map((x) => x.textContent);
    out.mark = [...document.querySelectorAll('td.is-hl mark')].map((x) => x.textContent);
    out.total = document.querySelector('tr.is-total').innerText.replace(/\s+/g, ' ').trim();
    out.weight = Number(getComputedStyle(document.querySelector('tr.is-total td')).fontWeight);
    out.text = document.querySelector('.md > p').textContent;
    return out;
  });
  expect(r.failed).toContain('This chart could not be drawn.');
  expect(r.failed).toContain('1,200'); expect(r.failed).toMatch(/^Before[\s\S]*After$/);
  expect(r.failed, 'never the raw block').not.toMatch(/```|type:|\|/);
  expect(r.failedTables).toBe(1);
  expect(r.injected).toBe(0); expect(r.label).toContain('<img src=x');
  expect(r.hidden).toEqual({ sr: true, cells: 2, tab: 0, btn: 0 });
  expect(r.shown).toBe(false);
  expect(r.neg).toEqual(['-40', '-28']); expect(r.mark).toEqual(['12']);
  expect(r.total).toBe('Tổng -28'); expect(r.weight).toBeGreaterThanOrEqual(700); expect(r.text).toBe('a == b, 5 - 3');
});
