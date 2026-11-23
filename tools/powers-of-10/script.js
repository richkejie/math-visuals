// Multiplying and dividing by powers of 10.
// The decimal point starts at x = 0 (the boundary between ones and tenths).
// A digit in place p (value 10^p) sits in the column spanning [-(p+1)·W, -p·W].
// Two modes show the same thing:
//   digits:  the place-value grid stays put and the digits slide k columns left (× 10^k);
//   decimal: the digits stay put and the decimal point hops k places right, in arcs below the
//            number (the place-value grid is hidden in this mode).
// Either way a digit's place value after `shift` steps is (its starting place + shift).
// Numbers are kept as strings of digits to avoid floating-point error.

const MIN_POWER = 1;   // 10
const MAX_POWER = 6;   // 1,000,000
const P_MAX = 11;   // hundred billions  (6 digits × 10^6)
const P_MIN = -12;  // trillionths       (6 decimals ÷ 10^6)
const STEP_MS = 550;   // one place-value move (× or ÷ 10)
const PAUSE_MS = 250;  // brief pause between steps

const PLACE_NAMES = new Map([
  [11, ['hundred', 'billions']], [10, ['ten', 'billions']], [9, ['', 'billions']],
  [8, ['hundred', 'millions']], [7, ['ten', 'millions']], [6, ['', 'millions']],
  [5, ['hundred', 'thousands']], [4, ['ten', 'thousands']], [3, ['', 'thousands']],
  [2, ['', 'hundreds']], [1, ['', 'tens']], [0, ['', 'ones']],
  [-1, ['', 'tenths']], [-2, ['', 'hundredths']], [-3, ['', 'thousandths']],
  [-4, ['ten-', 'thousandths']], [-5, ['hundred-', 'thousandths']], [-6, ['', 'millionths']],
  [-7, ['ten-', 'millionths']], [-8, ['hundred-', 'millionths']], [-9, ['', 'billionths']],
  [-10, ['ten-', 'billionths']], [-11, ['hundred-', 'billionths']], [-12, ['', 'trillionths']],
]);

const VALID = /^(\d{1,6}(\.\d{0,6})?|\.\d{1,6})$/;

const $ = (id) => document.getElementById(id);
const numInput = $('num');
const opSeg = $('op');
const modeSeg = $('mode');
const powValue = $('pow-value');
const powUp = $('pow-up');
const powDown = $('pow-down');
const eqBtn = $('eq');
const resetBtn = $('reset');
const errorEl = $('error');
const equationEl = $('equation');
const stage = $('stage');
const chart = $('chart');
const decimalDot = $('decimal-dot');
const cols = $('cols');
const row = $('row');
const startLayer = $('start');
const arcsLayer = $('arcs');

const state = {
  mode: 'decimal', // default; 'digits' or 'decimal': which part moves
  op: 'mul',
  power: 1,       // 10^1 = 10 by default
  number: null,   // { digits: [{d, p}], text }
  range: [0, 0],  // [lowest place, highest place] that must be visible
  arrow: null,    // jump arrow: { from, to, label, kind } — see renderArrow
  raf: 0,         // animation frame for the growing arrow
  dotRaf: 0,      // animation frame for the hopping decimal point
  dotAt: 0,       // where the decimal point is, in columns right of its start
  timers: [],
};

// ---------- Helpers ----------

const leftOf = (p) => `calc(var(--col-w) * ${-(p + 1)})`;

function colWidth() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--col-w')) || 72;
}

function withCommas(text) {
  const [i, f] = text.split('.');
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return f !== undefined ? `${grouped}.${f}` : grouped;
}

function parse(str) {
  str = str.trim();
  if (!VALID.test(str)) return null;
  let [i = '', f = ''] = str.split('.');
  i = i.replace(/^0+/, '') || '0';
  const digits = [];
  [...i].forEach((d, idx) => digits.push({ d, p: i.length - 1 - idx }));
  [...f].forEach((d, idx) => digits.push({ d, p: -(idx + 1) }));
  return { digits, text: f ? `${i}.${f}` : i };
}

// Build a normalized number string from digits at place values.
function toText(digits) {
  const byPlace = new Map(digits.map((x) => [x.p, x.d]));
  const ps = digits.map((x) => x.p);
  const hi = Math.max(0, ...ps);
  const lo = Math.min(0, ...ps);
  let i = '';
  let f = '';
  for (let p = hi; p >= 0; p--) i += byPlace.get(p) ?? '0';
  for (let p = -1; p >= lo; p--) f += byPlace.get(p) ?? '0';
  i = i.replace(/^0+/, '') || '0';
  f = f.replace(/0+$/, '');
  return f ? `${i}.${f}` : i;
}

function digitEl(d, p, extraClass) {
  const el = document.createElement('span');
  el.className = extraClass ? `digit ${extraClass}` : 'digit';
  el.textContent = d;
  el.dataset.p = p;
  el.style.left = leftOf(p);
  return el;
}

function later(ms, fn) {
  state.timers.push(setTimeout(fn, ms));
}

function clearTimers() {
  state.timers.forEach(clearTimeout);
  state.timers = [];
}

// Scale the chart down if the digits would run past the edge of the stage.
function fit(lo, hi) {
  state.range = [lo, hi];
  const W = colWidth();
  const need = Math.max(hi + 1, -lo, 3) * W + W * 0.6;
  const half = stage.clientWidth / 2;
  const scale = Math.min(1, half / need);
  chart.style.transform = `scale(${scale})`;
}

// ---------- Rendering ----------

function buildColumns() {
  for (let p = P_MAX; p >= P_MIN; p--) {
    const col = document.createElement('div');
    const group = p >= 0 ? Math.floor(p / 3) : Math.floor((-p - 1) / 3);
    col.className = `col ${p >= 0 ? 'int' : 'frac'}${group % 2 ? ' alt' : ''}${p === 0 ? ' ones' : ''}`;
    col.style.left = leftOf(p);
    const [top, bottom] = PLACE_NAMES.get(p);
    col.innerHTML = `<div class="col-label"><span>${top || '&nbsp;'}</span><span>${bottom}</span></div>`;
    cols.append(col);
  }
}

function setPower(n) {
  state.power = Math.min(MAX_POWER, Math.max(MIN_POWER, n));
  powValue.textContent = withCommas(String(10 ** state.power));
  powUp.disabled = state.power >= MAX_POWER;
  powDown.disabled = state.power <= MIN_POWER;
}

function updateEquation(result) {
  if (!state.number) {
    equationEl.innerHTML = '';
    return;
  }
  const sym = state.op === 'mul' ? '×' : '÷';
  const answer = result === undefined
    ? '<span class="pending">?</span>'
    : `<span class="result">${withCommas(result)}</span>`;
  equationEl.innerHTML =
    `<span>${withCommas(state.number.text)}</span><span class="op">${sym}</span>` +
    `<span>${withCommas(String(10 ** state.power))}</span><span class="op">=</span>${answer}`;
}

// Show the starting number with no animation.
function renderStart() {
  clearTimers();
  row.style.transition = 'none';
  row.style.transform = 'none';
  cancelAnimationFrame(state.dotRaf);
  decimalDot.style.transform = '';
  state.dotAt = 0;
  chart.classList.toggle('decimal-mode', state.mode === 'decimal');
  row.replaceChildren();
  startLayer.replaceChildren();
  startLayer.classList.remove('show');
  cancelAnimationFrame(state.raf);
  state.arrow = null;
  arcsLayer.replaceChildren();
  eqBtn.disabled = !state.number;
  updateEquation();
  if (!state.number) return;

  state.number.digits.forEach(({ d, p }) => row.append(digitEl(d, p)));
  const ps = state.number.digits.map((x) => x.p);
  fit(Math.min(...ps), Math.max(...ps));
}

function play() {
  if (!state.number) return;
  renderStart();
  void row.offsetWidth; // flush styles so the transition starts from the reset position

  const n = state.power;
  const dirSign = state.op === 'mul' ? 1 : -1; // +1: digits move to higher places (left)
  const k = dirSign * n;
  const start = state.number.digits;
  const startPs = start.map((x) => x.p);
  const endPs = startPs.map((p) => p + k);

  const moveDecimal = state.mode === 'decimal';
  const sym = state.op === 'mul' ? '×' : '÷';

  if (moveDecimal) {
    // Digits stay in their starting columns; the decimal point ends up k columns to the right
    // (left for ÷), which is screen column -k. Keep the digits, the zeros and both decimal
    // positions in view.
    fit(Math.min(0, ...startPs, -k - 1), Math.max(0, ...startPs, -k));
    showDecimalStart();
    // One arrow from where the decimal point started to where it is now.
    state.arrow = { from: 0, to: 0, label: '', kind: 'boundary' };
  } else {
    // Keep the start position, the end position, the ones place and the start label in view.
    fit(Math.min(0, ...startPs, ...endPs), Math.max(0, ...startPs, ...endPs));
    showStart(start);
    // One arrow from where the first (leftmost) digit started to where it is now.
    const lead = Math.max(...startPs);
    state.arrow = { from: lead, to: lead, label: '', kind: 'column' };
  }

  eqBtn.disabled = true;
  row.style.transition = `transform ${STEP_MS}ms cubic-bezier(.65, 0, .35, 1)`;

  // Current place value of a digit element, given how far the row has shifted.
  const placeOf = (el, shift) => Number(el.dataset.p) + shift;

  const step = (i) => {
    const shift = dirSign * i;
    if (moveDecimal) {
      // The decimal point hops one place: right for ×, left for ÷.
      hopDot(shift - dirSign, shift, STEP_MS);
      growArrow(shift, STEP_MS);
    } else {
      // The digits slide one place: left for ×, right for ÷.
      row.style.transform = `translateX(calc(var(--col-w) * ${-shift}))`;
      growArrow(state.arrow.from + shift, STEP_MS);
    }
    // Halfway through the move, the label catches up: ×10, ×100, ×1,000, …
    later(STEP_MS / 2, () => {
      state.arrow.label = `${sym}${withCommas(String(10 ** i))}`;
      renderArrow();
    });

    later(STEP_MS, () => {
      // Fill any empty place between the digits and the decimal point with a zero.
      // The zero joins the digit row so it travels with the number on later steps
      // (in decimal mode the row doesn't move, so it simply stays put).
      const ps = [...row.children].map((el) => placeOf(el, shift));
      const minP = Math.min(...ps);
      const maxP = Math.max(...ps);
      const holes = [];
      if (minP > 0) for (let p = minP - 1; p >= 0; p--) holes.push(p);
      if (maxP < 0) for (let p = 0; p > maxP; p--) holes.push(p);
      holes.forEach((p) => row.append(digitEl('0', p - shift, 'placeholder')));

      if (i < n) later(PAUSE_MS, () => step(i + 1));
      else later(PAUSE_MS + 150, () => finish(k));
    });
  };

  later(300, () => step(1));
}

function finish(k) {
  const all = [...row.children].map((el) => ({ el, d: el.textContent, p: Number(el.dataset.p) + k }));

  // Fade out leading zeros (left of the first non-zero digit, above the ones place)
  // and trailing zeros (right of the last non-zero digit, after the decimal point).
  const nonZero = all.filter((x) => x.d !== '0').map((x) => x.p);
  const top = nonZero.length ? Math.max(...nonZero) : 0;
  const bottom = nonZero.length ? Math.min(...nonZero) : 0;
  let faded = false;
  all.forEach(({ el, d, p }) => {
    if (d === '0' && ((p > 0 && p > top) || (p < 0 && p < bottom))) {
      el.classList.add('fade');
      faded = true;
    }
  });

  later(faded ? 600 : 0, () => {
    updateEquation(toText(all));
    eqBtn.disabled = false;
  });
}

// ---------- Jump arrow ----------

const SVG_NS = 'http://www.w3.org/2000/svg';
// Arrow heights: `base` is where the ends sit, `ctrl` is the control-point height (the curve
// turns about three-quarters of the way there), `label` is the label's baseline.
const ARC_ABOVE = { base: 102, ctrl: 70, label: 72 };   // digits mode: arches over the digits
const ARC_BELOW = { base: 200, ctrl: 232, label: 246 }; // decimal mode: dips under the number
const HOP_DEPTH = 30;    // how far below its resting spot the decimal point dips mid-hop
const ARC_GAP = 7;       // space between the arrow ends and the column centres
const ARC_PULL = 0.2;    // how far in from each end the curve's control points sit (share of length)
const HEAD_LEN = 11;     // arrowhead length, px
const HEAD_HALF = 6;     // half the arrowhead's width, px

// Same shape as the slide's cubic-bezier(.65, 0, .35, 1), so the arrow keeps pace with the digits.
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Draw state.arrow, labelled with the total operation so far. `to` may be fractional while it grows.
//   kind 'column':   from the centre of column `from` to the centre of column `to` (a digit's path);
//   kind 'boundary': from x = from·W to x = to·W (the decimal point's path; it starts at x = 0).
function renderArrow() {
  arcsLayer.replaceChildren();
  const a = state.arrow;
  if (!a) return;
  const W = colWidth();
  const { base: ARC_BASE_Y, ctrl: ARC_TOP_Y, label: ARC_LABEL_Y } = a.kind === 'boundary' ? ARC_BELOW : ARC_ABOVE;
  const xOf = a.kind === 'boundary' ? (v) => v * W : (p) => -(p + 0.5) * W;
  const dir = Math.sign(xOf(a.to) - xOf(a.from));
  const x1 = xOf(a.from) + dir * ARC_GAP;
  const x2 = xOf(a.to) - dir * ARC_GAP;
  if (dir === 0 || (x2 - x1) * dir <= HEAD_LEN) return; // too short to draw yet

  // Control points sit inward from the ends, so a long arrow is a gentle arch that lands
  // at a slant, rather than a flat line that hooks straight down at the tip.
  const dx = x2 - x1;
  const c1x = x1 + dx * ARC_PULL;
  const c2x = x2 - dx * ARC_PULL;

  // Arrowhead: a triangle whose tip is the arrow's end, pointing along the curve's final direction.
  const angle = Math.atan2(ARC_BASE_Y - ARC_TOP_Y, x2 - c2x);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const bx = x2 - ux * HEAD_LEN; // middle of the head's back edge
  const by = ARC_BASE_Y - uy * HEAD_LEN;
  const head = document.createElementNS(SVG_NS, 'path');
  head.setAttribute('class', 'arrowhead');
  head.setAttribute('d',
    `M ${x2} ${ARC_BASE_Y} L ${bx - uy * HEAD_HALF} ${by + ux * HEAD_HALF} ` +
    `L ${bx + uy * HEAD_HALF} ${by - ux * HEAD_HALF} Z`);

  // The line stops at the back of the head so its round cap doesn't poke through the tip.
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('class', 'arc');
  path.setAttribute('d', `M ${x1} ${ARC_BASE_Y} C ${c1x} ${ARC_TOP_Y}, ${c2x} ${ARC_TOP_Y}, ${bx} ${by}`);
  arcsLayer.append(path, head);

  if (a.label) {
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('class', 'arc-label show');
    text.setAttribute('x', (x1 + x2) / 2);
    text.setAttribute('y', ARC_LABEL_Y);
    text.textContent = a.label;
    arcsLayer.append(text);
  }
}

// Stretch the arrow tip to `target` over `ms`, in time with whatever is moving.
function growArrow(target, ms) {
  cancelAnimationFrame(state.raf);
  const from = state.arrow.to;
  const t0 = performance.now();
  const frame = (now) => {
    const t = Math.min(1, (now - t0) / ms);
    state.arrow.to = from + (target - from) * ease(t);
    renderArrow();
    if (t < 1) state.raf = requestAnimationFrame(frame);
  };
  state.raf = requestAnimationFrame(frame);
}

// Faint copy of the starting number, in a dashed box, so you can see where it began.
function showStart(digits) {
  const ps = digits.map((x) => x.p);
  const hi = Math.max(...ps);
  const lo = Math.min(...ps);

  const box = document.createElement('div');
  box.className = 'start-box';
  box.style.left = leftOf(hi);
  box.style.width = `calc(var(--col-w) * ${hi - lo + 1})`;

  const caption = document.createElement('div');
  caption.className = 'start-caption';
  caption.textContent = 'start';
  caption.style.left = box.style.left;
  caption.style.width = box.style.width;

  startLayer.append(box, caption);
  digits.forEach(({ d, p }) => {
    const el = document.createElement('span');
    el.className = 'ghost-digit';
    el.textContent = d;
    el.style.left = leftOf(p);
    startLayer.append(el);
  });
  if (lo < 0) {
    const dot = document.createElement('div');
    dot.className = 'ghost-dot';
    startLayer.append(dot);
  }
  startLayer.classList.add('show');
}

// Decimal mode: move the decimal point from boundary `from` to `to` (in columns, + is right)
// along a downward arc, so it visibly jumps one place at a time below the digits.
function hopDot(from, to, ms) {
  cancelAnimationFrame(state.dotRaf);
  state.dotAt = to;
  const W = colWidth();
  const t0 = performance.now();
  const frame = (now) => {
    const t = Math.min(1, (now - t0) / ms);
    const e = ease(t);
    const x = (from + (to - from) * e) * W;
    const y = HOP_DEPTH * 4 * e * (1 - e); // 0 at both ends, deepest halfway
    decimalDot.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
    if (t < 1) state.dotRaf = requestAnimationFrame(frame);
  };
  state.dotRaf = requestAnimationFrame(frame);
}

// Decimal mode: a faint dashed line and hollow dot where the decimal point started.
function showDecimalStart() {
  const line = document.createElement('div');
  line.className = 'start-line';
  const dot = document.createElement('div');
  dot.className = 'start-dot';
  const caption = document.createElement('div');
  caption.className = 'start-caption start-caption-decimal';
  caption.textContent = 'start';
  startLayer.append(line, dot, caption);
  startLayer.classList.add('show');
}

// ---------- Events ----------

function readInput() {
  state.number = parse(numInput.value);
  const invalid = numInput.value.trim() !== '' && !state.number;
  errorEl.hidden = !invalid;
  numInput.setAttribute('aria-invalid', String(invalid));
  renderStart();
}

numInput.addEventListener('input', readInput);

opSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.op = btn.dataset.op;
  opSeg.dataset.selected = state.op;
  opSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  renderStart();
});

modeSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.mode = btn.dataset.mode;
  modeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  renderStart();
});

powUp.addEventListener('click', () => { setPower(state.power + 1); renderStart(); });
powDown.addEventListener('click', () => { setPower(state.power - 1); renderStart(); });

eqBtn.addEventListener('click', play);
resetBtn.addEventListener('click', renderStart);
window.addEventListener('resize', () => {
  fit(...state.range);
  renderArrow();
  if (state.dotAt) {
    decimalDot.style.transform = `translate(calc(-50% + ${state.dotAt * colWidth()}px), -50%)`;
  }
});

buildColumns();
setPower(state.power);
readInput();
