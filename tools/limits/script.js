// Limits. Two vertical bars start either side of x = c and slide in. Where each meets the graph
// it makes a horizontal bar; if both horizontal bars close in on one number, that is the limit.
// Otherwise the bars show why there is no limit. The maths itself is in math.js.

const W = 900;          // size of the drawing
const H = 480;
const GRAPH_MS = 1300;  // look at the graph alone
const VERTICAL_MS = 1800; // vertical bars appear
const LEVEL_MS = 2000;  // horizontal bars grow out from the intersections
const SLIDE_MS = 7000;  // bars slide in
const CLOSEST = 1 / 300; // how near the bars get, as a share of where they started

const $ = (id) => document.getElementById(id);
const pointInput = $('point');
const fnInput = $('fn');
const goBtn = $('go');
const story = $('story');
const notation = $('notation');
const { nice } = LimitMath;

// problem: the parsed limit and its answer. view: the part of the plane on screen.
const state = { problem: null, view: null, raf: 0, timers: [] };

// ---------- Helpers ----------

const SVG_NS = 'http://www.w3.org/2000/svg';
function add(layer, tag, attrs, text) {
  const el = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  if (text !== undefined) el.textContent = text;
  $(layer).append(el);
  return el;
}
const line = (layer, cls, x1, y1, x2, y2) => add(layer, 'line', { class: cls, x1, y1, x2, y2 });
const sx = (x) => ((x - state.view.x0) / (state.view.x1 - state.view.x0)) * W;
const sy = (y) => ((state.view.y1 - y) / (state.view.y1 - state.view.y0)) * H;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (t) => t * t * (3 - 2 * t);
const span = (cls, text) => `<span class="${cls}">${text}</span>`;

// A value read off a bar. `scale` is the size of change that matters, which sets the decimals.
function reading(v, scale) {
  if (Math.abs(v) >= 1e5) return (v < 0 ? '−' : '') + Math.abs(v).toExponential(1).replace('e+', ' × 10^');
  const places = clamp(2 - Math.floor(Math.log10(Math.max(scale, 1e-9))), 1, 6);
  const text = v.toFixed(Math.abs(v) >= 100 ? 1 : places);
  return (Number(text) === 0 ? text.replace('-', '') : text).replace('-', '−');
}

// ---------- Choosing what to show ----------

// How far out the bars can start with the graph unbroken between them and c.
function startDistance({ f, c, answer }) {
  const oscillates = [answer.left, answer.right].some((s) => s.type === 'oscillates');
  let d0 = oscillates ? 1 : 2.5;
  [[answer.left, -1], [answer.right, 1]].forEach(([end, s]) => {
    if (end.type === 'undefined') return;
    const N = 400;
    const base = end.type === 'finite' ? Math.abs(end.value) : 0;
    const seen = [];
    let before = NaN;
    for (let i = 1; i <= N; i++) {
      const d = (d0 * i) / N;
      const y = f(c + s * d);
      const usual = 1 + base + Math.max(0, ...seen.slice(0, Math.ceil(i / 2)));
      const pole = end.type === 'finite' && (Math.abs(y) > 50 * usual || (y * before < 0 && Math.min(Math.abs(y), Math.abs(before)) > 5 * usual));
      if (Number.isNaN(y) || pole) {
        if (i > 3) d0 = 0.85 * d;
        break;
      }
      seen.push(Math.abs(y));
      before = y;
    }
  });
  return d0;
}

function chooseView(problem) {
  const { f, c, answer, d0 } = problem;
  const sides = [answer.left, answer.right];
  const wild = sides.some((s) => s.type === 'infinite' || s.unbounded);
  const ys = [];
  for (let i = -300; i <= 300; i++) {
    const y = f(c + (d0 * 1.05 * (i + 0.5)) / 300);
    if (Number.isFinite(y)) ys.push(y);
  }
  ys.sort((a, b) => a - b);
  // Where the graph runs off to infinity, ignore its most extreme parts.
  const trim = wild ? 0.14 : 0.01;
  const keep = ys.length ? [ys[Math.floor(ys.length * trim)], ys[Math.ceil(ys.length * (1 - trim)) - 1]] : [-1, 1];
  sides.forEach((s) => {
    if (s.type === 'finite') keep.push(s.value);
    if (s.type === 'oscillates' && !s.unbounded) keep.push(s.lo, s.hi);
  });
  const at = f(c);
  if (Number.isFinite(at) && !wild) keep.push(at);
  let y0 = Math.min(...keep);
  let y1 = Math.max(...keep);
  if (y1 - y0 < 1e-6 * Math.max(1, Math.abs(y0))) { y0 -= 1; y1 += 1; }
  const pad = 0.22 * (y1 - y0);
  return { x0: c - 1.6 * d0, x1: c + 1.6 * d0, y0: y0 - pad, y1: y1 + pad };
}

// ---------- Drawing the graph ----------

function drawGrid() {
  const { x0, x1, y0, y1 } = state.view;
  $('grid').replaceChildren();
  const ticks = (lo, hi, count) => {
    const rough = (hi - lo) / count;
    const unit = 10 ** Math.floor(Math.log10(rough));
    const step = unit * [1, 2, 5, 10].find((m) => m * unit >= rough);
    const list = [];
    for (let k = Math.ceil(lo / step); k * step <= hi; k++) list.push([Number((k * step).toPrecision(10)), k]);
    return list;
  };
  const axisY = clamp(sy(0), 0, H);
  const axisX = clamp(sx(0), 0, W);
  const xs = ticks(x0, x1, 10);
  const ysTicks = ticks(y0, y1, 8);
  xs.forEach(([x]) => line('grid', x ? 'grid-line' : 'main-axis', sx(x), 0, sx(x), H));
  ysTicks.forEach(([y]) => line('grid', y ? 'grid-line' : 'main-axis', 0, sy(y), W, sy(y)));
  const text = (v) => String(v).replace('-', '−');
  xs.forEach(([x, k]) => x && sx(x) > 20 && sx(x) < W - 20 && add('grid', 'text', { class: `tick${k % 2 ? ' minor' : ''}`, x: sx(x), y: clamp(axisY + 17, 17, H - 34), 'text-anchor': 'middle' }, text(x)));
  ysTicks.forEach(([y, k]) => {
    if (!y || sy(y) < 14 || sy(y) > H - 14) return;
    const inside = axisX > 60;
    add('grid', 'text', { class: `tick${k % 2 ? ' minor' : ''}`, x: inside ? axisX - 6 : axisX + 6, y: sy(y) + 5, 'text-anchor': inside ? 'end' : 'start' }, text(y));
  });
}

// True if f jumps (or blows up) between two nearby x-values, rather than just being steep.
function breaks(f, a, b, fa, fb) {
  const whole = Math.abs(fb - fa);
  for (let i = 0; i < 24; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (!Number.isFinite(fm)) return true;
    if (Math.abs(fm - fa) > Math.abs(fb - fm)) { b = m; fb = fm; } else { a = m; fa = fm; }
    if (Math.abs(fb - fa) < 0.2 * whole) return false;
  }
  return true;
}

function drawCurve() {
  const { f, c, answer } = state.problem;
  const { x0, x1, y0, y1 } = state.view;
  const tall = y1 - y0;
  const xs = [];
  for (let i = 0; i <= 1800; i++) xs.push(x0 + ((x1 - x0) * (i + 0.5)) / 1801);
  // Extra detail close to c, where the interesting behaviour is.
  for (let i = 0; i < 700; i++) {
    const d = ((x1 - x0) / 8) * 0.988 ** i;
    if (d > (x1 - x0) / 4000) xs.push(c - d, c + d);
  }
  const limit = (end, s) => { if (end.type === 'finite') xs.push(c + s * (x1 - x0) * 1e-5); };
  limit(answer.left, -1);
  limit(answer.right, 1);
  xs.sort((a, b) => a - b);

  let path = '';
  let px = NaN;
  let py = NaN;
  xs.forEach((x) => {
    const y = f(x);
    if (Number.isFinite(y)) {
      const joined = Number.isFinite(py) && !(Math.abs(y - py) > 0.1 * tall && breaks(f, px, x, py, y));
      path += `${joined ? 'L' : 'M'}${sx(x).toFixed(2)} ${sy(clamp(y, y0 - 5 * tall, y1 + 5 * tall)).toFixed(2)}`;
    }
    px = x;
    py = y;
  });
  $('curve').setAttribute('d', path);

  // Open circles where the graph approaches a value at c; a filled one where f(c) actually is.
  $('dots').replaceChildren();
  const at = f(c);
  [answer.left, answer.right].forEach((s) => {
    if (s.type !== 'finite') return;
    const filled = Math.abs(at - s.value) < 1e-5 * Math.max(1, Math.abs(at));
    if (!filled) add('dots', 'circle', { class: 'hole', cx: sx(c), cy: sy(s.value), r: 6 });
  });
  const smooth = answer.type === 'exists' && Math.abs(at - answer.value) < 1e-5 * Math.max(1, Math.abs(at));
  if (Number.isFinite(at) && !smooth) add('dots', 'circle', { class: 'point', cx: sx(c), cy: sy(at), r: 7 });
}

// ---------- Drawing the bars ----------

const SIDES = [{ key: 'left', s: -1, cls: 'l' }, { key: 'right', s: 1, cls: 'r' }];

function clearBars() {
  ['bars', 'band', 'labels'].forEach((id) => $(id).replaceChildren());
}

// d: distance of the bars from c. drop, level (0…1): how much of the vertical and horizontal
// bars has appeared. done: show what the horizontal bars are heading for.
function drawBars(d, drop, level, done = false) {
  const { f, c, answer, d0 } = state.problem;
  const { y0, y1 } = state.view;
  const tall = y1 - y0;
  clearBars();
  line('bars', 'target', sx(c), 0, sx(c), H);
  const ends = [];

  SIDES.forEach(({ key, s, cls }) => {
    const x = c + s * d;
    const y = f(x);
    const X = sx(x);
    const has = Number.isFinite(y);
    line('bars', `bar ${cls}${has ? '' : ' nothing'}`, X, 0, X, H * drop);
    const anchor = s < 0 ? 'end' : 'start';
    if (drop === 1) {
      add('labels', 'text', { class: `text ${cls}`, x: X + s * 8, y: H - 10, 'text-anchor': anchor }, reading(x, d));
      if (!has) add('labels', 'text', { class: `text ${cls}`, x: X + s * 8, y: 40, 'text-anchor': anchor }, 'no graph here');
    }
    if (!has || !level) return;

    // A horizontal bar that is off the graph is parked at the edge, with an arrow.
    const off = y > y1 ? 1 : y < y0 ? -1 : 0;
    const Y = clamp(sy(y), 3, H - 3);
    ends.push({ y, Y, off });
    line('bars', `bar ${cls}`, X - X * level, Y, X + (W - X) * level, Y);
    if (!off) add('bars', 'circle', { class: `meet ${cls}`, cx: X, cy: Y, r: 6 });

    const end = answer[key];
    let value = reading(y, Math.max(tall / 30, Math.min(d, d0)));
    if (done && end.type === 'infinite') value = end.sign > 0 ? '→ ∞' : '→ −∞';
    if (done && end.type === 'finite') value = `→ ${nice(end.value).text}`;
    if (done && end.type === 'oscillates') value = 'never settles';
    add('labels', 'text', {
      class: `text ${cls}`, x: s < 0 ? 10 : W - 10, 'text-anchor': s < 0 ? 'start' : 'end',
      y: clamp(Y - 9, 28, H - 40),
    }, off && !done ? `${off > 0 ? '▲' : '▼'} ${value}` : value);
  });

  // Shade between the horizontal bars.
  if (ends.length === 2 && level === 1) {
    const top = Math.min(ends[0].Y, ends[1].Y);
    const none = done && answer.type === 'none';
    add('band', 'rect', { class: `between${none ? ' none' : ''}`, x: 0, y: top, width: W, height: Math.abs(ends[0].Y - ends[1].Y) });
  }
  if (done) drawVerdict();
}

function drawVerdict() {
  const { c, answer } = state.problem;
  const { left, right } = answer;
  const X = sx(c);
  if (answer.type === 'exists') {
    const Y = sy(answer.value);
    $('bars').replaceChildren();
    line('bars', 'target', X, 0, X, H);
    line('bars', 'answer-line', 0, Y, W, Y);
    const { text, exact } = nice(answer.value);
    add('labels', 'text', { class: 'text answer', x: X + 14, y: Y < 60 ? Y + 34 : Y - 14 }, exact ? text : `≈ ${text}`);
    return;
  }
  if (left.type === 'finite' && right.type === 'finite') {
    // Two different heights: mark the gap that never closes.
    const [a, b] = [sy(left.value), sy(right.value)];
    line('bars', 'gap', X, a, X, b);
    add('labels', 'text', { class: 'text none', x: X + 14, y: (a + b) / 2 + 6 }, 'gap never closes');
  }
  SIDES.forEach(({ key, s }) => {
    const end = answer[key];
    if (end.type !== 'oscillates') return;
    const [a, b] = end.unbounded ? [0, H] : [sy(end.hi), sy(end.lo)];
    add('band', 'rect', { class: 'between none', x: s < 0 ? 0 : X, y: a, width: s < 0 ? X : W - X, height: b - a });
  });
}

// ---------- Explaining ----------

const value = (v) => { const n = nice(v); return (n.exact ? '' : 'about ') + n.text; };
const rough = (v) => String(Number(v.toPrecision(3))).replace('-', '−');
const L = (text) => span('l', text);
const R = (text) => span('r', text);

function explain() {
  const { answer, f, c, pointText } = state.problem;
  const { left, right } = answer;
  if (answer.type === 'unsure') {
    return `<b>This tool can't work this one out.</b> The bars close in too slowly to tell reliably where they are heading, so it won't guess.`;
  }
  if (answer.type === 'exists') {
    const n = nice(answer.value);
    const at = f(c);
    let note = '';
    if (Number.isNaN(at)) note = ` The function has no value at <i>x</i> = ${pointText}, but the limit only depends on what happens nearby.`;
    else if (Math.abs(at - answer.value) > 1e-5 * Math.max(1, Math.abs(at))) {
      note = ` The function's value at <i>x</i> = ${pointText} is ${value(at)}, but the limit only depends on what happens nearby.`;
    }
    return `<b class="answer">The limit is ${n.exact ? '' : 'about '}${n.text}.</b> Both horizontal bars close in on ${n.text}, from the left and from the right.${note}`;
  }

  const dne = '<b class="none">The limit does not exist.</b> ';
  const undef = SIDES.filter(({ key }) => answer[key].type === 'undefined');
  if (undef.length === 2) return `${dne}Close to <i>x</i> = ${pointText}, neither vertical bar meets the graph, so there are no horizontal bars at all.`;
  const going = (end, name, tag) => {
    const bar = tag(`${name} bar`);
    if (end.type === 'finite') return `the ${bar} settles at ${tag(value(end.value))}`;
    if (end.type === 'infinite') return `the ${bar} keeps ${end.sign > 0 ? 'rising' : 'falling'} without end (toward ${end.sign > 0 ? '∞' : '−∞'})`;
    return end.unbounded
      ? `the ${bar} swings up and down further and further`
      : `the ${bar} keeps swinging between about ${rough(end.lo)} and ${rough(end.hi)}, however close it gets`;
  };
  if (undef.length === 1) {
    const missing = undef[0].key;
    const other = missing === 'left' ? going(right, 'right', R) : going(left, 'left', L);
    const bar = missing === 'left' ? L('left bar') : R('right bar');
    return `${dne}The ${bar} doesn't meet the graph near <i>x</i> = ${pointText}, so it makes no horizontal bar, while ${other}. A two-sided limit needs both.`;
  }
  if (left.type === 'finite' && right.type === 'finite') {
    return `${dne}On the horizontal bars, ${going(left, 'left', L)} but ${going(right, 'right', R)}. The gap between them never closes, so there is no single number between them.`;
  }
  if (left.type === 'infinite' && right.type === 'infinite') {
    if (left.sign === right.sign) {
      const inf = left.sign > 0 ? '∞' : '−∞';
      return `${dne}Both horizontal bars keep ${left.sign > 0 ? 'rising' : 'falling'} and never settle on a number. Because they go the same way, this is often written as “= ${inf}”.`;
    }
    return `${dne}On the horizontal bars, ${going(left, 'left', L)}, while ${going(right, 'right', R)}. They move apart instead of together.`;
  }
  if (left.type === 'oscillates' && right.type === 'oscillates') {
    const how = left.unbounded || right.unbounded
      ? 'swinging up and down further and further'
      : `swinging between about ${rough(Math.min(left.lo, right.lo))} and ${rough(Math.max(left.hi, right.hi))}, however close they get`;
    return `${dne}Both horizontal bars keep ${how}, so they never settle on one number.`;
  }
  return `${dne}On the horizontal bars, ${going(left, 'left', L)}, while ${going(right, 'right', R)}. They never close in on one number.`;
}

// The limit in proper notation, with its answer once the bars have closed in.
function showNotation(withAnswer) {
  const { answer, pointTree, fnTree } = state.problem;
  const value = withAnswer && answer.type === 'exists' ? nice(answer.value) : null;
  notation.innerHTML = LimitNotation.limit(pointTree, fnTree, value);
  if (withAnswer && !value) notation.innerHTML += span('none', answer.type === 'unsure' ? "can't tell" : 'does not exist');
  notation.hidden = false;
  notation.scrollLeft = withAnswer ? notation.scrollWidth : 0; // keep the answer in sight
}

function showResult() {
  showNotation(true);
  story.innerHTML = explain();
}

// ---------- Animation ----------

function stop() {
  state.timers.forEach(clearTimeout);
  state.timers = [];
  cancelAnimationFrame(state.raf);
}

// Clear the graph and answer, and check what has been typed.
function reset() {
  stop();
  clearBars();
  ['grid', 'dots'].forEach((id) => $(id).replaceChildren());
  $('curve').setAttribute('d', '');
  notation.replaceChildren();
  notation.hidden = true;
  story.textContent = 'Enter a limit, then press → to see the bars close in on it.';
  state.problem = null;

  let error = '';
  const check = (input, read) => {
    let out = null;
    try { out = read(input.value); } catch (e) { error ||= e.message; }
    input.setAttribute('aria-invalid', String(out === null));
    return out;
  };
  const c = check(pointInput, LimitMath.parseNumber);
  const parsed = check(fnInput, LimitMath.parse);
  $('error').hidden = !error;
  $('error').textContent = error;
  goBtn.disabled = Boolean(error);
  return error ? null : { c, parsed };
}

function tween(ms, onFrame, done) {
  const t0 = performance.now();
  const frame = (now) => {
    const t = clamp((now - t0) / ms, 0, 1);
    onFrame(t);
    if (t < 1) state.raf = requestAnimationFrame(frame);
    else done();
  };
  state.raf = requestAnimationFrame(frame);
}

function play() {
  const entered = reset();
  if (!entered) return;
  const { c, parsed } = entered;
  const f = LimitMath.makeFunction(parsed, c);
  const pointText = pointInput.value.trim().replace('-', '−').replace(/pi/gi, 'π');
  const problem = { f, c, pointText, answer: LimitMath.findLimit(f, c), fnTree: parsed.tree, pointTree: LimitMath.parse(pointInput.value).tree };
  problem.d0 = startDistance(problem);
  state.problem = problem;
  state.view = chooseView(problem);
  const { d0 } = problem;

  drawGrid();
  drawCurve();
  goBtn.disabled = true;
  showNotation(false);
  story.innerHTML = `Here is the graph. What happens to <i>y</i> as <i>x</i> gets close to ${pointText}?`;
  if ($('view').getBoundingClientRect().bottom > window.innerHeight) $('view').scrollIntoView({ block: 'start' });

  state.timers.push(setTimeout(() => {
    story.innerHTML = `Two vertical bars, one on the ${L('left')} of <i>x</i> = ${pointText} and one on the ${R('right')}.`;
    tween(VERTICAL_MS, (t) => drawBars(d0, ease(Math.min(1, t * 2)), 0), () => {
      story.innerHTML = 'Where each vertical bar meets the graph, a horizontal bar shows the height.';
      tween(LEVEL_MS, (t) => drawBars(d0, 1, ease(Math.min(1, t * 2))), () => {
        story.innerHTML = `Slide the vertical bars in toward <i>x</i> = ${pointText}, and watch the horizontal bars.`;
        tween(SLIDE_MS, (t) => drawBars(d0 * CLOSEST ** ease(t), 1, 1), () => {
          drawBars(d0 * CLOSEST, 1, 1, problem.answer.type !== 'unsure');
          showResult();
          goBtn.disabled = false;
        });
      });
    });
  }, GRAPH_MS));
}

// ---------- Events ----------

pointInput.addEventListener('input', reset);
fnInput.addEventListener('input', reset);
goBtn.addEventListener('click', play);
$('reset').addEventListener('click', reset);
$('examples').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  pointInput.value = btn.dataset.point;
  fnInput.value = btn.dataset.fn;
  reset();
});

reset();
