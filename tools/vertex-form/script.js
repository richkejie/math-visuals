// Vertex form of a quadratic: y = a(x - h)² + k.
// The curve on screen is described by three numbers { a, h, k }, starting at y = x² (1, 0, 0).
// Each transformation changes one of them, in the order: stretch/compress (|a|),
// reflect (sign of a), shift left/right (h), shift up/down (k).

const LIMIT = 10;       // a, h and k must be between -LIMIT and LIMIT
const UNIT = 30;        // SVG units per graph unit
const X_MAX = 14;       // the graph shows -X_MAX…X_MAX by -Y_MAX…Y_MAX
const Y_MAX = 12;
const READ_MS = 1200;   // time to read the description before anything moves
const MOVE_MS = 1300;   // one transformation
const PAUSE_MS = 700;   // pause between transformations
const REPLAY_MS = 350;  // pause at the starting position before a clicked step replays
const TRACKED = [-2, -1, 1, 2]; // x-values on y = x² whose points are followed
const BASE = { a: 1, h: 0, k: 0 };

const $ = (id) => document.getElementById(id);
const inputs = { a: $('a'), h: $('h'), k: $('k') };
const goBtn = $('go');
const stepsEl = $('steps');

const state = {
  values: null,        // parsed { a, h, k }, or null if any is invalid
  curve: { ...BASE },  // what is drawn now
  labels: null,        // exact text for { h, k } once the curve is at rest
  steps: [],           // the transformations listed in the description
  step: -1,            // index of the step on the graph, or -1 at the start
  raf: 0,
  timers: [],
};

// ---------- Numbers ----------

const minus = (text) => String(text).replace('-', '−');
const sx = (x) => (x + X_MAX) * UNIT;
const sy = (y) => (Y_MAX - y) * UNIT;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// A value keeps its number plus its size (without sign) as HTML and as plain text.
function makeValue(n, text) {
  const [top, bottom] = text.split('/');
  return { n, text, html: bottom ? `<span class="frac"><span>${top}</span><span>${bottom}</span></span>` : text };
}
const ZERO = makeValue(0, '0');
const ONE = makeValue(1, '1');

// Accepts 2, -0.5, .5 and 1/2, an empty box (a is 1, h and k are 0), and just - for a.
// Returns { value } or { error }.
function parse(raw, name) {
  if (!raw.trim()) return { value: name === 'a' ? ONE : ZERO }; // the defaults for empty boxes
  let str = raw.trim().replace('−', '-').replace(/\s*\/\s*/, '/');
  if (name === 'a' && str === '-') str = '-1'; // as in y = -(x - h)^2 + k
  const match = /^([+-]?)(?:(\d+)\/(\d+)|(\d+\.?\d{0,3}|\.\d{1,3}))$/.exec(str);
  if (!match) return { error: `${name} must be a number like 2, -0.5 or 1/2 (up to 3 decimal places).` };
  const [, sign, top, bottom, decimal] = match;
  if (bottom && Number(bottom) === 0) return { error: `${name} can't have 0 on the bottom of the fraction.` };

  const size = bottom ? Number(top) / Number(bottom) : Number(decimal);
  if (size > LIMIT) return { error: `${name} must be between −${LIMIT} and ${LIMIT}.` };
  if (size === 0) {
    return name === 'a' ? { error: "a can't be 0, because then there is no parabola." } : { value: ZERO };
  }
  let text = String(size);
  if (bottom) {
    const g = gcd(Number(top), Number(bottom));
    text = Number(bottom) / g === 1 ? String(Number(top) / g) : `${Number(top) / g}/${Number(bottom) / g}`;
  }
  return { value: makeValue(sign === '-' ? -size : size, text) };
}

const signed = (v) => (v.n < 0 ? '−' : '') + v.html;
const signedText = (v) => (v.n < 0 ? '−' : '') + v.text;
const units = (v) => `${v.html} unit${v.text === '1' ? '' : 's'}`;
const absolute = (v) => ({ ...v, n: Math.abs(v.n) });

// y = a(x - h)² + k, written the usual way: no 1s, 0s or double signs.
function equationHTML({ a, h, k }) {
  const lead = (a.n < 0 ? '−' : '') + (a.text === '1' ? '' : a.html);
  const x = '<i>x</i>';
  const inside = h.n === 0 ? x : `(${x} ${h.n < 0 ? '+' : '−'} ${h.html})`;
  const tail = k.n === 0 ? '' : ` ${k.n < 0 ? '−' : '+'} ${k.html}`;
  return `<i>y</i> = ${lead}${inside}<sup>2</sup>${tail}`;
}

// ---------- Transformations ----------

// The steps from y = x² to the entered equation, leaving out any that change nothing.
function stepsFor({ a, h, k }) {
  const size = absolute(a);
  const now = { a: ONE, h: ZERO, k: ZERO };
  const steps = [];
  const add = (kind, change, title, why) => {
    Object.assign(now, change);
    steps.push({ kind, title, why, eq: equationHTML(now), to: { a: now.a.n, h: now.h.n, k: now.k.n } });
  };

  if (size.n !== 1) {
    add('stretch', { a: size }, `Vertical ${size.n > 1 ? 'stretch' : 'compression'} by a factor of ${size.html}`,
      `|<i>a</i>| = ${size.html}, so every <i>y</i>-value is multiplied by ${size.html}.`);
  }
  if (a.n < 0) {
    add('reflect', { a }, 'Reflection across the <i>x</i>-axis',
      '<i>a</i> is negative, so every <i>y</i>-value changes sign.');
  }
  if (h.n !== 0) {
    add('across', { h }, `Shift ${h.n > 0 ? 'right' : 'left'} ${units(h)}`,
      `<i>h</i> = ${signed(h)}, so every point moves ${h.n > 0 ? 'right' : 'left'}.`);
  }
  if (k.n !== 0) {
    add('vertical', { k }, `Shift ${k.n > 0 ? 'up' : 'down'} ${units(k)}`,
      `<i>k</i> = ${signed(k)}, so every point moves ${k.n > 0 ? 'up' : 'down'}.`);
  }
  return steps;
}

function showSteps(steps) {
  stepsEl.innerHTML = steps.map(({ title, why, eq }) =>
    `<li><button type="button"><strong>${title}</strong><span class="why">${why}</span>` +
    `<span class="eq math">${eq}</span></button></li>`).join('');
  $('hint').hidden = steps.length > 0;
  if (!steps.length) $('hint').innerHTML = 'No transformations: this is already <i>y</i> = <i>x</i>².';
}

function setActive(index) {
  [...stepsEl.children].forEach((li, i) => li.classList.toggle('active', i === index));
}

// ---------- Drawing ----------

// A parabola is exactly a quadratic Bézier curve, whose control point is as far beyond the
// vertex as the ends are before it. The half-width always reaches past the edge of the graph.
function parabolaPath({ a, h, k }) {
  const w = Math.min(2 * X_MAX + LIMIT, Math.sqrt((2 * Y_MAX + LIMIT) / Math.max(Math.abs(a), 1e-6)));
  const rise = a * w * w;
  return `M ${sx(h - w)} ${sy(k + rise)} Q ${sx(h)} ${sy(k - rise)} ${sx(h + w)} ${sy(k + rise)}`;
}

function svgEl(tag, attrs, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
  if (text !== undefined) el.textContent = text;
  return el;
}

function buildGraph() {
  const grid = $('grid');
  const line = (x1, y1, x2, y2, cls) => grid.append(svgEl('line', { x1, y1, x2, y2, class: cls }));
  for (let x = -X_MAX; x <= X_MAX; x++) line(sx(x), sy(Y_MAX), sx(x), sy(-Y_MAX), x ? 'grid-line' : 'main-axis');
  for (let y = -Y_MAX; y <= Y_MAX; y++) line(sx(-X_MAX), sy(y), sx(X_MAX), sy(y), y ? 'grid-line' : 'main-axis');
  const tickClass = (v) => (v % 4 ? 'tick minor' : 'tick');
  for (let x = -X_MAX + 2; x < X_MAX; x += 2) {
    if (x) grid.append(svgEl('text', { x: sx(x), y: sy(0) + 19, 'text-anchor': 'middle', class: tickClass(x) }, minus(x)));
  }
  for (let y = -Y_MAX + 2; y < Y_MAX; y += 2) {
    if (y) grid.append(svgEl('text', { x: sx(0) - 7, y: sy(y) + 5, 'text-anchor': 'end', class: tickClass(y) }, minus(y)));
  }
  // Each tracked point is a solid dot that moves, plus a hollow one left where it was before this step.
  TRACKED.forEach(() => {
    $('start-points').append(svgEl('circle', { r: 6, class: 'start-point' }));
    $('moving-points').append(svgEl('circle', { r: 6, class: 'point' }));
  });
}

// Put a group's dots where the tracked points land on a curve.
function placePoints(group, { a, h, k }) {
  [...group.children].forEach((dot, i) => {
    dot.setAttribute('cx', sx(TRACKED[i] + h));
    dot.setAttribute('cy', sy(a * TRACKED[i] ** 2 + k));
  });
}

// The dashed curve and hollow points show how things were before step i.
function showBefore(i) {
  const { to, eq } = i > 0 ? state.steps[i - 1] : { to: BASE, eq: equationHTML({ a: ONE, h: ZERO, k: ZERO }) };
  $('previous').setAttribute('d', parabolaPath(to));
  $('previous-eq').innerHTML = eq;
  placePoints($('start-points'), to);
  state.step = state.steps.length ? i : -1;
}

function draw() {
  const { a, h, k } = state.curve;
  const rounded = (v) => minus(Number(v.toFixed(1)) || 0);
  const hText = state.labels ? state.labels.h : rounded(h);
  const kText = state.labels ? state.labels.k : rounded(k);

  $('curve').setAttribute('d', parabolaPath(state.curve));
  placePoints($('moving-points'), state.curve);
  drawMoves();

  // Labels sit beside the axis of symmetry, flipping to its left near the right edge. The
  // vertex label goes outside the curve: below when it opens up, above when it opens down.
  const flip = h > X_MAX - 5;
  const place = (el, x, text) => {
    el.setAttribute('x', x);
    el.setAttribute('text-anchor', flip ? 'end' : 'start');
    el.textContent = text;
  };
  const labelX = sx(h) + (flip ? -10 : 10);
  $('axis-line').setAttribute('x1', sx(h));
  $('axis-line').setAttribute('x2', sx(h));
  place($('axis-label'), labelX, `x = ${hText}`);
  $('vertex-dot').setAttribute('cx', sx(h));
  $('vertex-dot').setAttribute('cy', sy(k));
  $('vertex-label').setAttribute('y', sy(k) + (a >= 0 ? 38 : -14));
  place($('vertex-label'), labelX, `(${hText}, ${kText})`);
}

// ---------- Point movement ----------

const DOT_GAP = 8;     // space between an arrow's ends and the points
const HEAD = 13;       // arrowhead length
const MAX_BOW = 110;   // most a curved arrow's control point is pushed sideways

// Arrow from one point to another, as a quadratic curve pushed `bow` sideways in x (0 = straight).
function drawArrow(x1, y1, x2, y2, bow = 0) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < 2 * DOT_GAP + 4) return; // no room between the points yet
  const cx = (x1 + x2) / 2 + bow;
  const cy = (y1 + y2) / 2;
  // Pull each end in from its point, towards the control point.
  const pull = (x, y, by) => {
    const d = Math.hypot(cx - x, cy - y);
    return [x + ((cx - x) * by) / d, y + ((cy - y) * by) / d];
  };
  const head = Math.min(HEAD, (length - 2 * DOT_GAP) * 0.6);
  const [sxp, syp] = pull(x1, y1, DOT_GAP);
  const [tx, ty] = pull(x2, y2, DOT_GAP);
  const [bx, by] = pull(x2, y2, DOT_GAP + head);
  const px = (ty - by) * 0.5;
  const py = (bx - tx) * 0.5;
  $('moves').append(
    svgEl('path', { class: 'move-line', d: `M ${sxp} ${syp} Q ${cx} ${cy} ${bx} ${by}` }),
    svgEl('path', { class: 'move-head', d: `M ${tx} ${ty} L ${bx + px} ${by + py} L ${bx - px} ${by - py} Z` }),
  );
}

// How a point's new height is written: exact at rest, rounded while it is changing.
function heightText(oldHeight) {
  if (!state.labels) return (state.curve.a * oldHeight).toFixed(1);
  const { text } = absolute(state.values.a);
  if (!text.includes('/')) return String(Number((Number(text) * oldHeight).toFixed(3)));
  const [top, bottom] = text.split('/').map(Number);
  const g = gcd(top * oldHeight, bottom);
  return bottom === g ? String((top * oldHeight) / g) : `${(top * oldHeight) / g}/${bottom / g}`;
}

// Show how each tracked point has moved so far in the current step.
function drawMoves() {
  const layer = $('moves');
  layer.replaceChildren();
  if (state.step < 0) return;
  const { kind } = state.steps[state.step];
  const from = state.step > 0 ? state.steps[state.step - 1].to : BASE;
  const to = state.curve;

  TRACKED.forEach((x) => {
    const x1 = sx(x + from.h);
    const y1 = sy(from.a * x * x + from.k);
    const x2 = sx(x + to.h);
    const y2 = sy(to.a * x * x + to.k);

    if (kind === 'stretch') {
      // Heights from the x-axis, both centred on the point: a wide old bar with a thin new one on top.
      const bar = (cls, bx, y) => layer.append(svgEl('line', { class: cls, x1: bx, x2: bx, y1: sy(0), y2: y }));
      bar('bar bar-old', x1, y1);
      bar('bar bar-new', x2, y2);
    } else if (kind === 'reflect') {
      // Bow outwards, away from the axis of symmetry.
      drawArrow(x1, y1, x2, y2, Math.sign(x) * Math.min(MAX_BOW, Math.abs(y2 - y1) * 0.4));
    } else {
      drawArrow(x1, y1, x2, y2);
    }
  });

  // A stretch is always the first step, so below the x-axis is free for the numbers.
  if (kind === 'stretch') {
    [1, 2].forEach((x, i) => {
      const text = svgEl('text', { class: 'label height-label', x: sx(-X_MAX) + 18, y: sy(-5.5 - 1.6 * i) }, `x = ±${x}: height `);
      text.append(svgEl('tspan', { class: 'old' }, String(x * x)), ' → ', svgEl('tspan', { class: 'new' }, heightText(x * x)));
      layer.append(text);
    });
  }
}

// ---------- Animation ----------

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function later(ms, fn) {
  state.timers.push(setTimeout(fn, ms));
}

function stop() {
  state.timers.forEach(clearTimeout);
  state.timers = [];
  cancelAnimationFrame(state.raf);
}

// Show the curve at rest, with exact coordinates in its labels.
function rest(curve) {
  state.curve = { ...curve };
  state.labels = {
    h: curve.h ? signedText(state.values.h) : '0',
    k: curve.k ? signedText(state.values.k) : '0',
  };
  draw();
}

// Back to y = x² with nothing playing.
function reset() {
  stop();
  state.steps = [];
  stepsEl.replaceChildren();
  $('hint').hidden = false;
  $('hint').textContent = 'Press → to see how the parabola changes.';
  goBtn.disabled = !state.values;
  showBefore(0);
  rest(BASE);
}

function animateTo(to, done) {
  const from = { ...state.curve };
  const t0 = performance.now();
  state.labels = null;
  const frame = (now) => {
    const t = Math.min(1, Math.max(0, (now - t0) / MOVE_MS));
    for (const key of ['a', 'h', 'k']) {
      state.curve[key] = t === 1 ? to[key] : from[key] + (to[key] - from[key]) * ease(t);
    }
    if (t === 1) {
      done();
    } else {
      draw();
      state.raf = requestAnimationFrame(frame);
    }
  };
  state.raf = requestAnimationFrame(frame);
}

function play() {
  if (!state.values) return;
  reset();
  const steps = stepsFor(state.values);
  state.steps = steps;
  showSteps(steps);
  if (!steps.length) return;

  // If the description and graph run off the bottom of the window, bring them into view.
  const layout = document.querySelector('.layout');
  if (layout.getBoundingClientRect().bottom > window.innerHeight) {
    layout.scrollIntoView({ block: 'start' });
  }

  goBtn.disabled = true;
  const run = (i) => {
    setActive(i);
    showBefore(i);
    animateTo(steps[i].to, () => {
      rest(steps[i].to);
      later(PAUSE_MS, () => {
        if (i + 1 < steps.length) {
          run(i + 1);
        } else {
          setActive(-1);
          goBtn.disabled = false;
        }
      });
    });
  };
  later(READ_MS, () => run(0));
}

// Animate one step again, starting from the result of the step before it. The curve stays
// at that step's result, with the step highlighted. Interrupts anything already playing.
function replay(i) {
  stop();
  goBtn.disabled = false;
  const { to } = state.steps[i];
  setActive(i);
  showBefore(i);
  rest(i ? state.steps[i - 1].to : BASE);
  later(REPLAY_MS, () => animateTo(to, () => rest(to)));
}

// ---------- Events ----------

function readInputs() {
  const values = {};
  let error = '';
  for (const [name, el] of Object.entries(inputs)) {
    const result = parse(el.value, name);
    el.setAttribute('aria-invalid', String(Boolean(result.error)));
    error ||= result.error || '';
    values[name] = result.value;
  }
  state.values = error ? null : values;
  $('error').hidden = !error;
  $('error').textContent = error;
  $('simplified').hidden = Boolean(error);
  if (!error) $('simplified-eq').innerHTML = equationHTML(values);
  reset();
}

Object.values(inputs).forEach((el) => el.addEventListener('input', readInputs));
goBtn.addEventListener('click', play);
stepsEl.addEventListener('click', (e) => {
  const li = e.target.closest('button')?.parentElement;
  if (li) replay([...stepsEl.children].indexOf(li));
});
$('reset').addEventListener('click', reset);

// SVG groups have no `hidden` property, so show and hide with display.
document.querySelectorAll('[data-layer]').forEach((box) => {
  const update = () => { $(box.dataset.layer).style.display = box.checked ? '' : 'none'; };
  box.addEventListener('change', update);
  update(); // browsers may restore a box's state on reload
});

buildGraph();
readInputs();
