// Sum of interior angles. A polygon with n sides is cut into n − 2 triangles by the diagonals
// from one corner, A. Each triangle's angles add to 180°, and together they make up exactly the
// polygon's interior angles, so the sum is 180° × (n − 2).
// Polygons are drawn with their corners on a circle, so they are always convex.

const CX = 250;
const CY = 250;
const R = 200;
const N_MIN = 3;
const N_MAX = 12;
const DIAG_MS = 650;           // drawing each diagonal
const TRI_MS = 1100;           // each triangle: fill, then its angles, then the next
const GAP_MS = 500;            // pause between drawing the diagonals and the triangles
const COLOURS = 5;             // triangle colours, c0 to c4, used in turn

const $ = (id) => document.getElementById(id);
const state = {
  n: 5,
  shape: 'regular',
  pts: [],                     // corners in SVG pixels, A first
  time: 0,                     // how far the animation has got, in ms
  playing: false,
  raf: 0,
};

// ---------- Geometry ----------

const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const len = (p) => Math.hypot(p.x, p.y);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (t) => t * t * (3 - 2 * t);
const rad = (d) => (d * Math.PI) / 180;

// The corners, going round from A at the bottom left. Irregular gaps between corners on the
// circle vary from 0.55 to 1.45 times the regular gap.
function makeShape() {
  const { n } = state;
  let gaps = Array.from({ length: n }, () => (state.shape === 'regular' ? 1 : 0.55 + Math.random() * 0.9));
  const total = gaps.reduce((s, g) => s + g, 0);
  gaps = gaps.map((g) => (g * 360) / total);
  // Put the middle of the last gap at the bottom, so the side from the last corner to A is
  // along the bottom (flat, for a regular polygon).
  let at = 90 + gaps[n - 1] / 2;
  state.pts = gaps.map((g) => {
    const p = { x: CX + R * Math.cos(rad(at)), y: CY + R * Math.sin(rad(at)) };
    at += g;
    return p;
  });
}

// The angle at corner p between the directions to q and r, in degrees.
function angleAt(p, q, r) {
  const u = sub(q, p);
  const w = sub(r, p);
  return (Math.acos(clamp((u.x * w.x + u.y * w.y) / (len(u) * len(w)), -1, 1)) * 180) / Math.PI;
}

// ---------- Timeline ----------
// First the n − 3 diagonals from A, one after another, then the n − 2 triangles one at a time.

const diagonals = () => state.n - 3;
const triStart = () => (diagonals() ? diagonals() * DIAG_MS + GAP_MS : 0);
const endTime = () => triStart() + (state.n - 2) * TRI_MS;

// How far diagonal i (from A to corner i + 2) is drawn, 0 to 1.
const diagonalShown = (i) => ease(clamp((state.time - i * DIAG_MS) / (DIAG_MS * 0.8), 0, 1));
// Triangle j: its fill fades in, then its angles, then it counts as 180°.
function triangleShown(j) {
  const t = state.time - triStart() - j * TRI_MS;
  return { fill: ease(clamp(t / 350, 0, 1)), angles: ease(clamp((t - 300) / 400, 0, 1)), counted: t >= 700 };
}
const counted = () => Array.from({ length: state.n - 2 }, (_, j) => triangleShown(j).counted).filter(Boolean).length;

// ---------- Drawing ----------

function el(parent, tag, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (text !== undefined) node.textContent = text;
  $(parent).append(node);
  return node;
}

const poly = (pts) => pts.map((p) => `${p.x},${p.y}`).join(' ');

// The angle at p between the directions to q and r, as a filled sector.
function sector(group, cls, p, q, r, radius, opacity = 1) {
  const u = sub(q, p);
  const w = sub(r, p);
  const a = { x: p.x + (u.x / len(u)) * radius, y: p.y + (u.y / len(u)) * radius };
  const b = { x: p.x + (w.x / len(w)) * radius, y: p.y + (w.y / len(w)) * radius };
  const sweep = u.x * w.y - u.y * w.x > 0 ? 1 : 0;
  const node = el(group, 'path', { class: cls, d: `M ${p.x} ${p.y} L ${a.x} ${a.y} A ${radius} ${radius} 0 0 ${sweep} ${b.x} ${b.y} Z` });
  if (opacity < 1) node.style.opacity = opacity;
}

// One size of angle mark for every corner, small enough for the shortest side.
function markRadius() {
  const { pts } = state;
  const shortest = Math.min(...pts.map((p, i) => len(sub(pts[(i + 1) % pts.length], p))));
  return clamp(shortest * 0.32, 16, 36);
}

function draw() {
  ['fills', 'angles', 'lines', 'labels'].forEach((id) => $(id).replaceChildren());
  const { pts, n } = state;
  const A = pts[0];
  const r = markRadius();

  // The interior angles, in grey.
  pts.forEach((p, i) => sector('angles', 'angle', p, pts[(i + n - 1) % n], pts[(i + 1) % n], r));

  // Triangles: A, corner j + 1, corner j + 2.
  for (let j = 0; j < n - 2; j++) {
    const tri = [A, pts[j + 1], pts[j + 2]];
    const c = `c${j % COLOURS}`;
    const shown = triangleShown(j);
    if (shown.fill > 0) {
      const f = el('fills', 'polygon', { class: `tri ${c}`, points: poly(tri) });
      f.style.opacity = shown.fill;
      const mid = { x: (tri[0].x + tri[1].x + tri[2].x) / 3, y: (tri[0].y + tri[1].y + tri[2].y) / 3 };
      const t = el('labels', 'text', { class: `tri-num ${c}`, x: mid.x, y: mid.y }, String(j + 1));
      t.style.opacity = shown.fill;
    }
    if (shown.angles > 0) {
      tri.forEach((p, k) => sector('angles', `wedge ${c}`, p, tri[(k + 1) % 3], tri[(k + 2) % 3], r, shown.angles));
    }
  }

  // Diagonals from A, then the sides on top.
  for (let i = 0; i < diagonals(); i++) {
    const t = diagonalShown(i);
    if (t <= 0) continue;
    const to = pts[i + 2];
    el('lines', 'line', { class: 'diagonal', x1: A.x, y1: A.y, x2: A.x + (to.x - A.x) * t, y2: A.y + (to.y - A.y) * t });
  }
  el('lines', 'polygon', { class: 'edge', points: poly(pts) });

  // A, pushed out from the middle.
  const out = sub(A, { x: CX, y: CY });
  if (state.time > 0) el('labels', 'text', { class: 'vertex', x: A.x + (out.x / len(out)) * 22, y: A.y + (out.y / len(out)) * 22 }, 'A');

  $('caption').innerHTML = caption();
  $('sums').innerHTML = sums();
  $('play').textContent = state.playing ? 'Pause' : state.time >= endTime() ? 'Replay' : state.time > 0 ? 'Play on' : 'Play';
}

// ---------- Text ----------

const nVar = '<i class="var">n</i>';

function caption() {
  const { n, time } = state;
  const s = 180 * (n - 2);
  if (time <= 0) return `A polygon with ${n} sides has ${n} interior angles, shaded grey. Press Play to find what they add up to.`;
  if (time >= endTime()) {
    return `The triangles' angles fit together to make exactly the polygon's interior angles, so the interior angles add up to <b>180° × (${nVar} − 2) = ${s}°</b>.`;
  }
  if (n === 3) return 'A triangle is already one triangle: its angles add up to 180°.';
  if (time < triStart()) {
    return `Pick one corner, A. Draw a diagonal from A to every corner that isn't next to it: ${n} − 3 = ${n - 3} diagonal${n === 4 ? '' : 's'}.`;
  }
  return `The diagonals cut the polygon into ${n} − 2 = ${n - 2} triangles: each side that doesn't touch A makes one triangle with A. ` +
    'The angles in each triangle add up to 180°.';
}

function sums() {
  const { n, time } = state;
  if (time <= 0 || time < triStart()) return '';
  const k = counted();
  const lines = [`<p>${n} sides → ${n} − 2 = ${n - 2} triangle${n === 3 ? '' : 's'}</p>`];
  if (k > 0 && n > 3) {
    const terms = Array.from({ length: k }, (_, j) => `<span class="c${j % COLOURS}">180°</span>`).join(' + ');
    lines.push(`<p>${terms} = ${180 * k}°</p>`);
  }
  if (time >= endTime()) {
    const s = 180 * (n - 2);
    lines.push(`<p class="total">180° × (${nVar} − 2) = 180° × ${n - 2} = ${s}°</p>`);
    if (state.shape === 'regular') {
      const each = s / n;
      const exact = Number.isInteger(each * 100);
      lines.push(`<p>Regular, so each angle is ${s}° ÷ ${n} ${exact ? '=' : '≈'} ${Math.round(each * 100) / 100}°</p>`);
    }
  }
  return lines.join('');
}

// ---------- Animation ----------

function stop() {
  cancelAnimationFrame(state.raf);
  state.playing = false;
}

function reset() {
  stop();
  state.time = 0;
  draw();
}

function play() {
  if (state.playing) {
    stop();
    draw();
    return;
  }
  if (state.time >= endTime()) state.time = 0;
  state.playing = true;
  let last = performance.now();
  const frame = (now) => {
    state.time = Math.min(endTime(), state.time + Math.max(0, now - last));
    last = now;
    if (state.time >= endTime()) state.playing = false;
    else state.raf = requestAnimationFrame(frame);
    draw();
  };
  state.raf = requestAnimationFrame(frame);
  draw();
}

// ---------- Inputs ----------

// Reads n from its box; empty means 5. Returns { n } or { error }.
function readN(raw) {
  const s = raw.trim() || '5';
  if (!/^\d+$/.test(s)) return { error: `The number of sides must be a whole number from ${N_MIN} to ${N_MAX}.` };
  const n = Number(s);
  if (n < N_MIN) return { error: `A polygon needs at least ${N_MIN} sides.` };
  if (n > N_MAX) return { error: `This tool goes up to ${N_MAX} sides, so the angles stay big enough to see.` };
  return { n };
}

function setN(n) {
  $('n').value = String(n);
  readInput();
}

function readInput() {
  const r = readN($('n').value);
  $('n').setAttribute('aria-invalid', String(Boolean(r.error)));
  $('error').hidden = !r.error;
  $('error').textContent = r.error || '';
  $('play').disabled = Boolean(r.error);
  $('down').disabled = !r.error && r.n <= N_MIN;
  $('up').disabled = !r.error && r.n >= N_MAX;
  if (r.error) return;
  state.n = r.n;
  makeShape();
  reset();
}

function syncShapes() {
  document.querySelectorAll('#shapes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.shape === state.shape)));
  $('hint').textContent = state.shape === 'irregular' ? 'Press Irregular again for a new shape.' : '';
}

// ---------- Events ----------

$('n').addEventListener('input', readInput);
$('n').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('play').disabled) play(); });
$('down').addEventListener('click', () => setN(Math.max(N_MIN, (readN($('n').value).n || state.n) - 1)));
$('up').addEventListener('click', () => setN(Math.min(N_MAX, (readN($('n').value).n || state.n) + 1)));
$('shapes').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.shape = btn.dataset.shape;
  syncShapes();
  makeShape();
  reset();
});
$('play').addEventListener('click', play);
$('reset').addEventListener('click', reset);

syncShapes();
readInput();
