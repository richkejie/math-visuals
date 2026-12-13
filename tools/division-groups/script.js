// Division as sharing into groups. a ÷ b can mean two things:
//   "into groups of b": how many groups of b can the counters make?
//   "into b groups":    how many counters does each of b equal groups get?
// Either way the counters sit still in an even grid, and a border is drawn round each group in
// turn. Where they fit, the counters form an a ÷ b by b array, so the two meanings are the same
// grid with the borders going opposite ways: rows in one, columns in the other.
// Only divisions that come out even are allowed for now.

const VW = 720;                // the drawing, in SVG units
const VH = 460;
const PAD = 20;
const LABEL = 30;              // room above and to the left of the grid for the group labels
const A_MAX = 100;
const C_MAX = 44;              // biggest counter cell
const ARRAY_MIN = 24;          // smallest cell for which the plain array is used
const BORDER_MS = 550;         // drawing one group's border
const PAUSE_MS = 300;          // between groups
const MAX_TOTAL_MS = 14000;    // many groups speed up to fit in about this long

const $ = (id) => document.getElementById(id);
const state = {
  a: 30,
  b: 10,
  mode: 'size',                // 'size': into groups of b; 'count': into b groups
  ok: true,                    // whether the division typed is one the tool can show
  time: 0,
  playing: false,
  started: false,
  raf: 0,
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (t) => t * t * (3 - 2 * t);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// How many groups, and how many in each.
function shape() {
  const { a, b, mode } = state;
  return mode === 'size' ? { groups: a / b, each: b } : { groups: b, each: a / b };
}

// ---------- Layout ----------

const AREA_W = VW - 2 * PAD - LABEL;
const AREA_H = VH - 2 * PAD - LABEL;

// A grid of `rows` × `cols` cells of size c, centred in the drawing below and right of the labels.
function place(rows, cols, c) {
  return { c, rows, cols, x0: PAD + LABEL + (AREA_W - cols * c) / 2, y0: PAD + LABEL + (AREA_H - rows * c) / 2 };
}

// A group's box: the cells from (row, col), h rows by w columns, pulled in a little so
// neighbouring borders don't sit on top of each other.
function box(g, row, col, h, w, labelAt) {
  const inset = 0.06 * g.c;
  const x = g.x0 + col * g.c;
  const y = g.y0 + row * g.c;
  const slots = [];
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) slots.push({ x: x + (j + 0.5) * g.c, y: y + (i + 0.5) * g.c });
  const label = labelAt === 'top' ? { x: x + (w * g.c) / 2, y: y - 14 } : labelAt === 'left' ? { x: x - 16, y: y + (h * g.c) / 2 } : null;
  return { x: x + inset, y: y + inset, w: w * g.c - 2 * inset, h: h * g.c - 2 * inset, slots, label };
}

// The array: a ÷ b by b, whichever way round gives bigger counters. Groups of b run one way and
// the b groups run the other. Returns null if the counters would be too small.
function arrayLayout() {
  const { a, b, mode } = state;
  const q = a / b;
  const fit = (rows, cols) => Math.min(AREA_W / cols, AREA_H / rows, C_MAX);
  const tall = fit(q, b) >= fit(b, q);    // q rows of b: each row is a group of b
  const [rows, cols] = tall ? [q, b] : [b, q];
  const g = place(rows, cols, fit(rows, cols));
  if (g.c < ARRAY_MIN) return null;
  // Rows of the grid are groups when they hold what one group needs.
  const rowLen = cols;
  const each = mode === 'size' ? b : q;
  const byRows = rowLen === each && (tall ? mode === 'size' : mode === 'count');
  const boxes = byRows
    ? Array.from({ length: rows }, (_, k) => box(g, k, 0, 1, cols, 'left'))
    : Array.from({ length: cols }, (_, k) => box(g, 0, k, rows, 1, 'top'));
  return { ...g, boxes, array: true };
}

// Otherwise each group is a block of h rows by w columns, and the blocks tile one rectangle.
// Of all the ways to do that, use the one with the biggest counters, preferring the groups side
// by side in one row, where each can have its label above it.
function tiledLayout() {
  const { groups, each } = shape();
  let best = null;
  for (let h = 1; h <= each; h++) {
    if (each % h) continue;
    const w = each / h;
    for (let gCols = 1; gCols <= groups; gCols++) {
      if (groups % gCols) continue;
      const gRows = groups / gCols;
      const c = Math.min(AREA_W / (gCols * w), AREA_H / (gRows * h), C_MAX);
      const score = c * (gRows === 1 ? 1.15 : 1);
      if (!best || score > best.score) best = { c, score, h, w, gCols, gRows };
    }
  }
  const { c, h, w, gCols, gRows } = best;
  const g = place(gRows * h, gCols * w, c);
  const boxes = Array.from({ length: groups }, (_, k) => box(g, Math.floor(k / gCols) * h, (k % gCols) * w, h, w, gRows === 1 ? 'top' : null));
  return { ...g, boxes, array: false };
}

const layout = () => arrayLayout() || tiledLayout();

// ---------- Timeline ----------
// One border after another, sped up if there are many groups.

function timeline() {
  const { groups } = shape();
  const speed = Math.min(1, MAX_TOTAL_MS / (groups * (BORDER_MS + PAUSE_MS)));
  const stepMs = (BORDER_MS + PAUSE_MS) * speed;
  const draw = Math.max(200, BORDER_MS * speed);
  const stepStart = (k) => k * stepMs;
  return { steps: groups, stepMs, stepStart, draw, end: stepStart(groups - 1) + draw };
}

// ---------- Drawing ----------

function el(parent, tag, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (text !== undefined) node.textContent = text;
  $(parent).append(node);
  return node;
}

// The counters stay in their grid, all red. Each group's border draws round it in turn. Labels number the groups ("groups of b") or give
// how many are in each ("b groups").
function draw() {
  ['boxes', 'counters', 'labels'].forEach((id) => $(id).replaceChildren());
  if (!state.ok) {
    ['caption', 'result', 'check'].forEach((id) => { $(id).textContent = ''; });
    return;
  }
  const L = layout();
  const T = timeline();
  const time = state.started ? state.time : -1;
  const r = L.c * 0.32;
  const showLabels = L.c >= 16;
  let done = 0;
  L.boxes.forEach((bx, k) => {
    const p = clamp((time - T.stepStart(k)) / T.draw, 0, 1);
    if (p >= 1) done++;
    bx.slots.forEach((pt) => el('counters', 'circle', { class: 'counter', cx: pt.x, cy: pt.y, r }));
    if (p <= 0) return;
    el('boxes', 'rect', {
      class: 'border', x: bx.x, y: bx.y, width: bx.w, height: bx.h, rx: Math.min(10, L.c * 0.35),
      pathLength: 1, 'stroke-dasharray': `${ease(p)} 1`,
    });
    if (showLabels && bx.label && p >= 1) {
      el('labels', 'text', { class: 'box-label', x: bx.label.x, y: bx.label.y }, state.mode === 'size' ? String(k + 1) : String(bx.slots.length));
    }
  });
  text(T, time, done, L);
}

// ---------- Text ----------

function text(T, time, done, L) {
  const { a, b, mode } = state;
  const q = a / b;
  const size = mode === 'size';
  const grid = `The counters are laid out in an even grid: ${plural(L.rows, 'row')} of ${L.cols}.`;
  let caption;
  if (time < 0) {
    caption = size
      ? `Share ${plural(a, 'counter')} into groups of ${b}. How many groups can you make? ${grid} Press → to mark the groups.`
      : `Share ${plural(a, 'counter')} equally into ${plural(b, 'group')}. How many go in each group? ${grid} Press → to mark the groups.`;
  } else if (time >= T.end) {
    caption = size
      ? `Count the groups: ${a} counters make <b>${plural(q, 'group')} of ${b}</b>, so ${a} ÷ ${b} = ${q}.`
      : `Count the counters in one group: each of the ${b} groups gets <b>${q}</b>, so ${a} ÷ ${b} = ${q}.`;
  } else if (size) {
    const left = a - done * b;
    caption = `Draw a border round a group of ${b}. ${done === 1 ? '1 group' : `${done} groups`} so far, with ${plural(left, 'counter')} not in a group yet.`;
  } else {
    const step = clamp(Math.floor(time / T.stepMs), 0, T.steps - 1);
    caption = `Draw a border round group ${step + 1}. Every group is the same size, so each has the same number of counters. ` +
      `${done} of ${b} marked so far.`;
  }
  $('caption').innerHTML = caption;
  const finished = time >= T.end;
  const other = size ? `“Into ${plural(b, 'group')}”` : `“Into groups of ${b}”`;
  const tryIt = L.array
    ? `Try ${other} too: it uses the same grid with the borders going the other way, and the answer is the same number.`
    : `Try ${other} too: the answer is the same number.`;
  $('result').textContent = finished ? `${a} ÷ ${b} = ${q}` : '';
  $('check').textContent = !finished ? '' : size
    ? `Check: ${plural(q, 'group')} of ${b} is ${q} × ${b} = ${a}. ${tryIt}`
    : `Check: ${plural(b, 'group')} of ${q} is ${b} × ${q} = ${a}. ${tryIt}`;
}

// ---------- Animation ----------

function stop() {
  cancelAnimationFrame(state.raf);
  state.playing = false;
}

function reset() {
  stop();
  state.started = false;
  state.time = 0;
  draw();
}

function play() {
  if (!state.ok) return;
  reset();
  state.started = true;
  state.playing = true;
  const end = timeline().end;
  const t0 = performance.now();
  const frame = (now) => {
    state.time = now - t0;
    if (state.time >= end) state.playing = false;
    else state.raf = requestAnimationFrame(frame);
    draw();
  };
  state.raf = requestAnimationFrame(frame);
}

// ---------- Inputs ----------

// Reads "30 ÷ 10", "30 / 10" or "30:10". Empty means the example. Returns { a, b } or { error }.
function readSum(raw) {
  const m = /^\s*(\d+)\s*[÷/:]\s*(\d+)\s*$/.exec(raw.trim() || $('sum').placeholder);
  if (!m) return { error: 'Type a division like 30 ÷ 10 (or 30 / 10).' };
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a < 1 || a > A_MAX) return { error: `The number being divided must be from 1 to ${A_MAX}.` };
  if (b === 0) return { error: "You can't divide by 0: there's no way to share into 0 groups, or into groups of 0." };
  const over = a % b;
  if (over) {
    const lo = a - over;
    const hi = lo + b;
    const tries = [lo > 0 ? `${lo} ÷ ${b}` : '', hi <= A_MAX ? `${hi} ÷ ${b}` : ''].filter(Boolean);
    return {
      error: `${a} ÷ ${b} doesn't come out even: it leaves ${over} over. For now, pick a division that does` +
        `${tries.length ? `, like ${tries.join(' or ')}` : ''}.`,
    };
  }
  return { a, b };
}

function readInputs() {
  const r = readSum($('sum').value);
  $('sum').setAttribute('aria-invalid', String(Boolean(r.error)));
  $('error').hidden = !r.error;
  $('error').textContent = r.error || '';
  $('go').disabled = Boolean(r.error);
  state.ok = !r.error;
  if (!r.error) Object.assign(state, { a: r.a, b: r.b });
  $('mode-size').textContent = `Into groups of ${state.b}`;
  $('mode-count').textContent = `Into ${plural(state.b, 'group')}`;
  reset();
}

function syncModes() {
  document.querySelectorAll('#modes button').forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.mode === state.mode)));
}

// ---------- Events ----------

$('sum').addEventListener('input', readInputs);
$('sum').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('go').disabled) play(); });
$('modes').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.mode = btn.dataset.mode;
  syncModes();
  reset();
});
$('go').addEventListener('click', play);
$('reset').addEventListener('click', reset);

syncModes();
readInputs();
