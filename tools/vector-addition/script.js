// Vector addition: the triangle law and the parallelogram law.
// Vectors live on a grid of whole units, with y going up. Both laws start a at `tail`.
//   Triangle:      b starts somewhere else and slides so its tail is at the head of a. The
//                  vector from A to its head is a + b. Doing it the other way round lands there too.
//   Parallelogram: a and b tail to tail at A. Copies of each slide along the other to D, and
//                  the diagonal AD is a + b.
// Everything is drawn from the state, so the vectors can be dragged at any moment.

const W = 720;                 // size of the drawing in pixels
const H = 440;
const VIEW = { x0: -4, x1: 14, y0: -3, y1: 8 }; // the grid shown when everything fits in it
const MARGIN = 1;              // space kept around the drawing, in grid units
const EDGE = 48;               // ... and in pixels, whichever is more
const LIMIT = 99;              // largest coordinate allowed
const MOVE_MS = 1700;
const PAUSE_MS = 900;
const HEAD = 15;               // arrowhead length in pixels

// The chips for each law, and the moves the chips after the first one play.
const STAGES = {
  add: ['Two vectors', 'Head to tail', 'Sum: a + b', 'The other order'],
  subtract: ['Two vectors', 'Reverse b', 'Head to tail', 'Difference: a − b', 'The other order'],
  parallelogram: ['Tail to tail', 'Complete the parallelogram', 'Diagonal: a + b'],
};
const MOVES = {
  add: ['slide', 'sum', 'other'],
  subtract: ['flip', 'slide', 'sum', 'other'],
  parallelogram: ['slide', 'diagonal'],
};
// The triangle law can subtract: a − b is a + (−b), so b is reversed before it slides.
const kind = (st = state) => (st.law === 'parallelogram' ? 'parallelogram' : st.op);

const $ = (id) => document.getElementById(id);
const state = {
  law: 'triangle',
  op: 'add',                   // add or subtract, in the triangle law
  a: { x: 4, y: 5 },
  b: { x: 7, y: 0 },
  tail: { x: 0, y: 0 },        // tail of a (A in the parallelogram law)
  start: { x: -3, y: -2 },     // tail of b before it moves, in the triangle law
  step: 0,                     // steps finished
  t: 0,                        // progress of the step under way
  moving: false,
  playing: false,
  raf: 0,
  timer: 0,
};

// ---------- Geometry ----------

const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y });
const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const scale = (p, k) => ({ x: p.x * k, y: p.y * k });
const lerp = (p, q, t) => add(p, scale(sub(q, p), t));
const len = (p) => Math.hypot(p.x, p.y);
const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const inView = (p) => p.x >= VIEW.x0 + MARGIN && p.x <= VIEW.x1 - MARGIN && p.y >= VIEW.y0 + MARGIN && p.y <= VIEW.y1 - MARGIN;

// ---------- Zooming to fit ----------
// The grid stays still while handles are dragged, and they can't leave it. When the animation
// plays, the grid zooms to the usual one widened to take in every point the law will draw.

let view = { ...VIEW, u: W / (VIEW.x1 - VIEW.x0) }; // u: pixels per grid unit
const px = (p) => ({ x: (p.x - view.x0) * view.u, y: (view.y1 - p.y) * view.u });

// What the triangle law adds to a: b, or −b when subtracting.
const second = (st = state) => (kind(st) === 'subtract' ? scale(st.b, -1) : st.b);

function pointsDrawn() {
  const { a, tail, start, b } = state;
  const c = second();
  const corners = [tail, add(tail, a), add(tail, c), add(tail, add(a, c))];
  return state.law === 'triangle' ? corners.concat([start, add(start, b)]) : corners;
}

// Everything drawn at the step on screen, which has to stay inside the grid while dragging.
function pointsShown(st = state) {
  const { a, b, tail, start, step, moving } = st;
  const at = (name) => firstMove() + MOVES[kind(st)].indexOf(name);
  const shown = (name) => step > at(name) || (step === at(name) && moving);
  const pts = [tail, add(tail, a)];
  if (st.law === 'parallelogram') return pts.concat([add(tail, b)], shown('slide') ? [add(tail, add(a, b))] : []);
  const c = second(st);
  if (!shown('slide') || moving) pts.push(start, add(start, b));
  if (shown('slide')) pts.push(add(tail, add(a, c)));
  if (shown('other')) pts.push(add(tail, c));
  return pts;
}

// The grid that fits every step of the law.
function fittedView() {
  const base = VIEW;
  // The margin is at least EDGE pixels, so handles aren't cut off when zoomed out. The zoom
  // depends on the margin, so work it out twice.
  let x0;
  let x1;
  let y0;
  let y1;
  let margin = MARGIN;
  for (let pass = 0; pass < 2; pass++) {
    [x0, x1, y0, y1] = [base.x0, base.x1, base.y0, base.y1];
    pointsDrawn().forEach((p) => {
      x0 = Math.min(x0, p.x - margin);
      x1 = Math.max(x1, p.x + margin);
      y0 = Math.min(y0, p.y - margin);
      y1 = Math.max(y1, p.y + margin);
    });
    const u = Math.min(W / (x1 - x0), H / (y1 - y0));
    margin = Math.max(MARGIN, EDGE / u);
  }
  // Keep the drawing's shape, adding the extra space evenly on both sides.
  const wide = (x1 - x0) / (y1 - y0) > W / H;
  if (wide) {
    const extra = ((x1 - x0) * H) / W - (y1 - y0);
    y0 -= extra / 2;
    y1 += extra / 2;
  } else {
    const extra = ((y1 - y0) * W) / H - (x1 - x0);
    x0 -= extra / 2;
    x1 += extra / 2;
  }
  return { x0, x1, y0, y1, u: W / (x1 - x0) };
}

function setView(next) {
  view = { ...next, u: W / (next.x1 - next.x0) };
  drawGrid();
}

// Whether a point is inside the grid on screen, clear of its edge by enough for a handle.
const onScreen = (p) => {
  const m = 22 / view.u;
  return p.x >= view.x0 + m && p.x <= view.x1 - m && p.y >= view.y0 + m && p.y <= view.y1 - m;
};

// Zoom smoothly to fit every step, then carry on.
const ZOOM_MS = 700;
function zoomThen(then) {
  const from = { ...view };
  const to = fittedView();
  if (['x0', 'x1', 'y0', 'y1'].every((k) => Math.abs(to[k] - from[k]) < 1e-6)) return then();
  const t0 = performance.now();
  const frame = (now) => {
    const t = clamp((now - t0) / ZOOM_MS, 0, 1);
    const e = ease(t);
    setView({ x0: from.x0 + (to.x0 - from.x0) * e, x1: from.x1 + (to.x1 - from.x1) * e, y0: from.y0 + (to.y0 - from.y0) * e, y1: from.y1 + (to.y1 - from.y1) * e });
    draw();
    if (t < 1) state.raf = requestAnimationFrame(frame);
    else then();
  };
  state.raf = requestAnimationFrame(frame);
}

// Distance from point p to the segment from q to r.
function toSegment(p, q, r) {
  const d = sub(r, q);
  const k = clamp(((p.x - q.x) * d.x + (p.y - q.y) * d.y) / (d.x * d.x + d.y * d.y || 1), 0, 1);
  return len(sub(p, add(q, scale(d, k))));
}

// Somewhere to draw b on its own in the triangle law: inside the view and clear of the
// triangle, as close to the tail of a as that allows.
function freeStart(a, b, P) {
  const B = add(P, a);
  const C = add(B, b);
  const segments = [[P, B], [B, C], [P, C], [P, add(P, b)], [add(P, b), C]];
  const clear = (p) => segments.every(([q, r]) => toSegment(p, q, r) >= 1.5);
  let best = null;
  for (let x = VIEW.x0 + 1; x <= VIEW.x1 - 1; x++) {
    for (let y = VIEW.y0 + 1; y <= VIEW.y1 - 1; y++) {
      const s = { x, y };
      const e = add(s, b);
      if (!inView(s) || !inView(e)) continue;
      if (![0, 0.25, 0.5, 0.75, 1].every((k) => clear(lerp(s, e, k)))) continue;
      const score = len(sub(s, add(P, { x: -1, y: 0 })));
      if (!best || score < best.score) best = { s, score };
    }
  }
  return best && best.s;
}

// Vectors can't be zero, and coordinates stay below LIMIT. Anything else fits, by zooming out.
function fits({ a, b, tail, start }) {
  if (!len(a) || !len(b)) return false;
  return [a, b, tail, start].every((p) => Math.abs(p.x) <= LIMIT && Math.abs(p.y) <= LIMIT);
}

// ---------- Drawing ----------

function el(parent, tag, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

// Every unit when there's room, otherwise every 5 or 10 units.
function drawGrid() {
  const g = $('grid');
  g.replaceChildren();
  const every = view.u >= 14 ? 1 : view.u >= 4 ? 5 : 10;
  for (let x = Math.ceil(view.x0 / every) * every; x <= view.x1; x += every) {
    const at = px({ x, y: 0 }).x;
    el(g, 'line', { class: 'grid-line', x1: at, x2: at, y1: 0, y2: H });
  }
  for (let y = Math.ceil(view.y0 / every) * every; y <= view.y1; y += every) {
    const at = px({ x: 0, y }).y;
    el(g, 'line', { class: 'grid-line', y1: at, y2: at, x1: 0, x2: W });
  }
}

// A name with an arrow over each letter, such as a or a + b, centred at (x, y) in pixels.
function vectorName(parent, x, y, text) {
  const t = el(parent, 'text', { class: 'name', x, y }, text);
  const n = t.getNumberOfChars();
  for (let i = 0; i < n; i++) {
    if (!/[a-z]/.test(text[i])) continue;
    const s = t.getStartPositionOfChar(i).x;
    const e = t.getEndPositionOfChar(i).x;
    const top = t.getExtentOfChar(i).y - 2;
    el(parent, 'path', { class: 'name-arrow', d: `M ${s - 1} ${top} H ${e + 2} M ${e - 2} ${top - 3} L ${e + 2} ${top} L ${e - 2} ${top + 3}` });
  }
}

// An arrow from p to q (grid units), drawn `grow` of the way. The name sits beside its middle,
// on the side away from `away`.
function arrow(cls, p, q, name, away, grow = 1) {
  const g = el($('drawing'), 'g', { class: cls });
  const from = px(p);
  const end = px(lerp(p, q, grow));
  const d = { x: end.x - from.x, y: end.y - from.y };
  const size = Math.hypot(d.x, d.y);
  if (size < 2) return;
  const u = { x: d.x / size, y: d.y / size };
  const head = Math.min(HEAD, size * 0.6);
  const base = { x: end.x - u.x * head, y: end.y - u.y * head };
  el(g, 'line', { class: 'shaft', x1: from.x, y1: from.y, x2: base.x + u.x, y2: base.y + u.y });
  el(g, 'path', { class: 'head', d: `M ${end.x} ${end.y} L ${base.x - u.y * head * 0.42} ${base.y + u.x * head * 0.42} L ${base.x + u.y * head * 0.42} ${base.y - u.x * head * 0.42} Z` });
  if (!name || grow < 1) return;
  const mid = { x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 };
  let n = { x: -u.y, y: u.x };
  const w = px(away);
  if ((w.x - mid.x) * n.x + (w.y - mid.y) * n.y > 0) n = { x: -n.x, y: -n.y };
  const gap = 20 + 8 * Math.abs(n.y) + (name.length > 1 ? 14 * Math.abs(n.x) : 0);
  vectorName(g, mid.x + n.x * gap, mid.y + n.y * gap, name);
}

// A point's letter, pushed away from `centre`.
function pointName(p, letter, centre) {
  const at = px(p);
  const c = px(centre);
  let d = { x: at.x - c.x, y: at.y - c.y };
  const size = Math.hypot(d.x, d.y) || 1;
  d = { x: d.x / size, y: d.y / size };
  el($('drawing'), 'text', { class: 'point', x: at.x + d.x * 20, y: at.y + d.y * 20 }, letter);
}

// The angle at `p` from direction u to direction v (both grid vectors), with its label.
function angleMark(p, u, v, label) {
  const at = px(p);
  const ang = (w) => Math.atan2(-w.y, w.x);
  let a1 = ang(u);
  let a2 = ang(v);
  let sweep = a2 - a1;
  while (sweep <= -Math.PI) sweep += 2 * Math.PI;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  if (Math.abs(sweep) < 0.05 || Math.abs(Math.abs(sweep) - Math.PI) < 0.05) return;
  const r = 30;
  const s = { x: at.x + r * Math.cos(a1), y: at.y + r * Math.sin(a1) };
  const e = { x: at.x + r * Math.cos(a1 + sweep), y: at.y + r * Math.sin(a1 + sweep) };
  el($('drawing'), 'path', { class: 'angle', d: `M ${s.x} ${s.y} A ${r} ${r} 0 0 ${sweep > 0 ? 1 : 0} ${e.x} ${e.y}` });
  const mid = a1 + sweep / 2;
  const out = Math.max(r + 16, 15 / Math.sin(Math.abs(sweep) / 2));
  const tx = at.x + out * Math.cos(mid);
  el($('drawing'), 'text', {
    class: 'angle-text', x: tx, y: at.y + out * Math.sin(mid),
    'text-anchor': Math.cos(mid) > 0.3 ? 'start' : Math.cos(mid) < -0.3 ? 'end' : 'middle',
  }, label);
}

const angleBetween = (u, v) => Math.round((Math.acos(clamp((u.x * v.x + u.y * v.y) / (len(u) * len(v)), -1, 1)) * 180) / Math.PI);

// How far along a move is, by name: 1 when finished, 0 before it starts or if this law has none.
function moved(name) {
  const i = MOVES[kind()].indexOf(name);
  return i < 0 ? 0 : progress(firstMove() + i);
}

// How far along each step is: 1 when finished, 0 before it starts.
function progress(i) {
  if (i < state.step) return 1;
  if (i === state.step && state.moving) return ease(state.t);
  return 0;
}

function drawParallelogram() {
  const { a, b, tail: A } = state;
  const B = add(A, b);
  const C = add(A, a);
  const D = add(C, b);
  const centre = lerp(A, D, 0.5);
  const [slide, diagonal] = [progress(0), progress(1)];

  if (slide > 0) {
    arrow('vec copy', lerp(A, C, slide), add(lerp(A, C, slide), b), slide === 1 ? 'b' : '', centre);
    arrow('vec copy', lerp(A, B, slide), add(lerp(A, B, slide), a), slide === 1 ? 'a' : '', centre);
  }
  if (diagonal > 0) arrow('sum', A, D, 'a + b', B, diagonal);
  arrow('vec', A, C, 'a', centre);
  arrow('vec', A, B, 'b', centre);
  angleMark(A, b, a, 'θ');
  if (diagonal === 1) angleMark(B, a, scale(b, -1), '180° − θ');

  pointName(A, 'A', centre);
  pointName(B, 'B', centre);
  pointName(C, 'C', centre);
  if (slide === 1) pointName(D, 'D', centre);
  // Moving A keeps B and C where they are, so both vectors change.
  return [
    { label: 'Point A, the tails of a and b', tail: true, at: A, set: (p) => ({ tail: p, a: sub(C, p), b: sub(B, p) }) },
    { label: 'Head of vector a', at: C, set: (p) => ({ a: sub(p, A) }) },
    { label: 'Head of vector b', at: B, set: (p) => ({ b: sub(p, A) }) },
  ];
}

function drawTriangle() {
  const { a, b, start, tail: A } = state;
  const minus = kind() === 'subtract';
  const [flip, slide, sum, other] = ['flip', 'slide', 'sum', 'other'].map(moved);
  const c = second();                       // the vector added to a
  const cName = minus ? '−b' : 'b';
  const B = add(A, a);
  const C = add(B, c);

  if (other > 0) {
    // The second vector first from the tail of a (growing in), then a from its head.
    const appear = clamp(other / 0.35, 0, 1);
    const cHead = add(A, c);
    arrow('vec copy', A, cHead, appear === 1 ? cName : '', C, appear);
    const along = clamp((other - 0.35) / 0.65, 0, 1);
    if (along > 0) arrow('vec copy', lerp(A, cHead, along), add(lerp(A, cHead, along), a), along === 1 ? 'a' : '', C);
  }
  if (sum > 0) arrow('sum', A, C, minus ? 'a − b' : 'a + b', B, sum);
  arrow('vec', A, B, 'a', C);
  const handles = [
    { label: 'Tail of vector a', tail: true, at: A, set: (p) => ({ tail: p, a: sub(B, p) }) },
    { label: 'Head of vector a', at: B, set: (p) => ({ a: sub(p, A) }) },
  ];

  // Reversing: b turns half a circle about its middle, leaving a faint b where it was.
  if (flip > 0 && flip < 1) {
    const mid = add(start, scale(b, 0.5));
    const turn = Math.PI * flip;
    const half = { x: (b.x * Math.cos(turn) - b.y * Math.sin(turn)) / 2, y: (b.x * Math.sin(turn) + b.y * Math.cos(turn)) / 2 };
    arrow('vec ghost-vec', start, add(start, b), '', A);
    arrow('vec', sub(mid, half), add(mid, half), '', A);
    return handles;
  }

  // The second vector on its own: b from `start`, or once reversed, −b from the head of b.
  // Until it is reversed, that is still plain b.
  const reversed = minus && flip === 1;
  const d = minus && !reversed ? b : c;
  const dName = minus && !reversed ? 'b' : cName;
  const own = reversed ? add(start, b) : start;
  if (slide > 0 && slide < 1) arrow('vec ghost-vec', own, add(own, d), '', A);
  const cTail = lerp(own, B, slide);
  const cHead = add(cTail, d);
  arrow('vec', cTail, cHead, dName, slide === 1 ? A : add(cTail, { x: -d.y, y: d.x }));

  // Each vector can be moved by either end. Once it sits on the head of a, its tail moves with a.
  // Dragging −b sets b to its opposite, and b's own tail is where −b's head is.
  const toB = (v) => (reversed ? scale(v, -1) : v);
  if (slide === 0) {
    handles.push({
      label: `Tail of vector ${dName}`, tail: true, at: cTail,
      set: (p) => ({ b: toB(sub(cHead, p)), start: reversed ? cHead : p }),
    });
  }
  handles.push({
    label: `Head of vector ${dName}`, at: cHead,
    set: (p) => (slide === 0 && reversed ? { b: toB(sub(p, cTail)), start: p } : { b: toB(sub(p, cTail)) }),
  });
  return handles;
}

let handles = [];
function draw() {
  $('drawing').replaceChildren();
  handles = state.law === 'parallelogram' ? drawParallelogram() : drawTriangle();
  // A fixed set of circles, so that one being dragged is never replaced mid-drag.
  const layer = $('handles');
  while (layer.children.length < 4) {
    const c = el(layer, 'circle', { class: 'handle', tabindex: 0, role: 'slider' });
    hookHandle(c, layer.children.length - 1);
  }
  [...layer.children].forEach((c, i) => {
    const h = handles[i];
    c.style.display = h ? '' : 'none';
    if (!h) return;
    const p = px(h.at);
    c.setAttribute('cx', p.x);
    c.setAttribute('cy', p.y);
    c.setAttribute('r', h.tail ? 8 : 10);
    c.classList.toggle('tail', Boolean(h.tail));
    c.setAttribute('aria-label', h.label);
    c.setAttribute('aria-valuetext', `(${h.at.x}, ${h.at.y}). Arrow keys move it.`);
  });

  // Steps, caption and the numbers.
  const current = (state.moving ? state.step + 1 : state.step) - firstMove();
  [...$('stages').children].forEach((li, i) => {
    if (i === current) li.firstChild.setAttribute('aria-current', 'step');
    else li.firstChild.removeAttribute('aria-current');
  });
  $('caption').innerHTML = caption();
  $('hint').innerHTML = state.law === 'triangle'
    ? `Drag the hollow handles to move the heads of ${v('a')} and ${v('b')}, and the solid ones to move their tails.`
    : `Drag the hollow handles to move the heads of ${v('a')} and ${v('b')}, and the solid one to move A, their tails.`;
  const s = add(state.a, second());
  const op = kind() === 'subtract' ? '−' : '+';
  const mag = (p) => (Number.isInteger(len(p)) ? String(len(p)) : `√${p.x * p.x + p.y * p.y} ≈ ${len(p).toFixed(2)}`);
  const xy = (p) => `(${p.x}, ${p.y})`.replace(/-/g, '−');
  $('values').innerHTML = `${v('a')} = ${xy(state.a)}, &nbsp;${v('b')} = ${xy(state.b)}, &nbsp;` +
    `<b class="sum-text">${v('a')} ${op} ${v('b')} = ${xy(s)}</b>, &nbsp;|${v('a')} ${op} ${v('b')}| = ${mag(s)}` +
    (state.law === 'parallelogram' ? `, &nbsp;θ = ${angleBetween(state.a, state.b)}°` : '');
  $('play').textContent = state.playing ? 'Pause' : state.step === stepCount() ? 'Replay' : 'Play';
}

const v = (x) => `<span class="vec">${x}</span>`;
function caption() {
  const done = state.step;
  const busy = state.moving;
  if (state.law === 'parallelogram') {
    if (busy && done === 0) return `Slide a copy of ${v('b')} along ${v('a')}, and a copy of ${v('a')} along ${v('b')}. They meet at D.`;
    if (busy) return `Draw the diagonal from A to D.`;
    if (done === 0) return `${v('a')} and ${v('b')} are placed <b>tail to tail</b> at A, with angle θ between them. Press Play to add them.`;
    if (done === 1) return `The copies complete the <b>parallelogram</b> ABDC. Opposite sides are equal vectors: AC = BD = ${v('a')} and AB = CD = ${v('b')}.`;
    return `<b>Parallelogram law:</b> the sum is the diagonal, <span class="sum-text">${v('a')} + ${v('b')} = AB + BD = AD</span>. The angle at B is 180° − θ, since the parallelogram's angles next to each other add to 180°.`;
  }
  if (kind() === 'subtract') return subtractCaption();
  if (busy && done === 1) return `Translate ${v('b')} so that its tail is at the head of ${v('a')}. Its length and direction don't change.`;
  if (busy && done === 2) return `Draw the vector from the tail of ${v('a')} to the head of ${v('b')}.`;
  if (busy) return `Now the other order: ${v('b')} first, then ${v('a')} from the head of ${v('b')}.`;
  if (done <= 1) return `Two vectors, ${v('a')} and ${v('b')}, in different places. Press Play to put them <b>head to tail</b>.`;
  if (done === 2) return `${v('b')} now starts where ${v('a')} ends.`;
  if (done === 3) return `<b>Triangle law:</b> the sum <span class="sum-text">${v('a')} + ${v('b')}</span> goes from the tail of ${v('a')} to the head of ${v('b')}, closing the triangle.`;
  return `Translating ${v('a')} to the head of ${v('b')} instead ends at the same point, so ${v('a')} + ${v('b')} = ${v('b')} + ${v('a')}. The two orders together make a parallelogram.`;
}

function subtractCaption() {
  const moves = MOVES.subtract;
  const i = state.step - firstMove();
  const now = state.moving ? moves[i] : null;
  const last = state.moving ? null : moves[i - 1];
  const nb = v('−b');
  const diff = `<span class="sum-text">${v('a')} − ${v('b')}</span>`;
  if (now === 'flip') return `Reverse ${v('b')}: ${nb} has the same length, but points the opposite way.`;
  if (now === 'slide') return `Translate ${nb} so that its tail is at the head of ${v('a')}.`;
  if (now === 'sum') return `Draw the vector from the tail of ${v('a')} to the head of ${nb}.`;
  if (now === 'other') return `Now the other order: ${nb} first, then ${v('a')} from the head of ${nb}.`;
  if (!last) return `Two vectors, ${v('a')} and ${v('b')}. To subtract ${v('b')}, add its opposite: ${v('a')} − ${v('b')} = ${v('a')} + (${nb}). Press Play.`;
  if (last === 'flip') return `${nb} is ${v('b')} reversed.`;
  if (last === 'slide') return `${nb} now starts where ${v('a')} ends.`;
  if (last === 'sum') return `<b>Triangle law:</b> ${diff} = ${v('a')} + (${nb}) goes from the tail of ${v('a')} to the head of ${nb}.`;
  return `Translating ${v('a')} to the head of ${nb} instead ends at the same point, so ${v('a')} + (${nb}) = (${nb}) + ${v('a')}.`;
}

// ---------- Steps and animation ----------

// Each chip after the first is one move. The triangle law counts its moves from 1, so that
// its progress(1) is the slide, matching the chip numbers.
const firstMove = () => (state.law === 'parallelogram' ? 0 : 1);
const stepCount = () => firstMove() + MOVES[kind()].length;

function buildStages() {
  $('stages').innerHTML = STAGES[kind()].map((name, i) =>
    `<li><button type="button" data-i="${i}">${i + 1}. ${name.replace(/\b([ab])\b/g, '<i>$1</i>')}</button></li>`).join('');
  document.querySelectorAll('#laws button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.law === state.law)));
  document.querySelectorAll('#ops button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.op === state.op)));
  $('ops').hidden = state.law !== 'triangle';
}

function stop() {
  cancelAnimationFrame(state.raf);
  clearTimeout(state.timer);
  state.playing = false;
}

function goTo(step) {
  stop();
  Object.assign(state, { step, t: 0, moving: false });
  draw();
}

function reset() {
  goTo(firstMove());
}

function runMove(onDone) {
  let last = performance.now();
  state.moving = true;
  const frame = (now) => {
    state.t = clamp(state.t + Math.max(0, now - last) / MOVE_MS, 0, 1);
    last = now;
    if (state.t < 1) {
      state.raf = requestAnimationFrame(frame);
    } else {
      Object.assign(state, { step: state.step + 1, t: 0, moving: false });
      onDone();
    }
    draw();
  };
  state.raf = requestAnimationFrame(frame);
}

function play() {
  if (state.playing) {
    stop();
    draw();
    return;
  }
  if (state.step === stepCount()) reset();
  state.playing = true;
  const next = () => {
    if (state.step < stepCount()) {
      state.timer = setTimeout(() => runMove(next), PAUSE_MS);
    } else {
      state.playing = false;
    }
  };
  zoomThen(() => runMove(next));
  draw();
}

// ---------- Dragging ----------

function tryChange(change) {
  const next = { a: state.a, b: state.b, tail: state.tail, start: state.start, ...change };
  if (!fits(next)) return;
  const same = ['a', 'b', 'tail', 'start'].every((k) => next[k].x === state[k].x && next[k].y === state[k].y);
  if (same || !pointsShown({ ...state, ...next }).every(onScreen)) return;
  Object.assign(state, next);
  draw();
}

function hookHandle(c, i) {
  const svg = $('svg');
  c.addEventListener('pointerdown', (e) => {
    c.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  c.addEventListener('pointermove', (e) => {
    if (!c.hasPointerCapture(e.pointerId)) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    // Stop at the edge of the grid: the nearest whole point that is on screen.
    const m = 22 / view.u;
    const world = {
      x: clamp(Math.round(p.x / view.u + view.x0), Math.ceil(view.x0 + m), Math.floor(view.x1 - m)),
      y: clamp(Math.round(view.y1 - p.y / view.u), Math.ceil(view.y0 + m), Math.floor(view.y1 - m)),
    };
    tryChange(handles[i].set(world));
  });
  c.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const at = handles[i].at;
    tryChange(handles[i].set({ x: at.x + d[0], y: at.y + d[1] }));
  });
}

// ---------- Events ----------

$('laws').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.law = btn.dataset.law;
  buildStages();
  reset();
  // The other law may draw somewhere the grid doesn't reach yet.
  if (!pointsShown().every(onScreen)) {
    setView(fittedView());
    draw();
  }
});

// A chip shows its step: the picture before it, then the step playing.
$('stages').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const i = Number(btn.dataset.i);
  if (i === 0) return goTo(firstMove());
  goTo(i - 1 + firstMove());
  state.playing = true;
  zoomThen(() => runMove(() => { state.playing = false; }));
  draw();
});

$('ops').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.op = btn.dataset.op;
  buildStages();
  reset();
});

$('play').addEventListener('click', play);
$('reset').addEventListener('click', reset);

setView(VIEW);
state.start = freeStart(state.a, state.b, state.tail);
buildStages();
reset();
