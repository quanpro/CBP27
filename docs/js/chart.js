// Draws a chart block of an exhibit (specs/19 F33, format in specs/22 §6) as inline SVG.
// - DOM methods only: every piece of Sheet text becomes a text node; no innerHTML, no library.
// - Colours are the --ch-* variables of hub.css, so light and dark follow the page by themselves.
// - The drawing follows the width of its box (ResizeObserver): long names wrap; on a narrow box a `bar`
//   or `stacked` chart whose names or numbers do not fit side by side is drawn as horizontal bars.
// - The numbers are always on the page as a table too: behind a button, shown, or for screen readers only.
import { h, render } from './ui.js';
import { t, getLang } from './i18n.js';
import { formatChartNumber, chartOrder, paretoCumulative, waterfallSteps } from './chart-parse.js';

const NS = 'http://www.w3.org/2000/svg';
const NARROW = 420;     // px of the drawing box, not of the screen
const AUTO_LABELS = 12; // value labels are on up to this many points unless the author says otherwise
const BAR_MAX = 46;
const LINE_H = 14;
const ROWS_MAX = 20;    // more bars than this stay upright on a phone, with every k-th name
/** What a chart should keep when the page redraws it (next question, language): numbers open, last height. */
const memory = new Map();
let seq = 0;

function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v));
  kids.flat().forEach((c) => { if (c !== null && c !== undefined) el.append(c instanceof Node ? c : document.createTextNode(String(c))); });
  return el;
}

// ---------- numbers ----------
const fmt = (v, o) => formatChartNumber(v, getLang(), o);
const fmtCell = (c, plus) => fmt(c.v, { pct: c.pct, dec: c.dec, plus });
const fmtCum = (v) => { const r = Math.round(v * 10) / 10; return fmt(r, { pct: true, dec: Number.isInteger(r) ? 0 : 1 }); };
const decimalsOf = (step) => { for (let d = 0; d < 6; d += 1) if (Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-6) return d; return 6; };
function fmtTick(v, step, pct) {
  if (Math.abs(v) >= 1e6 || step >= 1e6) {
    const [div, unit] = step >= 1e9 ? [1e9, 'chart.billion'] : [1e6, 'chart.million'];
    return v === 0 ? '0' : `${fmt(v / div, { dec: decimalsOf(step / div) })}${t(unit)}`;
  }
  return fmt(v, { pct, dec: decimalsOf(step) });
}

// ---------- scales ----------
const NICE = [1, 2, 2.5, 5, 10];
const NICE_FIT = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]; // when the number of steps is fixed (two axes side by side)
function niceUp(x, whole, list) {
  if (!(x > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(x) + 1e-9);
  let step = (list.find((n) => n * p >= x * (1 - 1e-9)) || 10) * p;
  if (whole && !Number.isInteger(step)) step = Math.ceil(step);
  return step;
}
/**
 * A value axis: {min, max, step, ticks}. `n` = number of steps. zero: always include 0 (bars). from: the
 * author's y_min. Without `zero` the axis starts above 0 only when the values are close together.
 */
function axis(lo, hi, { n = 5, zero = true, from = null, whole = true, pct = false, exact = false } = {}) {
  let a = Math.min(lo, hi); let b = Math.max(lo, hi);
  if (from !== null) a = from;
  else if (zero || (a >= 0 && a < b * 0.5) || a === b) a = Math.min(0, a);
  if (b < 0 && zero) b = 0;
  if (a === b) b = a + 1;
  const nice = exact ? NICE_FIT : NICE;
  let step = niceUp((b - a) / n, whole, nice);
  let min = from !== null ? a : Math.floor(a / step + 1e-9) * step;
  while (min + step * n < b - 1e-9) { step = niceUp(step * 1.01, whole, nice); min = from !== null ? a : Math.floor(a / step + 1e-9) * step; }
  let count = exact ? n : Math.ceil((b - min) / step - 1e-9);
  if (!count) count = 1;
  const ticks = Array.from({ length: count + 1 }, (_, i) => Math.round((min + i * step) * 1e9) / 1e9);
  const max = ticks[ticks.length - 1];
  return { min, max, step, pct, n: count, ticks: pct && b <= 100 ? ticks.filter((x) => x <= 100) : ticks };
}

// ---------- text ----------
let pen = null;
function measurer(el) {
  if (!pen) pen = document.createElement('canvas').getContext('2d');
  const family = getComputedStyle(el).fontFamily || 'sans-serif';
  return (text, size = 12, weight = 400) => { pen.font = `${weight} ${size}px ${family}`; return pen.measureText(text).width; };
}
/** Words into lines no wider than `max`; null when a word or the number of lines does not fit. */
function wrap(text, max, lines, w) {
  const out = [];
  for (const word of String(text).split(' ')) {
    if (w(word) > max) return null;
    const last = out[out.length - 1];
    if (last !== undefined && w(`${last} ${word}`) <= max) out[out.length - 1] = `${last} ${word}`; else out.push(word);
  }
  return out.length <= lines ? out : null;
}
function clip(text, max, w) {
  if (w(text) <= max) return text;
  let x = text;
  while (x.length > 1 && w(`${x}…`) > max) x = x.slice(0, -1);
  return `${x.trim()}…`;
}
/** Wrap, breaking and clipping as a last resort (names beside horizontal bars). */
function wrapHard(text, max, lines, w) {
  const ok = wrap(text, max, lines, w);
  if (ok) return ok;
  const out = [];
  for (const word of String(text).split(' ')) {
    const last = out[out.length - 1];
    if (last !== undefined && w(`${last} ${word}`) <= max) out[out.length - 1] = `${last} ${word}`; else out.push(word);
  }
  const kept = out.slice(0, lines);
  if (out.length > lines) kept[lines - 1] = `${kept[lines - 1]}…`;
  return kept.map((l) => clip(l, max, w));
}
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Keeps labels from printing over each other. `soft` boxes (the guide line, bar tops) are avoided only when there is a choice. */
function placer() {
  const boxes = []; const soft = [];
  const free = (b, list) => !list.some((o) => overlap(b, o));
  return {
    add: (b, isSoft) => (isSoft ? soft : boxes).push(b),
    /** The first free box of the list (it is then taken), or undefined. */
    take(list) {
      const ok = list.filter((b) => free(b, boxes));
      const b = ok.find((x) => free(x, soft)) || ok[0];
      if (b) boxes.push(b);
      return b;
    },
    mark: () => boxes.length, back: (n) => { boxes.length = n; },
  };
}
const textBox = (x, y, w) => ({ x, y: y - 11, w, h: 13, base: y }); // x = left edge, y = baseline of 12 px text

/** A bar with its data end rounded and its base square. dir: up | down | right | left. */
function barPath(x, y, w, ht, dir) {
  const r = Math.min(3, w / 2, ht / 2);
  if (dir === 'up') return `M${x},${y + ht}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + ht}Z`;
  if (dir === 'down') return `M${x},${y}V${y + ht - r}Q${x},${y + ht} ${x + r},${y + ht}H${x + w - r}Q${x + w},${y + ht} ${x + w},${y + ht - r}V${y}Z`;
  if (dir === 'right') return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + ht - r}Q${x + w},${y + ht} ${x + w - r},${y + ht}H${x}Z`;
  if (dir === 'left') return `M${x + w},${y}H${x + r}Q${x},${y} ${x},${y + r}V${y + ht - r}Q${x},${y + ht} ${x + r},${y + ht}H${x + w}Z`;
  return `M${x},${y}H${x + w}V${y + ht}H${x}Z`;
}
/** Line series differ by the shape of their points too, not only by colour. */
function marker(kind, x, y, r, cls) {
  if (kind === 1) return s('rect', { x: x - r, y: y - r, width: 2 * r, height: 2 * r, class: cls });
  if (kind === 2) return s('path', { d: `M${x},${y - r * 1.25}L${x + r * 1.2},${y + r}H${x - r * 1.2}Z`, class: cls });
  if (kind === 3) return s('path', { d: `M${x},${y - r * 1.35}L${x + r * 1.35},${y}L${x},${y + r * 1.35}L${x - r * 1.35},${y}Z`, class: cls });
  return s('circle', { cx: x, cy: y, r, class: cls });
}

// ---------- what the chart shows, before any drawing ----------
/** Rows in drawing order and the colour class of each series and mark. */
function model(spec) {
  const order = chartOrder(spec);
  const lit = new Set(spec.highlight);
  const hasLit = lit.size > 0;
  const m = {
    spec, order, hasLit,
    cats: order.map((i) => spec.cats[i]),
    lit: order.map((i) => lit.has(i)),
    series: spec.series.map((x, i) => ({ ...x, i, cells: order.map((r) => x.cells[r]), isLine: spec.line.includes(i), right: spec.axis2.includes(i) })),
    steps: spec.type === 'waterfall' ? waterfallSteps(spec) : null,
    cum: spec.type === 'pareto' ? paretoCumulative(spec) : null,
  };
  const bars = m.series.filter((x) => !x.isLine);
  /** One bar series with a highlight: accent against neutral. More series keep their colours, the other rows fade. */
  m.accent = hasLit && (spec.type === 'scatter' || (spec.type !== 'waterfall' && spec.type !== 'line' && bars.length === 1));
  m.points = spec.type === 'scatter' ? order.length : order.length * spec.series.length;
  m.showLabels = spec.labels ? spec.labels === 'on' : m.points <= AUTO_LABELS;
  return m;
}
const colour = (i) => `ch-c${(i % 4) + 1}`;
function markClass(m, si, r) {
  if (m.accent && !m.series[si].isLine) return m.lit[r] ? 'ch-c1' : 'ch-c0';
  return `${colour(si)}${m.hasLit && !m.lit[r] && !m.series[si].isLine ? ' is-dim' : ''}`;
}
const stepClass = (m, r) => { const x = m.steps[r]; return `${x.total || x.first ? 'ch-ct' : x.delta < 0 ? 'ch-c2' : 'ch-c1'}${m.hasLit && !m.lit[r] ? ' is-dim' : ''}`; };

function legendOf(m) {
  const { spec } = m;
  const key = (cls, name, line, shape) => ({ cls, name, line, shape });
  // The reference line is named here and not on the plot, where it would run through bars and their numbers.
  const target = spec.target ? [{ cls: '', name: `${spec.target.label || t('chart.target')} ${fmtCell(spec.target)}`, target: true }] : [];
  if (spec.type === 'scatter') return target;
  if (spec.type === 'waterfall') {
    const has = (f) => m.steps.some(f);
    return [has((x) => x.total || x.first) ? key('ch-ct', t('chart.level')) : null,
      has((x) => !x.total && !x.first && x.delta >= 0) ? key('ch-c1', t('chart.increase')) : null,
      has((x) => !x.total && !x.first && x.delta < 0) ? key('ch-c2', t('chart.decrease')) : null].filter(Boolean).concat(target);
  }
  const barKey = (x) => (m.accent && !x.isLine ? 'ch-c0' : colour(x.i));
  if (spec.type === 'pareto') return [key(barKey(m.series[0]), m.series[0].name), key('ch-c2', t('chart.cumulative'), true, 0)].concat(target);
  if (m.series.length < 2) return target;
  return m.series.map((x) => key(barKey(x), x.name + (x.right ? ` (${t('chart.right_axis')})` : ''), x.isLine, x.i)).concat(target);
}
function legendEl(keys) {
  if (!keys.length) return null;
  return h('ul', { class: 'ch-legend' }, keys.map((k) => {
    const wide = k.line || k.target;
    const sw = s('svg', { viewBox: `0 0 ${wide ? 22 : 12} 12`, width: wide ? 22 : 12, height: 12, class: `ch-key ${k.cls}`, 'aria-hidden': 'true', focusable: 'false' },
      k.target ? s('path', { d: 'M0,6H22', class: 'ch-target' }) : k.line ? [s('path', { d: 'M1,6H21', class: 'ch-line' }), marker(k.shape, 11, 6, 3.4, 'ch-dot')] : s('rect', { x: 0.5, y: 0.5, width: 11, height: 11, rx: 2, class: 'ch-bar' }));
    return h('li', null, sw, h('span', { text: k.name }));
  }));
}

/** "Title (unit)", without repeating the unit when the title already says it. */
const withUnit = (title, unit) => (title && unit && !title.toLowerCase().includes(unit.toLowerCase()) ? `${title} (${unit})` : title || unit);
function valueTitles(m) {
  const { spec } = m;
  if (spec.type === 'scatter') return { left: withUnit(spec.yTitle || spec.head[2], spec.unit), right: '' };
  const names = (right) => m.series.filter((x) => x.right === right).map((x) => x.name).join(' · ');
  if (spec.type === 'pareto') return { left: withUnit(spec.yTitle, spec.unit) || spec.series[0].name, right: t('chart.cumulative') };
  const right = spec.axis2.length ? names(true) : '';
  const left = withUnit(spec.yTitle, spec.unit) || (right || m.series.length === 1 ? names(false) : '');
  return { left, right };
}

// ---------- vertical charts: bar, stacked, line, combo, pareto, waterfall ----------
function valueRange(m, right) {
  const { spec } = m;
  const vals = [];
  if (m.steps) m.steps.forEach((x) => { vals.push(x.to); if (!x.total && !x.first) vals.push(x.from); });
  else if (spec.type === 'stacked') m.cats.forEach((c, r) => { let up = 0; let down = 0; m.series.forEach((x) => { const v = x.cells[r].v; if (v < 0) down += v; else up += v; }); vals.push(up, down); });
  else m.series.filter((x) => x.right === right).forEach((x) => x.cells.forEach((c) => vals.push(c.v)));
  if (spec.target && targetRight(m) === right) vals.push(spec.target.v);
  return [Math.min(...vals), Math.max(...vals)];
}
/** A target in % belongs to the right axis when only that axis is in %. */
function targetRight(m) {
  if (!m.spec.target || !m.spec.axis2.length) return false;
  const pct = (right) => m.series.some((x) => x.right === right && x.pct);
  return m.spec.target.pct ? pct(true) && !pct(false) : pct(false) && !pct(true);
}
const isWhole = (list) => list.every((x) => x.cells.every((c) => c.total || !c.dec));
function leftAxis(m, n) {
  const { spec } = m;
  const [lo, hi] = valueRange(m, false);
  const on = m.series.filter((x) => !x.right);
  return axis(lo, hi, { n, zero: on.some((x) => !x.isLine) || spec.type === 'waterfall', from: spec.yMin, whole: isWhole(on), pct: on.some((x) => x.pct), exact: spec.type === 'pareto' });
}

/** Category names under a vertical chart: wrapped, or slanted, or every k-th one (lines with many points). */
function planNames(m, band, w) {
  for (const size of [12, 11]) {
    const lines = m.cats.map((c, r) => wrap(c, band - 3, 3, (x) => w(x, size, m.lit[r] ? 700 : 400)));
    if (lines.every(Boolean)) return { mode: 'wrap', size, lines, height: Math.max(...lines.map((l) => l.length)) * LINE_H + 6 };
  }
  if (m.spec.type === 'line' || m.cats.length > ROWS_MAX) {
    const widest = Math.max(...m.cats.map((c) => w(c)));
    const every = Math.ceil((widest + 8) / band);
    if (every <= Math.max(2, m.cats.length / 3)) return { mode: 'skip', every, lines: m.cats.map((c) => [c]), height: LINE_H + 6 };
  }
  const names = m.cats.map((c) => clip(c, 104, w));
  const every = Math.max(1, Math.ceil(LINE_H / band));
  return { mode: 'slant', every, names, height: Math.max(...names.map((c) => w(c))) * 0.71 + 16 };
}
/** Side-by-side bars: the width of the widest number if every bar can have its own in one row, else 0. */
function barLabelsFit(m, k, band, w, size = 12) {
  const widest = Math.max(0, ...m.series.filter((x) => !x.isLine).flatMap((x) => x.cells.map((c) => w(fmtCell(c), size, 600))));
  return k * (widest + 2) <= band ? widest : 0;
}
const groupWidth = (band, k) => Math.min(band * (k > 1 ? 0.84 : 0.7), BAR_MAX * k);

/** True when a `bar` or `stacked` chart reads better lying down in this width. */
function needsRows(m, W, w) {
  const { type } = m.spec;
  if (type === 'hbar') return true;
  if ((type !== 'bar' && type !== 'stacked') || W >= NARROW) return false;
  if (m.cats.length > ROWS_MAX) return false;
  const band = (W - 44) / m.cats.length;
  if (m.cats.some((c) => !wrap(c, band - 3, 3, (x) => w(x, 11)))) return true;
  if (type === 'stacked' || !m.showLabels) return false;
  return !barLabelsFit(m, m.series.length, band, w);
}

function drawColumns(m, W, w) {
  const { spec } = m;
  const n = m.cats.length;
  const H = W < NARROW ? 190 : 236;
  const top = 22;
  const L = leftAxis(m, 5);
  const tickW = (ax) => Math.max(...ax.ticks.map((v) => w(fmtTick(v, ax.step, ax.pct), 12)));
  let R = null;
  if (m.cum) R = { min: 0, max: 100, step: 20, pct: true, ticks: [0, 20, 40, 60, 80, 100], n: 5 };
  else if (spec.axis2.length) {
    const on = m.series.filter((x) => x.right);
    const [lo, hi] = valueRange(m, true);
    R = axis(lo, hi, { n: L.n, zero: spec.type === 'combo', whole: isWhole(on), pct: on.some((x) => x.pct), exact: true });
  }
  const left = tickW(L) + 8;
  const right = R ? tickW(R) + 8 : 6;
  const pw = W - left - right;
  const band = pw / n;
  const names = planNames(m, band, w);
  const slantPad = names.mode === 'slant' ? Math.max(0, w(names.names[0]) * 0.71 - band / 2 - left) : 0;
  const x0 = left + slantPad;
  const bw = (pw - slantPad) / n;
  const y = (v, ax = L) => top + H - ((v - ax.min) / (ax.max - ax.min)) * H;
  const cx = (r) => x0 + bw * (r + 0.5);
  const height = top + H + names.height;
  const g = { grid: s('g'), marks: s('g'), over: s('g'), text: s('g') };
  const labels = placer();
  const base = Math.max(L.min, 0);

  L.ticks.forEach((v) => {
    g.grid.append(s('path', { d: `M${x0},${Math.round(y(v)) + 0.5}H${W - right}`, class: v === base ? 'ch-axis' : 'ch-grid' }));
    g.text.append(s('text', { x: x0 - 7, y: y(v) + 4, class: 'ch-tick', 'text-anchor': 'end' }, fmtTick(v, L.step, L.pct)));
  });
  if (R) R.ticks.forEach((v) => g.text.append(s('text', { x: W - right + 7, y: y(v, R) + 4, class: 'ch-tick' }, fmtTick(v, R.step, R.pct))));
  if (L.min > 0) g.over.append(axisBreak(x0, top + H - 9));
  if (R && R.min > 0) g.over.append(axisBreak(W - right, top + H - 9));

  // names
  m.cats.forEach((c, r) => {
    const cls = `ch-cat${m.lit[r] ? ' is-lit' : ''}`;
    if (names.mode === 'slant') {
      if (r % names.every === 0 || m.lit[r]) g.text.append(s('text', { x: cx(r) + 4, y: top + H + 13, class: cls, 'text-anchor': 'end', transform: `rotate(-45 ${Math.round(cx(r) + 4)} ${top + H + 13})` }, names.names[r]));
    } else if (!names.every || r % names.every === 0) names.lines[r].forEach((l, k) => g.text.append(s('text', { x: Math.min(Math.max(cx(r), w(l) / 2), W - w(l) / 2), y: top + H + 15 + k * LINE_H, class: `${cls}${names.size === 11 ? ' is-small' : ''}`, 'text-anchor': 'middle' }, l)));
  });

  const guides = [];
  const guide = (v, ax) => {
    const yy = y(v, ax);
    g.over.append(s('path', { d: `M${x0},${yy}H${W - right}`, class: 'ch-target' }));
    const box = { x: x0, y: yy - 1, w: pw, h: 2 };
    guides.push(box);
    labels.add(box, true);
  };
  if (m.cum) guide(80, R);
  if (spec.target) guide(spec.target.v, targetRight(m) ? R : L);

  // Numbers beside the marks, where there is room. `inside` = a spot on the bar itself; `line` = the line the
  // number belongs to: without `labels: on`, a line shows all its numbers or only the highlighted ones.
  const wanted = [];
  const label = (text, x, spots, lit, o = {}) => wanted.push({ text, x, spots, lit, ...o });
  const bars = m.series.filter((x) => !x.isLine);
  const drawn = []; // bar boxes: a number over a bar gets a background, and keeps off the bar's end
  const rect = (x, yA, yB, wd, cls, dir) => { const a = Math.min(yA, yB); const ht = Math.max(Math.abs(yA - yB), 0); drawn.push({ x, y: a, w: wd, h: ht }); if (ht > 0.2) g.marks.append(s('path', { d: barPath(x, a, wd, ht, dir), class: `ch-bar ${cls}` })); };

  if (m.steps) {
    const wd = Math.min(bw * 0.7, BAR_MAX);
    m.steps.forEach((st, r) => {
      const from = st.total || st.first ? base : st.from;
      const up = st.to >= from;
      rect(cx(r) - wd / 2, y(st.to), y(from), wd, stepClass(m, r), st.total || st.first ? (up ? 'up' : 'down') : '');
      if (st.to === from) g.marks.append(s('path', { d: `M${cx(r) - wd / 2},${y(st.to)}h${wd}`, class: 'ch-axis' }));
      if (r < n - 1) g.marks.append(s('path', { d: `M${cx(r) + wd / 2},${Math.round(y(st.to)) + 0.5}H${cx(r + 1) - wd / 2}`, class: 'ch-link' }));
      const cell = spec.series[0].cells[r];
      const text = st.total ? fmt(st.to, { dec: spec.series[0].dec, pct: spec.series[0].pct }) : fmtCell(cell, !st.first);
      if (m.showLabels) label(text, cx(r), [y(Math.max(st.to, from)) - 6, y(Math.min(st.to, from)) + 14], m.lit[r] || st.total);
    });
  } else if (spec.type === 'stacked') {
    const wd = Math.min(bw * 0.7, BAR_MAX + 8);
    m.cats.forEach((c, r) => {
      let up = base; let down = 0; let sum = 0;
      const segs = m.series.filter((x) => x.cells[r].v !== 0);
      segs.forEach((x) => {
        const cell = x.cells[r];
        sum += cell.v;
        const a = cell.v < 0 ? down : (up === base && base > 0 ? base : up);
        const b = cell.v < 0 ? down + cell.v : (up === base && base > 0 ? cell.v : up + cell.v);
        const lastUp = segs.filter((z) => (z.cells[r].v < 0) === (cell.v < 0)).pop() === x;
        const gap = a !== base && a !== 0 ? Math.min(2, Math.max(0, Math.abs(y(a) - y(b)) - 1.5)) : 0; // a thin part stays visible
        const yA = y(a) + (cell.v < 0 ? gap : -gap);
        if (Math.abs(yA - y(b)) > 0.5) rect(cx(r) - wd / 2, yA, y(b), wd, markClass(m, x.i, r), lastUp ? (cell.v < 0 ? 'down' : 'up') : '');
        const text = fmtCell(cell);
        if (m.showLabels && Math.abs(yA - y(b)) >= 13 && w(text, 11, 600) <= wd - 4) {
          g.text.append(s('text', { x: cx(r), y: (yA + y(b)) / 2 + 4, class: `ch-in ${markClass(m, x.i, r)}`, 'text-anchor': 'middle' }, text));
        }
        if (cell.v < 0) down = b; else up = b;
      });
      const whole = m.series.every((x) => x.pct) && Math.abs(sum - 100) < 0.6;
      if (m.showLabels && m.series.length > 1 && !whole) label(fmt(sum, { dec: Math.max(...m.series.map((x) => x.dec)), pct: m.series[0].pct }), cx(r), [y(Math.max(up, base)) - 6], true);
    });
  } else {
    const k = bars.length;
    const gw = groupWidth(bw, k);
    const wd = k ? (gw - 2 * (k - 1)) / k : 0;
    const size = !k || barLabelsFit(m, k, bw, w) ? 12 : 11;
    const widest = k ? barLabelsFit(m, k, bw, w, size) : 0;
    const roomy = k && (spec.labels === 'on' || widest);
    const apart = Math.max(wd + 2, widest + 2); // numbers a little wider than their bars spread over the space between groups
    bars.forEach((x, j) => x.cells.forEach((c, r) => {
      const ax = x.right ? R : L;
      const zero = Math.max(ax.min, 0);
      const px = cx(r) - gw / 2 + j * (wd + 2);
      rect(px, y(c.v, ax), y(zero, ax), wd, markClass(m, x.i, r), c.v < 0 ? 'down' : 'up');
      if (m.showLabels && (roomy || m.lit[r])) label(fmtCell(c), cx(r) + (j - (k - 1) / 2) * apart, [c.v < 0 ? y(c.v, ax) + 14 : y(c.v, ax) - 6], m.lit[r], { inside: Math.abs(y(c.v, ax) - y(zero, ax)) > 20 ? (c.v < 0 ? y(c.v, ax) - 6 : y(c.v, ax) + 14) : null, room: wd - 2 * Math.abs((j - (k - 1) / 2) * (apart - wd - 2)), cls: markClass(m, x.i, r), loose: !roomy, size });
    }));
    const lines = m.series.filter((x) => x.isLine).map((x) => ({ i: x.i, cls: colour(x.i), ys: x.cells.map((c) => y(c.v, x.right ? R : L)), text: (r) => fmtCell(x.cells[r]) }));
    if (m.cum) lines.push({ i: 0, cls: 'ch-c2', ys: m.cum.map((v) => y(v, R)), text: (r) => fmtCum(m.cum[r]) });
    lines.forEach((ln) => {
      g.over.append(s('path', { d: ln.ys.map((v, r) => `${r ? 'L' : 'M'}${Math.round(cx(r) * 10) / 10},${Math.round(v * 10) / 10}`).join(''), class: `ch-line ${ln.cls}` }));
      ln.ys.forEach((v, r) => {
        const lit = m.lit[r] && spec.type === 'line';
        const small = bw < 14 && !lit;
        if (!small) g.over.append(marker(ln.i, cx(r), v, lit ? 5.5 : 4, `ch-dot ${ln.cls}`));
        labels.add({ x: cx(r) - 4, y: v - 4, w: 8, h: 8 });
        const near = [ln.ys[r - 1], ln.ys[r + 1]].filter((z) => z !== undefined);
        const valley = spec.type === 'line' && near.every((z) => z < v - 4); // the line runs up on both sides: the number goes below
        if (m.showLabels || lit) label(ln.text(r), cx(r), valley ? [v + 18, v - 9] : [v - 9, v + 18], m.lit[r], { line: `${ln.i}${ln.cls}`, pill: spec.type !== 'line' });
      });
    });
  }
  const place = (q) => {
    const tw = w(q.text, q.size || 12, q.lit ? 700 : 600);
    const px = Math.min(Math.max(q.x, tw / 2 + 1), W - tw / 2 - 1);
    const spots = q.spots.filter((yy) => yy <= top + H - 1 && yy > 10).map((yy) => textBox(px - tw / 2 - 1, yy, tw + 2));
    if (q.inside && tw <= q.room - 2) spots.push({ ...textBox(q.x - tw / 2 - 1, q.inside, tw + 2), on: true });
    const at = labels.take(spots) || (((q.lit && !q.loose) || spec.labels === 'on') && spots[0]);
    if (!at) return false;
    q.at = at;
    q.draw = () => {
      // a dash of the guide beside a number would read as a minus sign: such a number gets a background too
      const pill = !at.on && ((q.pill && drawn.some((b) => overlap(at, b))) || guides.some((b) => overlap(at, b)));
      if (pill) g.text.append(s('rect', { x: at.x - 1.5, y: at.y - 1, width: at.w + 3, height: 15, rx: 4, class: 'ch-pill' }));
      g.text.append(s('text', { x: at.x + at.w / 2, y: at.base, class: at.on ? `ch-in${q.size === 11 ? '' : ' is-big'} ${q.cls}` : `ch-val${q.lit ? ' is-lit' : ''}${pill ? ' on-pill' : ''}${q.size === 11 ? ' is-small' : ''}`, 'text-anchor': 'middle' }, q.text));
    };
    return true;
  };
  if (wanted.some((q) => q.pill)) drawn.forEach((b) => labels.add({ x: b.x, y: b.y - 1, w: b.w, h: 2 }, true));
  const first = (l) => l.sort((a, b) => Number(!!b.lit) - Number(!!a.lit));
  first(wanted.filter((q) => !q.line)).forEach(place);
  [...new Set(wanted.map((q) => q.line).filter(Boolean))].forEach((id) => {
    const list = first(wanted.filter((q) => q.line === id));
    const n0 = labels.mark();
    if (spec.labels === 'on' || list.map(place).every(Boolean)) { if (spec.labels === 'on') list.forEach(place); return; }
    labels.back(n0);
    list.forEach((q) => { q.draw = null; if (q.lit) place(q); });
  });
  wanted.forEach((q) => { if (q.draw) q.draw(); });

  return { height, layers: [g.grid, g.marks, g.over, g.text], notes: axisNotes(L, R),
    hit: (px) => { const r = Math.floor((px - x0) / bw); return r >= 0 && r < n ? r : -1; },
    focus: (r) => ({ x: x0 + bw * r, y: top, w: bw, h: H }) };
}
/** The zigzag on an axis that does not start at 0. */
const axisBreak = (x, y) => s('g', null, s('path', { d: `M${x},${y - 5}v10`, class: 'ch-gap' }), s('path', { d: `M${x},${y - 7}l-4,3 8,4 -8,4 4,3`, class: 'ch-break' }));
function axisNotes(L, R) {
  const at = (ax) => fmtTick(ax.min, ax.step, ax.pct);
  return [L && L.min > 0 ? t(R ? 'chart.starts_left' : 'chart.starts', { v: at(L) }) : null, R && R.min > 0 ? t('chart.starts_right', { v: at(R) }) : null].filter(Boolean);
}

// ---------- horizontal bars: hbar, and bar / stacked on a narrow box ----------
function drawRows(m, W, w) {
  const { spec } = m;
  const n = m.cats.length;
  const stacked = spec.type === 'stacked';
  const k = stacked ? 1 : m.series.length;
  const nameMax = Math.min(W * 0.36, 170);
  const names = m.cats.map((c) => wrapHard(c, nameMax, 3, (x) => w(x, 12, 700)));
  const left = Math.ceil(Math.max(...names.flat().map((l) => w(l, 12, 700)))) + 10;
  const text = (r) => (stacked ? fmt(m.series.reduce((a, x) => a + x.cells[r].v, 0), { dec: Math.max(...m.series.map((x) => x.dec)), pct: m.series[0].pct }) : null);
  const valW = m.showLabels ? Math.max(...(stacked ? m.cats.map((c, r) => w(text(r), 12, 600)) : m.series.flatMap((x) => x.cells.map((c) => w(fmtCell(c), 12, 600))))) : 0;
  const L = leftAxis(m, W < NARROW ? 4 : 5);
  const neg = L.min < 0;
  const x0 = left + (neg && m.showLabels ? valW + 4 : 0);
  const right = Math.max(m.showLabels ? valW + 8 : 0, w(fmtTick(L.max, L.step, L.pct), 12) / 2 + 2);
  const pw = W - x0 - right;
  const x = (v) => x0 + ((v - L.min) / (L.max - L.min)) * pw;
  const barH = k > 1 ? 15 : 20;
  const rowH = names.map((l) => Math.max(k * barH + (k - 1) * 2, l.length * LINE_H) + 12);
  const top = 6;
  const ys = rowH.map((r, i) => top + rowH.slice(0, i).reduce((a, b) => a + b, 0));
  const H = rowH.reduce((a, b) => a + b, 0);
  const base = Math.max(L.min, 0);
  const g = { grid: s('g'), marks: s('g'), text: s('g') };
  // as many tick labels as fit side by side
  const every = Math.max(1, Math.ceil((Math.max(...L.ticks.map((v) => w(fmtTick(v, L.step, L.pct), 12))) + 10) / (pw / L.n)));
  L.ticks.forEach((v, i) => {
    g.grid.append(s('path', { d: `M${Math.round(x(v)) + 0.5},${top}V${top + H}`, class: v === base ? 'ch-axis' : 'ch-grid' }));
    if (i % every === 0) g.text.append(s('text', { x: x(v), y: top + H + 15, class: 'ch-tick', 'text-anchor': 'middle' }, fmtTick(v, L.step, L.pct)));
  });
  const bar = (a, b, yy, ht, cls, dir) => { if (Math.abs(a - b) > 0.2) g.marks.append(s('path', { d: barPath(Math.min(a, b), yy, Math.abs(a - b), ht, dir), class: `ch-bar ${cls}` })); };
  m.cats.forEach((c, r) => {
    const mid = ys[r] + rowH[r] / 2;
    names[r].forEach((l, i) => g.text.append(s('text', { x: left - 8, y: mid + 4 + (i - (names[r].length - 1) / 2) * LINE_H, class: `ch-cat${m.lit[r] ? ' is-lit' : ''}`, 'text-anchor': 'end' }, l)));
    const value = (v, str, yy, cls) => {
      if (!m.showLabels) return;
      const side = v < 0 ? -1 : 1; const tw = w(str, 12, 700); const end = x(v);
      const tx = spec.target ? x(spec.target.v) : null;
      const hits = tx !== null && tx > Math.min(end, end + side * (tw + 7)) - 1 && tx < Math.max(end, end + side * (tw + 7)) + 1;
      const inside = hits && cls && Math.abs(end - x(base)) > tw + 10; // the target line would run through it
      g.text.append(s('text', { x: end + (inside ? -5 : 5) * side, y: yy + 4, class: inside ? `ch-in is-big ${cls}` : `ch-val${m.lit[r] ? ' is-lit' : ''}`, 'text-anchor': (side < 0) !== !!inside ? 'end' : 'start' }, str));
    };
    if (stacked) {
      let up = 0; let down = 0;
      const segs = m.series.filter((z) => z.cells[r].v !== 0);
      segs.forEach((z) => {
        const cell = z.cells[r]; const a = cell.v < 0 ? down : up; const b = a + cell.v;
        const gap = a ? Math.min(2, Math.max(0, Math.abs(x(b) - x(a)) - 1.5)) : 0;
        const from = x(Math.max(a, L.min)) + (cell.v < 0 ? -gap : gap);
        const last = segs.filter((q) => (q.cells[r].v < 0) === (cell.v < 0)).pop() === z;
        bar(from, x(b), mid - barH / 2, barH, markClass(m, z.i, r), last ? (cell.v < 0 ? 'left' : 'right') : '');
        const str = fmtCell(cell);
        if (m.showLabels && w(str, 11, 600) <= Math.abs(x(b) - from) - 6) g.text.append(s('text', { x: (from + x(b)) / 2, y: mid + 4, class: `ch-in ${markClass(m, z.i, r)}`, 'text-anchor': 'middle' }, str));
        if (cell.v < 0) down = b; else up = b;
      });
      const whole = m.series.every((z) => z.pct) && Math.abs(up - 100) < 0.6;
      if (!whole && m.series.length > 1) value(up || down, text(r), mid);
    } else {
      m.series.forEach((z, j) => {
        const cell = z.cells[r];
        const yy = mid - (k * barH + (k - 1) * 2) / 2 + j * (barH + 2);
        bar(x(base), x(cell.v), yy, barH, markClass(m, z.i, r), cell.v < 0 ? 'left' : 'right');
        value(cell.v, fmtCell(cell), yy + barH / 2, markClass(m, z.i, r));
      });
    }
  });
  if (L.min > 0) g.marks.append(s('g', { transform: `rotate(90 ${Math.round(x0 + 9)} ${top + H})` }, axisBreak(Math.round(x0 + 9), top + H)));
  if (spec.target) {
    const tx = x(spec.target.v);
    g.marks.append(s('path', { d: `M${tx},${top - 4}V${top + H}`, class: 'ch-target' }));
  }
  return { height: top + H + 22, layers: [g.grid, g.marks, g.text], notes: axisNotes(L, null), rows: true,
    hit: (px, py) => ys.findIndex((yy, r) => py >= yy && py < yy + rowH[r]),
    focus: (r) => ({ x: 0, y: ys[r], w: W, h: rowH[r] }) };
}

// ---------- scatter ----------
function drawScatter(m, W, w) {
  const { spec } = m;
  const H = W < NARROW ? 220 : 260;
  const top = 12;
  const [sx, sy] = m.series;
  const range = (x, extra = []) => { const v = x.cells.map((c) => c.v).concat(extra); return [Math.min(...v), Math.max(...v)]; };
  const Y = axis(...range(sy, spec.target ? [spec.target.v] : []), { n: 5, zero: false, from: spec.yMin, whole: isWhole([sy]), pct: sy.pct });
  const X = axis(...range(sx), { n: W < NARROW ? 4 : 6, zero: false, whole: isWhole([sx]), pct: sx.pct });
  const left = Math.max(...Y.ticks.map((v) => w(fmtTick(v, Y.step, Y.pct), 12))) + 8;
  const right = w(fmtTick(X.max, X.step, X.pct), 12) / 2 + 4;
  const pw = W - left - right;
  const x = (v) => left + ((v - X.min) / (X.max - X.min)) * pw;
  const y = (v) => top + H - ((v - Y.min) / (Y.max - Y.min)) * H;
  const g = { grid: s('g'), marks: s('g'), text: s('g') };
  Y.ticks.forEach((v) => {
    g.grid.append(s('path', { d: `M${left},${Math.round(y(v)) + 0.5}H${W - right}`, class: v === Y.min ? 'ch-axis' : 'ch-grid' }));
    g.text.append(s('text', { x: left - 7, y: y(v) + 4, class: 'ch-tick', 'text-anchor': 'end' }, fmtTick(v, Y.step, Y.pct)));
  });
  X.ticks.forEach((v) => {
    g.grid.append(s('path', { d: `M${Math.round(x(v)) + 0.5},${top}V${top + H}`, class: v === X.min ? 'ch-axis' : 'ch-grid' }));
    g.text.append(s('text', { x: x(v), y: top + H + 16, class: 'ch-tick', 'text-anchor': 'middle' }, fmtTick(v, X.step, X.pct)));
  });
  if (Y.min > 0) g.marks.append(axisBreak(left, top + H - 10));
  if (X.min > 0) g.marks.append(s('g', { transform: `rotate(90 ${left + 11} ${top + H})` }, axisBreak(left + 11, top + H)));
  const pts = m.cats.map((c, r) => ({ r, name: c, x: x(sx.cells[r].v), y: y(sy.cells[r].v) }));
  const labels = placer();
  pts.forEach((p) => labels.add({ x: p.x - 5, y: p.y - 5, w: 10, h: 10 }));
  if (spec.target) {
    const yy = y(spec.target.v);
    g.marks.append(s('path', { d: `M${left},${yy}H${W - right}`, class: 'ch-target' }));
    labels.add({ x: left, y: yy - 1, w: pw, h: 2 }, true);
  }
  pts.forEach((p) => g.marks.append(marker(0, p.x, p.y, m.lit[p.r] ? 6.5 : 5, `ch-dot ${m.accent && !m.lit[p.r] ? 'ch-c0' : 'ch-c1'}`)));
  // Names go beside their dot. Which one goes first decides how many fit, so a few orders are tried.
  const named = pts.filter((p) => m.showLabels || m.lit[p.r]).map((p) => {
    const str = clip(p.name, 120, (z) => w(z, 12, 700)); const tw = w(str, 12, m.lit[p.r] ? 700 : 400);
    const spots = [[9, 4], [-9 - tw, 4], [-tw / 2, -10], [-tw / 2, 19], [5, -8], [5, 17], [-5 - tw, -8], [-5 - tw, 17]]
      .map(([dx, dy]) => textBox(Math.abs(dy) > 6 ? Math.min(Math.max(p.x + dx, left + 3), W - tw) : p.x + dx, p.y + dy, tw))
      .filter((b) => b.x >= left && b.x + tw <= W && b.y >= 0 && b.base < top + H);
    return { ...p, str, spots };
  });
  const n0 = labels.mark();
  let best = [];
  [() => 0, (a, b) => a.x - b.x, (a, b) => b.x - a.x, (a, b) => a.y - b.y, (a, b) => b.y - a.y].forEach((by) => {
    if (best.length === named.length) return;
    labels.back(n0);
    const got = named.slice().sort((a, b) => Number(m.lit[b.r]) - Number(m.lit[a.r]) || by(a, b)).map((p) => ({ p, at: labels.take(p.spots) || (m.lit[p.r] && p.spots[0]) })).filter((z) => z.at);
    if (got.length > best.length) best = got;
  });
  best.forEach(({ p, at }) => g.text.append(s('text', { x: at.x, y: at.base, class: `ch-val is-name${m.lit[p.r] ? ' is-lit' : ''}` }, p.str)));
  const note = (ax, key) => (ax.min > 0 ? t(key, { v: fmtTick(ax.min, ax.step, ax.pct) }) : null);
  return { height: top + H + 24, layers: [g.grid, g.marks, g.text], notes: [note(Y, 'chart.starts_y'), note(X, 'chart.starts_x')].filter(Boolean),
    hit: (px, py) => { const near = pts.map((p) => ({ r: p.r, d: Math.hypot(p.x - px, p.y - py) })).sort((a, b) => a.d - b.d)[0]; return near && near.d < 32 ? near.r : -1; },
    focus: (r) => ({ x: pts[r].x - 11, y: pts[r].y - 11, w: 22, h: 22, r: 11 }) };
}

// ---------- the same numbers in words and as a table ----------
function summaryOf(m, title) {
  const { spec } = m;
  const parts = [];
  if (spec.type === 'scatter') {
    m.series.forEach((x) => { const c = x.cells.slice().sort((a, b) => a.v - b.v); parts.push(t('chart.sum_range', { series: x.name, a: fmtCell(c[0]), b: fmtCell(c[c.length - 1]) })); });
  } else if (m.steps) {
    const last = m.steps[m.steps.length - 1];
    parts.push(t('chart.sum_trend', { series: m.series[0].name, a: `${m.cats[0]} ${fmtCell(m.series[0].cells[0])}`, b: `${m.cats[m.cats.length - 1]} ${fmt(last.to, { dec: m.series[0].dec, pct: m.series[0].pct })}` }));
  } else {
    m.series.forEach((x) => {
      const at = (r) => `${m.cats[r]} ${fmtCell(x.cells[r])}`;
      if (spec.type === 'line') { parts.push(t('chart.sum_trend', { series: x.name, a: at(0), b: at(m.cats.length - 1) })); return; }
      const v = x.cells.map((c) => c.v);
      parts.push(t('chart.sum_extremes', { series: x.name, max: at(v.indexOf(Math.max(...v))), min: at(v.lastIndexOf(Math.min(...v))) }));
    });
  }
  return `${title ? `${title}. ` : ''}${t(`chart.type.${spec.type}`)}${spec.unit ? ` (${spec.unit})` : ''}, ${t(spec.type === 'scatter' ? 'chart.n_points' : 'chart.n_rows', { count: m.cats.length })}. ${parts.join('; ')}.`;
}
/** Table lines for md.js: drawing order, numbers in the page language, totals and cumulative % worked out. */
function tableLines(m) {
  const { spec } = m;
  const row = (cells) => `| ${cells.join(' | ')} |`;
  const head = spec.head.concat(m.cum ? [t('chart.cumulative')] : []);
  return [row(head), row(head.map(() => '---'))].concat(m.cats.map((c, r) => {
    const st = m.steps && m.steps[r];
    if (st && st.total) return row([`**${c}**`, `**${fmt(st.to, { dec: m.series[0].dec, pct: m.series[0].pct })}**`]);
    return row([c].concat(m.series.map((x) => fmtCell(x.cells[r])), m.cum ? [fmtCum(m.cum[r])] : []));
  }));
}

function tipContent(m, r) {
  const { spec } = m;
  const line = (cls, value, name) => h('span', { class: 'ch-tip-row' }, cls ? h('i', { class: `ch-tip-key ${cls}` }) : null, h('b', { text: value }), h('span', { text: name }));
  const rows = [];
  if (m.steps) {
    const st = m.steps[r];
    if (!st.total) rows.push(line(stepClass(m, r).replace(' is-dim', ''), fmtCell(m.series[0].cells[r], !st.first), m.series[0].name));
    if (!st.first) rows.push(line('ch-ct', fmt(st.to, { dec: m.series[0].dec, pct: m.series[0].pct }), t('chart.running')));
  } else m.series.forEach((x) => rows.push(line(spec.type === 'scatter' ? '' : markClass(m, x.i, r).replace(' is-dim', ''), fmtCell(x.cells[r]), x.name)));
  if (m.cum) rows.push(line('ch-c2', fmtCum(m.cum[r]), t('chart.cumulative')));
  return [h('span', { class: 'ch-tip-h', text: m.cats[r] }), rows];
}

// ---------- the block on the page ----------
/**
 * @param {object} spec  from parseChart (spec.ok)
 * @param {object} o  title: the exhibit title · key: stable name of this chart (keeps "numbers open" over a redraw)
 *   · table(lines, {caption}): md.js's table builder
 */
export function chartView(spec, { title = '', key = '', table }) {
  const m = model(spec);
  const kept = memory.get(key) || {};
  const keep = (patch) => { if (key) { Object.assign(kept, patch); memory.set(key, kept); } };
  const titles = valueTitles(m);
  const headBox = h('div', { class: 'ch-axes', 'aria-hidden': 'true' });
  const plot = h('div', { class: 'ch-plot' });
  const foot = h('p', { class: 'ch-xtitle', 'aria-hidden': 'true' });
  const notes = h('p', { class: 'ch-note' });
  const tip = h('div', { class: 'ch-tip', 'aria-hidden': 'true', hidden: true });
  const aria = summaryOf(m, title);
  let current = null; let width = 0; let mark = null;
  if (kept.height) plot.style.minHeight = `${kept.height}px`;

  function draw() {
    const W = Math.floor(plot.clientWidth);
    if (!W) return;
    width = W;
    const w = measurer(plot);
    const lying = needsRows(m, W, w);
    current = spec.type === 'scatter' ? drawScatter(m, W, w) : lying ? drawRows(m, W, w) : drawColumns(m, W, w);
    mark = s('rect', { class: 'ch-hover', visibility: 'hidden' });
    const svg = s('svg', { role: 'img', 'aria-label': aria, class: 'ch-svg', width: W, height: current.height, viewBox: `0 0 ${W} ${Math.round(current.height)}`, focusable: 'false', 'data-lying': lying ? 'true' : null }, mark, current.layers);
    render(plot, svg, tip);
    plot.style.minHeight = '';
    keep({ height: Math.round(current.height) });
    // axis titles: on lying bars the values run along the bottom and the names down the side
    render(headBox, lying ? h('span', { text: spec.xTitle }) : [h('span', { text: titles.left }), h('span', { text: titles.right })]);
    headBox.hidden = lying ? !spec.xTitle : !(titles.left || titles.right);
    foot.textContent = spec.type === 'scatter' ? (spec.xTitle || spec.head[1]) : lying ? titles.left : spec.xTitle;
    foot.hidden = !foot.textContent;
    notes.textContent = current.notes.join(' ');
    notes.hidden = !current.notes.length;
    hide();
  }
  // Pointer read-out. It only repeats what the table says, so it is not offered to the keyboard or screen readers.
  function hide() { tip.hidden = true; if (mark) mark.setAttribute('visibility', 'hidden'); }
  function point(e) {
    if (!current) return;
    const box = plot.getBoundingClientRect();
    const r = current.hit(e.clientX - box.left, e.clientY - box.top);
    if (r < 0) { hide(); return; }
    const f = current.focus(r);
    Object.entries({ x: f.x, y: f.y, width: f.w, height: f.h, rx: f.r || 4, visibility: 'visible' }).forEach(([k, v]) => mark.setAttribute(k, v));
    render(tip, tipContent(m, r));
    tip.hidden = false;
    const tw = tip.offsetWidth; const th = tip.offsetHeight;
    const mid = current.rows ? e.clientX - box.left : f.x + f.w / 2;
    tip.style.left = `${Math.max(0, Math.min(box.width - tw, mid - tw / 2))}px`;
    const above = e.clientY - box.top - th - 14;
    tip.style.top = `${above >= -8 ? above : e.clientY - box.top + 18}px`;
  }
  plot.addEventListener('pointermove', point);
  plot.addEventListener('pointerdown', point);
  plot.addEventListener('pointerleave', hide);
  new ResizeObserver(() => { if (Math.floor(plot.clientWidth) !== width) draw(); }).observe(plot);
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { if (width) draw(); });

  // the numbers
  const box = h('div', { class: 'ch-numbers', id: `ch-n-${seq += 1}` }, table(tableLines(m), { caption: title }));
  let toggle = null;
  if (spec.table === 'toggle') {
    const label = h('span');
    toggle = h('button', { type: 'button', class: 'ch-toggle', 'aria-controls': box.id, 'data-fk': key ? `ch|${key}` : null }, label);
    const paint = (open) => { toggle.setAttribute('aria-expanded', String(open)); label.textContent = t(open ? 'chart.hide_numbers' : 'chart.show_numbers'); box.hidden = !open; };
    toggle.addEventListener('click', () => { const open = box.hidden; paint(open); keep({ open }); });
    paint(!!kept.open);
  } else if (spec.table === 'hidden') {
    box.classList.add('sr-only');
    box.querySelectorAll('[tabindex]').forEach((el) => el.removeAttribute('tabindex')); // nothing invisible in the tab order
  }
  return h('div', { class: 'ch', 'data-type': spec.type }, legendEl(legendOf(m)), headBox, plot, foot, notes, toggle, box);
}

/** A block that cannot be drawn: a short note and the numbers as typed, never the raw block. */
export function chartFailed(spec, { title = '', table }) {
  return h('div', { class: 'ch ch-fail' }, h('p', { class: 'ch-fail-note', text: t(spec.tableLines.length ? 'chart.failed' : 'chart.failed_bare') }),
    spec.tableLines.length ? table(spec.tableLines, { caption: title }) : null);
}
