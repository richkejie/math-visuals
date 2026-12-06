// Scalar multiplication: a vector a times a number k.
// Vectors live on a grid of whole units, with y going up. ka is drawn on top of a, from the same
// tail, with the shorter of the two in front so both can be seen. Playing starts ka as a copy of a and scales it
// from 1 to k: it stretches or shrinks, and for negative k it shrinks to nothing and grows the
// other way. Everything is drawn from the state, so a can be dragged at any moment.

const W = 720;                 // size of the drawing in pixels
const H = 440;
const VIEW = { x0: -9, x1: 9, y0: -5.5, y1: 5.5 }; // the grid shown when everything fits in it
const MARGIN = 1;              // space kept around the drawing, in grid units
const EDGE = 48;               // ... and in pixels, whichever is more
const HEAD = 15;               // arrowhead length in pixels
const COPY_MS = 600;           // pause after the copy of a appears
const ZOOM_MS = 700;
const K_MAX = 1000;            // largest size of k allowed

const $ = (id) => document.getElementById(id);
const state = {
  a: { x: 4, y: 2 },
  tail: { x: -2, y: -1 },
  k: 2,
  kText: '2',                  // k without its sign, as typed: 2, 0.5, (1/3)
  s: 1,                        // the multiple drawn so far: 1 up to k
  shown: false,                // whether ka is drawn
  moving: false,
  raf: 0,
  timer: 0,
};

// ---------- Numbers and geometry ----------

const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y });
const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const scale = (p, k) => ({ x: p.x * k, y: p.y * k });
const lerp = (p, q, t) => add(p, scale(sub(q, p), t));
const len = (p) => Math.hypot(p.x, p.y);
const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round2 = (n) => Math.round(n * 100) / 100;

// 2 → "2", -1.5 → "−1.5".
const num = (n) => String(round2(n)).replace('-', '−');
// k with its sign, as typed: 2, −0.5, (1/3).
const kSigned = (k = state.k, text = state.kText) => (k < 0 ? '−' : '') + text;
// The name of ka: a, −a, 0a, 2.5a, (1/3)a, ...
function multipleName(k, text) {
  if (k === 1) return 'a';
  if (k === -1) return '−a';
  return `${kSigned(k, text)}a`;
}

// Reads 2, -1.5, .5, 1/3 or −3/4. Empty means 1. Returns { k, text } or { error }.
function readK(raw) {
  const s = raw.trim().replace(/[−–]/g, '-').replace(/\s+/g, '');
  if (!s) return { k: 1, text: '1' };
  const m = /^(-?)(\d+(?:\.\d+)?|\.\d+)(?:\/(\d+(?:\.\d+)?))?$/.exec(s);
  if (!m) return { error: '<i>k</i> must be a number, like 2, −1.5 or 1/3.' };
  const top = Number(m[2]);
  const bottom = m[3] === undefined ? 1 : Number(m[3]);
  if (bottom === 0) return { error: "<i>k</i> can't have 0 on the bottom of a fraction." };
  const size = top / bottom;
  if (size > K_MAX) return { error: `<i>k</i> must be from −${K_MAX} to ${K_MAX}.` };
  const text = m[3] === undefined ? String(top) : `(${top}/${bottom})`;
  return { k: m[1] && size ? -size : size, text };
}

// ---------- The view ----------
// The grid stays still while handles are dragged, and they can't leave it. When the animation
// plays, the grid zooms to the usual one widened to take in ka.

let view = { ...VIEW, u: W / (VIEW.x1 - VIEW.x0) }; // u: pixels per grid unit
const px = (p) => ({ x: (p.x - view.x0) * view.u, y: (view.y1 - p.y) * view.u });

function pointsShown(st = state) {
  const pts = [st.tail, add(st.tail, st.a)];
  if (st.shown) pts.push(add(st.tail, scale(st.a, st.k)));
  return pts;
}

// The grid that fits a and ka.
function fittedView() {
  const pts = [state.tail, add(state.tail, state.a), add(state.tail, scale(state.a, state.k))];
  let x0;
  let x1;
  let y0;
  let y1;
  let margin = MARGIN;
  // The margin is at least EDGE pixels, and the zoom depends on the margin, so work it out twice.
  for (let pass = 0; pass < 2; pass++) {
    [x0, x1, y0, y1] = [VIEW.x0, VIEW.x1, VIEW.y0, VIEW.y1];
    pts.forEach((p) => {
      x0 = Math.min(x0, p.x - margin);
      x1 = Math.max(x1, p.x + margin);
      y0 = Math.min(y0, p.y - margin);
      y1 = Math.max(y1, p.y + margin);
    });
    margin = Math.max(MARGIN, EDGE / Math.min(W / (x1 - x0), H / (y1 - y0)));
  }
  // Keep the drawing's shape, adding the extra space evenly on both sides.
  if ((x1 - x0) / (y1 - y0) > W / H) {
    const extra = ((x1 - x0) * H) / W - (y1 - y0);
    y0 -= extra / 2;
    y1 += extra / 2;
  } else {
    const extra = ((y1 - y0) * W) / H - (x1 - x0);
    x0 -= extra / 2;
    x1 += extra / 2;
  }
  return { x0, x1, y0, y1 };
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

// Zoom smoothly to fit, then carry on.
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

// ---------- Drawing ----------

function el(parent, tag, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

// Every unit when there's room, otherwise every 2, 5, 10, 20, 50, ... units, so the lines stay
// at least 14 pixels apart however far it zooms out. The axes are a little darker.
function drawGrid() {
  const g = $('grid');
  g.replaceChildren();
  let every = 1;
  for (let i = 0; every * view.u < 14; i++) every = [2, 5, 10][i % 3] * 10 ** Math.floor(i / 3);
  for (let x = Math.ceil(view.x0 / every) * every; x <= view.x1; x += every) {
    const at = px({ x, y: 0 }).x;
    el(g, 'line', { class: x === 0 ? 'axis-line' : 'grid-line', x1: at, x2: at, y1: 0, y2: H });
  }
  for (let y = Math.ceil(view.y0 / every) * every; y <= view.y1; y += every) {
    const at = px({ x: 0, y }).y;
    el(g, 'line', { class: y === 0 ? 'axis-line' : 'grid-line', y1: at, y2: at, x1: 0, x2: W });
  }
}

// A name with an arrow over each letter, such as a or 2a, centred at (x, y) in pixels.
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

// An arrow between two points in pixels. The name sits beside its middle, on the side `side`
// (a unit vector in pixels) points to.
function arrow(cls, from, end, name, side) {
  const g = el($('drawing'), 'g', { class: cls });
  const d = { x: end.x - from.x, y: end.y - from.y };
  const size = Math.hypot(d.x, d.y);
  if (size >= 2) {
    const u = { x: d.x / size, y: d.y / size };
    const head = Math.min(HEAD, size * 0.6);
    const base = { x: end.x - u.x * head, y: end.y - u.y * head };
    el(g, 'line', { class: 'shaft', x1: from.x, y1: from.y, x2: base.x + u.x, y2: base.y + u.y });
    el(g, 'path', { class: 'head', d: `M ${end.x} ${end.y} L ${base.x - u.y * head * 0.42} ${base.y + u.x * head * 0.42} L ${base.x + u.y * head * 0.42} ${base.y - u.x * head * 0.42} Z` });
  } else {
    // The zero vector: a ring round the point, so the tail handle doesn't hide it.
    el(g, 'circle', { class: 'zero', cx: from.x, cy: from.y, r: 14 });
  }
  if (!name) return;
  const mid = { x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 };
  const gap = 20 + 8 * Math.abs(side.y) + (name.length > 1 ? 7 * name.length * Math.abs(side.x) : 0);
  vectorName(g, mid.x + side.x * gap, mid.y + side.y * gap, name);
}

let handles = [];
function draw() {
  $('drawing').replaceChildren();
  const { a, tail } = state;
  const A = px(tail);
  const B = px(add(tail, a));
  // The names go on opposite sides: ka's below a on screen (or to its right if a is upright).
  const d = { x: B.x - A.x, y: B.y - A.y };
  const size = Math.hypot(d.x, d.y);
  let n = { x: -d.y / size, y: d.x / size };
  if (n.y < -1e-9 || (Math.abs(n.y) < 1e-9 && n.x < 0)) n = { x: -n.x, y: -n.y };

  const drawA = () => arrow('vec', A, B, 'a', { x: -n.x, y: -n.y });
  // The longer arrow goes behind, so the shorter one isn't hidden.
  const aInFront = state.shown && Math.abs(state.s) > 1;
  if (!aInFront) drawA();
  if (state.shown) {
    const end = { x: A.x + d.x * state.s, y: A.y + d.y * state.s };
    // While it changes, the label counts in tenths (or whole numbers once k is big).
    const step = Math.abs(state.k) >= 10 ? 1 : 10;
    const s = Math.round(state.s * step) / step + 0;
    const name = state.moving ? multipleName(s, String(Math.abs(s))) : multipleName(state.k, state.kText);
    arrow('multiple', A, end, name, n);
  }
  if (aInFront) drawA();

  handles = [
    { label: 'Tail of vector a', tail: true, at: tail, set: (p) => ({ tail: p, a: sub(add(tail, a), p) }) },
    { label: 'Head of vector a', at: add(tail, a), set: (p) => ({ a: sub(p, tail) }) },
  ];
  // A fixed set of circles, so that one being dragged is never replaced mid-drag.
  const layer = $('handles');
  while (layer.children.length < 2) {
    const c = el(layer, 'circle', { class: 'handle', tabindex: 0, role: 'slider' });
    hookHandle(c, layer.children.length - 1);
  }
  [...layer.children].forEach((c, i) => {
    const h = handles[i];
    const p = px(h.at);
    c.setAttribute('cx', p.x);
    c.setAttribute('cy', p.y);
    c.setAttribute('r', h.tail ? 8 : 10);
    c.classList.toggle('tail', Boolean(h.tail));
    c.setAttribute('aria-label', h.label);
    c.setAttribute('aria-valuetext', `(${num(h.at.x)}, ${num(h.at.y)}). Arrow keys move it.`);
  });

  $('caption').innerHTML = caption();
  const ka = scale(a, state.k);
  // Coordinates to 2 decimal places, after ≈ instead of = if that rounds them.
  const xy = (p) => `(${num(p.x)}, ${num(p.y)})`;
  const eq = [ka.x, ka.y].some((c) => Math.abs(c - round2(c)) > 1e-9) ? '≈' : '=';
  const mag = (p) => (Number.isInteger(len(p)) ? String(len(p)) : `√${p.x * p.x + p.y * p.y}`);
  const kAbs = Math.abs(state.k);
  const kaLen = kAbs === 0 ? '0' : kAbs === 1 ? mag(a) : `${state.kText} × ${mag(a)}${Number.isInteger(round2(len(ka))) && Math.abs(len(ka) - round2(len(ka))) < 1e-9 ? ` = ${len(ka)}` : ` ≈ ${len(ka).toFixed(2)}`}`;
  const kaName = state.k === 1 ? v('a') : state.k === -1 ? `−${v('a')}` : `${kSigned()}${v('a')}`;
  $('values').innerHTML = `${v('a')} = ${xy(a)}, &nbsp;|${v('a')}| = ${mag(a)}${Number.isInteger(len(a)) ? '' : ` ≈ ${len(a).toFixed(2)}`}` +
    (state.shown && !state.moving
      ? `<br><b class="multiple-text">${kaName} = ${kSigned()} × ${xy(a)} ${eq} ${xy(ka)}</b>, &nbsp;|${kaName}| = ${kaLen}`
      : '');
  $('play').textContent = state.moving ? 'Playing' : state.shown ? 'Replay' : 'Play';
}

const v = (x) => `<span class="vec">${x}</span>`;
function caption() {
  const { k } = state;
  const a = v('a');
  const ka = `<span class="multiple-text">${k === 1 ? a : k === -1 ? `−${a}` : `${kSigned()}${a}`}</span>`;
  const kt = kSigned();
  const size = state.kText.replace(/[()]/g, '');
  if (state.moving) {
    if (k < 0 && state.s > 0) return `Multiplying by a negative number: ${a} shrinks down to nothing ...`;
    if (k < 0) return `... then grows again, pointing the <b>opposite way</b>.`;
    if (k === 0) return `Multiplying by 0: ${a} shrinks down to nothing.`;
    if (k === 1) return `Multiplying by 1: ${a} stays the same.`;
    return k > 1 ? `Multiplying by ${kt}: ${a} stretches.` : `Multiplying by ${kt}: ${a} shrinks.`;
  }
  if (!state.shown) return `Type a number for <i>k</i>, then press Play to multiply ${a} by ${kt}.`;
  if (k === 0) return `${ka} is the <b>zero vector</b>, ${v('0')}. It has no length, and no direction.`;
  if (k === 1) return `1${a} = ${a}: multiplying by 1 changes nothing.`;
  if (k === -1) return `${ka} has the <b>same length</b> as ${a}, but points the <b>opposite way</b>.`;
  const parallel = ` ${ka} is parallel to ${a}.`;
  if (k > 1) return `${ka} points the <b>same way</b> as ${a}, and is <b>${size} times as long</b>.` + parallel;
  if (k > 0) return `${ka} points the <b>same way</b> as ${a}, and is only <b>${size} times as long</b>, so it is shorter.` + parallel;
  return `Because <i>k</i> is negative, ${ka} points the <b>opposite way</b> to ${a}. It is <b>${size} times as long</b>, since |<i>k</i>| = ${size}.` + parallel;
}

// ---------- Animation ----------

function stop() {
  cancelAnimationFrame(state.raf);
  clearTimeout(state.timer);
  state.moving = false;
}

function reset() {
  stop();
  state.shown = false;
  state.s = 1;
  draw();
}

// ka appears as a copy of a, then its multiple runs from 1 to k.
function play() {
  if (state.moving) return;
  stop();
  state.shown = false;
  state.moving = true;
  draw();
  zoomThen(() => {
    state.shown = true;
    state.s = 1;
    draw();
    state.timer = setTimeout(() => {
      const ms = Math.min(3500, 900 + 450 * Math.abs(state.k - 1));
      const t0 = performance.now();
      const frame = (now) => {
        const t = clamp((now - t0) / ms, 0, 1);
        state.s = 1 + (state.k - 1) * ease(t);
        if (t < 1) {
          state.raf = requestAnimationFrame(frame);
        } else {
          state.s = state.k;
          state.moving = false;
        }
        draw();
      };
      state.raf = requestAnimationFrame(frame);
    }, COPY_MS);
  });
}

// ---------- k ----------

// Read k from its box. If it isn't a number, say why and keep the last good k for the drawing.
function readInput() {
  const r = readK($('k').value);
  $('k').setAttribute('aria-invalid', String(Boolean(r.error)));
  $('error').hidden = !r.error;
  $('error').innerHTML = r.error || '';
  $('play').disabled = Boolean(r.error);
  if (!r.error) Object.assign(state, { k: r.k, kText: r.text });
  reset();
}

// ---------- Dragging ----------

function tryChange(change) {
  const next = { a: state.a, tail: state.tail, ...change };
  if (!len(next.a)) return;
  if (next.a.x === state.a.x && next.a.y === state.a.y && next.tail.x === state.tail.x && next.tail.y === state.tail.y) return;
  if (!pointsShown({ ...state, ...next }).every(onScreen)) return;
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

$('k').addEventListener('input', readInput);
$('k').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('play').disabled) play(); });
$('play').addEventListener('click', play);
$('reset').addEventListener('click', reset);
$('hint').innerHTML = `Drag the hollow handle to move the head of ${v('a')}, and the solid one to move its tail.`;

setView(VIEW);
readInput();
