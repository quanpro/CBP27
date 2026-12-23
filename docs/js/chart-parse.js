// Chart blocks in baseline exhibits (specs/19 F33, format in specs/22 §6): the parser, the EN/VI
// comparison and the number formatting. Pure functions, no DOM.
// This file is the only source: tools/bundle_backend.mjs copies it into backend/Chart.gs, so the Hub
// that draws a chart and the Sheet menu "Validate items / courses" that checks it follow the same rules.
// Keep it free of imports, and keep `export` at the start of a line (the copy removes it).

export const CHART_TYPES = ['bar', 'hbar', 'stacked', 'line', 'combo', 'pareto', 'scatter', 'waterfall'];
export const CHART_MAX_SERIES = 4;
const CHART_MAX_ROWS = 60;
const CHART_OPTIONS = ['type', 'unit', 'x_title', 'y_title', 'labels', 'highlight', 'target', 'line', 'axis2', 'sort', 'y_min', 'table'];
const CHART_CHOICES = { labels: ['on', 'off'], sort: ['none', 'desc'], table: ['toggle', 'show', 'hidden'] };
/** Options that mean something only for some types (the others work for every type). */
const CHART_ONLY_FOR = { line: ['combo'], axis2: ['combo', 'line'], sort: ['bar', 'hbar', 'stacked', 'combo', 'pareto'], y_min: ['bar', 'hbar', 'stacked', 'line', 'combo', 'scatter', 'waterfall'] };
const CHART_NUMBER = /^-?\d+(\.\d+)?%?$/;
const CHART_FENCE = /^\s*`{3,}\s*(.*?)\s*$/;
const CHART_ROW = /^\s*\|.*\|\s*$/;
const CHART_ROW_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const chartPlain = (s) => String(s == null ? '' : s).replace(/\*\*|==/g, '').replace(/\s+/g, ' ').trim();
const chartKey = (s) => chartPlain(s).normalize('NFC').toLowerCase();
const chartRound = (x) => Math.round(x * 1e9) / 1e9; // 0.1 + 0.2 → 0.3
function chartCells(line) {
  let x = line.trim();
  if (x.charAt(0) === '|') x = x.slice(1);
  if (x.charAt(x.length - 1) === '|') x = x.slice(0, -1);
  return x.split('|').map((c) => c.trim());
}

/**
 * Splits exhibit text at its ``` fences → [{kind: 'md', text} | {kind: 'chart', lang, lines, closed}].
 * A fence without its closing ``` ends after its table, so the text below it is still shown as text.
 */
export function splitChartFences(md) {
  const lines = String(md == null ? '' : md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let text = [];
  const flush = () => { if (text.some((l) => l.trim())) out.push({ kind: 'md', text: text.join('\n') }); text = []; };
  let i = 0;
  while (i < lines.length) {
    const open = CHART_FENCE.exec(lines[i]);
    if (!open) { text.push(lines[i]); i += 1; continue; }
    flush();
    let end = -1;
    for (let k = i + 1; k < lines.length && end < 0; k += 1) {
      const f = CHART_FENCE.exec(lines[k]);
      if (f) { if (f[1]) break; end = k; } // another opening fence: this one was never closed
    }
    const closed = end >= 0;
    if (!closed) {
      end = i + 1;
      while (end < lines.length && !CHART_FENCE.test(lines[end]) && !CHART_ROW.test(lines[end]) && (!lines[end].trim() || /^\s*\w+\s*:/.test(lines[end]))) end += 1;
      while (end < lines.length && CHART_ROW.test(lines[end])) end += 1;
    }
    out.push({ kind: 'chart', lang: open[1].toLowerCase(), lines: lines.slice(i + 1, end), closed });
    i = closed ? end + 1 : end;
  }
  flush();
  return out;
}

/** '-40' → {v: -40, pct: false, dec: 0}; '95.5%' → {v: 95.5, pct: true, dec: 1}; anything else → null. */
export function parseChartNumber(s) {
  const x = String(s == null ? '' : s).trim();
  if (!CHART_NUMBER.test(x)) return null;
  const pct = x.charAt(x.length - 1) === '%';
  const digits = pct ? x.slice(0, -1) : x;
  const dot = digits.indexOf('.');
  return { v: Number(digits), pct, dec: dot < 0 ? 0 : digits.length - dot - 1 };
}

/** Formats a number for the page language: EN 1,200 · 3.1; VI 1.200 · 3,1. `dec` fixes the decimals. */
export function formatChartNumber(v, lang, opts) {
  const o = opts || {};
  const dec = o.dec === undefined ? null : o.dec;
  const abs = Math.abs(v);
  const s = dec === null ? String(chartRound(abs)) : (Math.round(chartRound(abs * 10 ** dec)) / 10 ** dec).toFixed(dec);
  const parts = s.split('.');
  const vi = lang === 'vi';
  const whole = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, vi ? '.' : ',');
  const body = whole + (parts[1] ? (vi ? ',' : '.') + parts[1] : '');
  const zero = !/[1-9]/.test(s);
  return (v < 0 && !zero ? '-' : (o.plus && !zero ? '+' : '')) + body + (o.pct ? '%' : '');
}

/**
 * One chart block → a spec the page can draw.
 * @param {{lang: string, lines: string[], closed: boolean}} block from splitChartFences
 * @returns {{ok, errors: string[], warnings: string[], type, unit, xTitle, yTitle, labels, highlight: number[], target, line: number[],
 *   axis2: number[], sort, yMin, table, head: string[], cats: string[], series: [{name, pct, dec, cells}],
 *   rows: string[][], tableLines: string[]}}
 *   highlight = row numbers, line / axis2 = series numbers. cells: [{v, pct, dec}] or {total: true} (waterfall).
 */
export function parseChart(block) {
  const errors = [];
  const warnings = [];
  const err = (m) => { errors.push(m); };
  const opts = {};
  const tableLines = [];
  if (block.lang !== 'chart') err('unknown block "```' + block.lang + '": write ```chart');
  if (!block.closed) err('the closing ``` line is missing');
  block.lines.forEach((line) => {
    if (!line.trim()) return;
    if (line.trim().charAt(0) === '|') { tableLines.push(line.trim()); return; }
    const m = /^\s*([^:|]+?)\s*:\s*(.*?)\s*$/.exec(line);
    if (!m) { err('line not understood: "' + line.trim() + '"'); return; }
    const key = m[1].toLowerCase();
    if (CHART_OPTIONS.indexOf(key) < 0) { err('unknown option "' + m[1] + '" (use ' + CHART_OPTIONS.join(', ') + ')'); return; }
    if (Object.prototype.hasOwnProperty.call(opts, key)) { err('option ' + key + ' is written twice'); return; }
    opts[key] = m[2];
  });
  const spec = {
    ok: false, errors, warnings, type: String(opts.type || '').toLowerCase(), unit: chartPlain(opts.unit), xTitle: chartPlain(opts.x_title), yTitle: chartPlain(opts.y_title),
    labels: '', highlight: [], target: null, line: [], axis2: [], sort: 'none', yMin: null, table: 'toggle',
    head: [], cats: [], series: [], rows: [], tableLines,
  };
  const known = CHART_TYPES.indexOf(spec.type) >= 0;
  if (!spec.type) err('type is missing (use ' + CHART_TYPES.join(', ') + ')');
  else if (!known) err('unknown type "' + opts.type + '" (use ' + CHART_TYPES.join(', ') + ')');
  Object.keys(CHART_CHOICES).forEach((k) => {
    if (!opts[k]) return;
    const v = opts[k].toLowerCase();
    if (CHART_CHOICES[k].indexOf(v) < 0) err(k + ' must be ' + CHART_CHOICES[k].join(' or ') + ', not "' + opts[k] + '"');
    else spec[k] = v;
  });
  Object.keys(CHART_ONLY_FOR).forEach((k) => {
    if (known && opts[k] && CHART_ONLY_FOR[k].indexOf(spec.type) < 0) err('option ' + k + ' does not work with type ' + spec.type);
  });

  // ---- the table
  const rows = tableLines.map(chartCells);
  if (rows.length < 3 || !CHART_ROW_SEP.test(tableLines[1])) {
    err('the table needs a header row, a |---|---| row and at least one data row');
    return spec;
  }
  const head = rows[0].map(chartPlain);
  const data = rows.slice(2);
  spec.head = head;
  spec.rows = data;
  const shape = { pareto: 2, waterfall: 2, scatter: 3 }[spec.type];
  if (shape && head.length !== shape) {
    err({ pareto: 'a pareto needs 2 columns: category and one series', waterfall: 'a waterfall needs 2 columns: step and value', scatter: 'a scatter needs 3 columns: label, x and y' }[spec.type] + ' (now ' + head.length + ')');
  } else if (head.length < 2) err('the table needs a category column and at least one number column');
  if (!shape && head.length - 1 > CHART_MAX_SERIES) err('at most ' + CHART_MAX_SERIES + ' series (number columns), now ' + (head.length - 1));
  if (data.length > CHART_MAX_ROWS) err('at most ' + CHART_MAX_ROWS + ' rows, now ' + data.length);
  head.slice(1).forEach((x, i) => { if (!x) err('column ' + (i + 2) + ' has no name'); });
  let even = true;
  data.forEach((r, i) => {
    if (r.length !== head.length) { even = false; err('row ' + (i + 1) + ' has ' + r.length + ' cells, the header has ' + head.length); return; }
    if (!chartPlain(r[0])) err('row ' + (i + 1) + ' has no name in the first column');
  });
  const cellError = (raw, i, c) => err('row ' + (i + 1) + ', column "' + head[c + 1] + '": ' + (raw ? '"' + raw + '" is not a plain number (write 1200, 3.1, -40 or 95%)' : 'the cell is empty, write a number'));
  const isTotal = (raw) => spec.type === 'waterfall' && raw.toLowerCase() === 'total';
  if (!even) { // still name the numbers that need fixing, so one look at the list is enough
    data.forEach((r, i) => { if (r.length === head.length) r.slice(1).forEach((raw, c) => { if (!isTotal(raw) && !parseChartNumber(raw)) cellError(raw, i, c); }); });
    return spec;
  }
  spec.cats = data.map((r) => chartPlain(r[0]));
  spec.series = head.slice(1).map((name, c) => {
    const cells = data.map((r, i) => {
      const raw = r[c + 1];
      if (isTotal(raw)) return { total: true };
      const n = parseChartNumber(raw);
      if (!n) cellError(raw, i, c);
      else if (/^-?[1-9]\d{0,2}\.\d{3}%?$/.test(raw)) warnings.push('row ' + (i + 1) + ', column "' + name + '": ' + raw + ' is read as ' + n.v + ' (a dot is the decimal point); write ' + raw.replace('.', '') + ' if you mean thousands');
      return n || { v: 0, pct: false, dec: 0 };
    });
    const nums = cells.filter((x) => !x.total);
    const pct = nums.some((x) => x.pct);
    if (pct && nums.some((x) => !x.pct)) err('column "' + name + '" mixes numbers with % and without %');
    return { name, pct, dec: nums.reduce((d, x) => Math.max(d, x.dec), 0), cells };
  });
  const all = spec.series.reduce((l, s) => l.concat(s.cells), []).filter((x) => !x.total).map((x) => x.v);

  // ---- options that name a row or a series, or that depend on the numbers
  const names = (value) => String(value || '').split(';').map(chartPlain).filter(Boolean);
  const find = (key, list, what) => names(opts[key]).map((n) => {
    const at = list.map(chartKey).indexOf(chartKey(n));
    if (at < 0) err(key + ': "' + n + '" is not a ' + what + ' of the table');
    return at;
  }).filter((x) => x >= 0);
  spec.highlight = find('highlight', spec.cats, 'category');
  const seriesNames = spec.series.map((s) => s.name);
  if (spec.type === 'combo') {
    if (spec.series.length < 2) err('a combo needs at least two series');
    spec.line = opts.line ? find('line', seriesNames, 'series') : [spec.series.length - 1];
    if (spec.series.length > 1 && spec.line.length >= spec.series.length) err('a combo needs at least one series drawn as bars (use type line when every series is a line)');
  }
  if (spec.type === 'line') {
    spec.line = spec.series.map((s, i) => i);
    if (data.length < 2) err('a line needs at least two rows');
  }
  if (opts.axis2 && (spec.type === 'combo' || spec.type === 'line')) {
    spec.axis2 = find('axis2', seriesNames, 'series');
    if (spec.axis2.length && spec.axis2.length >= spec.series.length) err('axis2: at least one series must stay on the left axis');
  }
  if (spec.type !== 'scatter') {
    [0, 1].forEach((side) => {
      const on = spec.series.filter((s, i) => (spec.axis2.indexOf(i) >= 0 ? 1 : 0) === side);
      if (on.some((s) => s.pct) && on.some((s) => !s.pct)) err('series with % and without % share the ' + (side ? 'right' : 'left') + ' axis' + (spec.type === 'combo' || spec.type === 'line' ? ' (move one with axis2)' : ''));
    });
  }
  if (opts.target) {
    const parts = opts.target.split('|');
    const n = parseChartNumber(parts[0]);
    if (!n || parts.length > 2) err('target must be a plain number, then optionally | and a label, not "' + opts.target + '"');
    else spec.target = { v: n.v, pct: n.pct, dec: n.dec, label: chartPlain(parts[1]) };
  }
  if (spec.type === 'pareto') {
    spec.sort = 'desc';
    if (all.some((v) => v < 0)) err('a pareto cannot have negative numbers');
    else if (!all.some((v) => v > 0)) err('a pareto needs at least one number above 0');
  }
  if (spec.type === 'waterfall') {
    if (spec.series[0] && spec.series[0].cells[0].total) err('the first row of a waterfall must be a number, not total');
    if (data.length < 2) err('a waterfall needs at least two rows');
  }
  if (opts.y_min) {
    const n = parseChartNumber(opts.y_min);
    if (!n) err('y_min must be a plain number, not "' + opts.y_min + '"');
    else if (!errors.length) {
      const low = chartLowest(spec);
      if (n.v > low) err('y_min ' + opts.y_min + ' is above the smallest value on the axis (' + low + ')');
      else spec.yMin = n.v;
    }
  }
  spec.ok = !errors.length;
  return spec;
}

/** The lowest point the main value axis has to show (y_min must not be above it). */
function chartLowest(spec) {
  const vals = (s) => s.cells.map((c) => c.v);
  if (spec.type === 'waterfall') return Math.min(...waterfallSteps(spec).map((s) => Math.min(s.to, s.total || s.first ? s.to : s.from)));
  if (spec.type === 'scatter') return Math.min(...vals(spec.series[1]));
  if (spec.type === 'stacked') return Math.min(...spec.cats.map((c, i) => Math.min(spec.series[0].cells[i].v, ...spec.series.map((s) => s.cells[i].v).filter((v) => v < 0))));
  return Math.min(...spec.series.filter((s, i) => spec.axis2.indexOf(i) < 0).reduce((l, s) => l.concat(vals(s)), []));
}

/** Waterfall rows with their running level: [{from, to, delta, total, first}]. The first row is the opening level. */
export function waterfallSteps(spec) {
  let level = 0;
  return spec.series[0].cells.map((c, i) => {
    if (c.total) return { from: 0, to: level, delta: level, total: true, first: false };
    const from = level;
    level = chartRound(level + c.v);
    return { from, to: level, delta: c.v, total: false, first: i === 0 };
  });
}

/** Row order after `sort` (a pareto is always sorted): row numbers, largest first value first; ties keep the Sheet order. */
export function chartOrder(spec) {
  const idx = spec.cats.map((c, i) => i);
  if (spec.sort !== 'desc') return idx;
  const size = (i) => (spec.type === 'stacked' ? spec.series.reduce((t, s) => t + s.cells[i].v, 0) : spec.series[0].cells[i].v);
  return idx.sort((a, b) => size(b) - size(a) || a - b);
}

/** Cumulative % of a pareto, in drawing order (100 at the end). */
export function paretoCumulative(spec) {
  const v = chartOrder(spec).map((i) => spec.series[0].cells[i].v);
  const sum = v.reduce((a, b) => a + b, 0);
  let run = 0;
  return v.map((x) => { run += x; return chartRound((100 * run) / sum); });
}

/** Every chart block of one text, parsed. */
export function chartBlocks(md) {
  return splitChartFences(md).filter((b) => b.kind === 'chart').map(parseChart);
}

/**
 * Checks the chart blocks of one exhibit: each block on its own, then EN against VI (same count, types and
 * numbers; names and titles may differ). An empty md_vi is not compared: the page then shows the English text.
 * @returns {{errors: string[], warnings: string[]}}
 */
export function chartProblems(mdEn, mdVi) {
  const errors = [];
  const warnings = [];
  const en = chartBlocks(mdEn);
  const vi = chartBlocks(mdVi);
  const name = (lang, list, i) => 'md_' + lang + ' chart' + (list.length > 1 ? ' ' + (i + 1) : '');
  en.forEach((c, i) => c.errors.forEach((e) => errors.push(name('en', en, i) + ': ' + e)));
  vi.forEach((c, i) => c.errors.forEach((e) => errors.push(name('vi', vi, i) + ': ' + e)));
  en.forEach((c, i) => c.warnings.forEach((e) => warnings.push(name('en', en, i) + ': ' + e)));
  vi.forEach((c, i) => c.warnings.forEach((e) => warnings.push(name('vi', vi, i) + ': ' + e)));
  if (!String(mdVi == null ? '' : mdVi).trim()) return { errors, warnings };
  if (en.length !== vi.length) {
    errors.push('md_en has ' + en.length + ' chart(s), md_vi has ' + vi.length);
    return { errors, warnings };
  }
  en.forEach((a, i) => {
    const b = vi[i];
    const where = 'chart' + (en.length > 1 ? ' ' + (i + 1) : '');
    if (a.type !== b.type) { errors.push(where + ': type differs between EN (' + (a.type || 'none') + ') and VI (' + (b.type || 'none') + ')'); return; }
    if (!a.ok || !b.ok) return; // the block's own errors come first
    if (a.rows.length !== b.rows.length || a.series.length !== b.series.length) {
      errors.push(where + ': EN has ' + a.rows.length + ' rows × ' + a.series.length + ' series, VI has ' + b.rows.length + ' × ' + b.series.length);
      return;
    }
    const num = (c) => (c.total ? 'total' : c.v + (c.pct ? '%' : ''));
    a.series.forEach((s, c) => s.cells.forEach((x, r) => {
      const y = b.series[c].cells[r];
      if (num(x) !== num(y)) errors.push(where + ', row ' + (r + 1) + ', column ' + (c + 2) + ': EN ' + num(x) + ', VI ' + num(y));
    }));
    const tgt = (t) => (t ? num(t) : 'none');
    if (tgt(a.target) !== tgt(b.target)) errors.push(where + ': target differs between EN (' + tgt(a.target) + ') and VI (' + tgt(b.target) + ')');
    if (a.yMin !== b.yMin) errors.push(where + ': y_min differs between EN and VI');
    ['highlight', 'line', 'axis2'].forEach((k) => { if (a[k].slice().sort().join() !== b[k].slice().sort().join()) warnings.push(where + ': ' + k + ' points to different rows or series in EN and VI'); });
    ['labels', 'sort', 'table'].forEach((k) => { if (a[k] !== b[k]) warnings.push(where + ': ' + k + ' differs between EN and VI'); });
  });
  return { errors, warnings };
}
