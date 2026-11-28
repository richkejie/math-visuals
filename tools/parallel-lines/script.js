// Equal angles made by two parallel lines and a transversal.
// Vertex 0 is on the top line and vertex 1 on the bottom one. Going anticlockwise from the
// right, the four angles at each vertex are 0: right-up, 1: left-up, 2: left-down, 3: right-down.
//   opposite:      turn half a circle about the vertex          (same vertex, quadrant + 2)
//   corresponding: slide along the transversal                  (other vertex, same quadrant)
//   alternate:     slide, then turn                             (other vertex, quadrant + 2)
// Everything is drawn from the state, so the transversal can be tilted at any moment.

const CX = 320;
const CY = 210;
const GAP = 80;          // from the middle to each line
const R = 46;            // radius of an angle's wedge
const ARM = 120;         // how far the highlighted X, F or Z reaches past the vertices
const MIN = 35;
const MAX = 145;
const SLIDE_MS = 2200;
const TURN_MS = 1800;
const PAUSE_MS = 1300;

const $ = (id) => document.getElementById(id);
const rules = {
  opposite: ['turn'],
  corresponding: ['slide'],
  alternate: ['slide', 'turn'],
};

const state = {
  theta: 60,             // degrees from the right arm of a line up to the transversal
  rule: 'opposite',
  vertex: 0,             // the chosen angle
  quad: 0,
  step: 0,               // moves finished
  t: 0,                  // progress of the move under way, 0 to 1
  moving: false,
  playing: false,
  raf: 0,
  timer: 0,
};

// ---------- Geometry ----------

const rad = (deg) => (deg * Math.PI) / 180;
const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const along = (p, deg, d) => ({ x: p.x + d * Math.cos(rad(deg)), y: p.y - d * Math.sin(rad(deg)) });
const vertexAt = (v) => {
  const up = v === 0 ? 1 : -1;
  return { x: CX + (up * GAP) / Math.tan(rad(state.theta)), y: CY - up * GAP };
};
const isInterior = (v, q) => (v === 0 ? q >= 2 : q < 2);
const kind = () => (isInterior(state.vertex, state.quad) ? 'interior' : 'exterior');
const startOf = (q) => [0, state.theta, 180, 180 + state.theta][q];
const sizeOf = (q) => (q % 2 ? 180 - state.theta : state.theta);
// Directions of the two arms of an angle: along the line, and along the transversal.
const lineArm = (q) => (q === 0 || q === 3 ? 0 : 180);
const crossArm = (q) => (q < 2 ? state.theta : state.theta + 180);
const halfLength = () => Math.min(185 / Math.sin(rad(state.theta)), 270);

function wedgePath(p, from, size) {
  const a = along(p, from, R);
  const b = along(p, from + size, R);
  return `M ${p.x} ${p.y} L ${a.x} ${a.y} A ${R} ${R} 0 0 0 ${b.x} ${b.y} Z`;
}

// ---------- Drawing ----------

function add(layer, tag, attrs, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  if (text !== undefined) el.textContent = text;
  $(layer).append(el);
  return el;
}

function wedge(cls, p, quad, turn = 0) {
  const size = sizeOf(quad);
  const from = startOf(quad) + turn;
  add('wedges', 'path', { class: `wedge ${cls}`, d: wedgePath(p, from, size) });
  // Narrow angles need their label further out to clear the arms.
  const at = along(p, from + size / 2, Math.max(R + 25, 26 / Math.sin(rad(size / 2))));
  add('labels', 'text', { class: `label ${cls}`, x: at.x, y: at.y }, `${size}°`);
}

// The X, F or Z that the angles sit in.
function shapePath(rule) {
  const { vertex, quad } = state;
  const a = vertexAt(vertex);
  const b = vertexAt(1 - vertex);
  const to = (p, q) => `M ${p.x} ${p.y} L ${q.x} ${q.y}`;
  const h = lineArm(quad);
  const c = crossArm(quad);
  if (rule === 'opposite') {
    const arm = 75;
    return `${to(along(a, h, arm), along(a, h + 180, arm))} ${to(along(a, c, arm), along(a, c + 180, arm))}`;
  }
  if (rule === 'corresponding') {
    // The stem runs through both vertices and on past the further one.
    const inward = isInterior(vertex, quad);
    const [first, far] = inward ? [a, b] : [b, a];
    return `${to(a, along(a, h, ARM))} ${to(b, along(b, h, ARM))} ${to(first, along(far, c, 75))}`;
  }
  const arms = `${to(a, along(a, h, ARM))} ${to(b, along(b, h + 180, ARM))}`;
  return kind() === 'interior' ? `${arms} ${to(a, b)}` : `${arms} ${to(along(a, c, 75), along(b, c + 180, 75))}`;
}

function drawLines() {
  $('lines').replaceChildren();
  [-1, 1].forEach((s) => {
    const y = CY + s * GAP;
    add('lines', 'line', { class: 'line', x1: 24, x2: 616, y1: y, y2: y });
    add('lines', 'path', { class: 'mark', d: `M 582 ${y - 8} l 10 8 l -10 8` });
  });
  const mid = { x: CX, y: CY };
  const top = along(mid, state.theta, halfLength());
  const bottom = along(mid, state.theta + 180, halfLength());
  add('lines', 'line', { class: 'line', x1: top.x, y1: top.y, x2: bottom.x, y2: bottom.y });
  const handle = $('handle');
  handle.setAttribute('cx', top.x);
  handle.setAttribute('cy', top.y);
  handle.setAttribute('aria-valuenow', state.theta);
  handle.setAttribute('aria-valuetext', `${state.theta} degrees`);
}

function drawAngles() {
  const { vertex, quad, step, t, moving } = state;
  const moves = rules[state.rule];
  const a = vertexAt(vertex);
  const b = vertexAt(1 - vertex);
  $('wedges').replaceChildren();
  $('labels').replaceChildren();
  wedge('start', a, quad);

  // Where the moving copy has got to.
  const progress = moves.map((_, i) => (i < step ? 1 : i === step && moving ? ease(t) : 0));
  const slid = moves.includes('slide') ? progress[0] : 0;
  const turned = moves.includes('turn') ? progress[moves.indexOf('turn')] : 0;
  const p = { x: a.x + (b.x - a.x) * slid, y: a.y + (b.y - a.y) * slid };
  if (moves.length === 2 && turned > 0) wedge('ghost', b, quad); // the corresponding angle
  if (step > 0 || moving) wedge('moved', p, quad, 180 * turned);

  // An alternate angle shows the F after its slide, then the Z once it has turned.
  const halfway = state.rule === 'alternate' && step === 1;
  $('shape').setAttribute('d', shapePath(halfway ? 'corresponding' : state.rule));
  $('shape').classList.toggle('show', step === moves.length || (halfway && !moving));
}

function drawSpots() {
  document.querySelectorAll('.spot').forEach((el) => {
    const v = Number(el.dataset.vertex);
    const q = Number(el.dataset.quad);
    el.setAttribute('d', wedgePath(vertexAt(v), startOf(q), sizeOf(q)));
    const chosen = v === state.vertex && q === state.quad;
    el.setAttribute('aria-pressed', String(chosen));
    const side = isInterior(v, q) ? 'between the lines' : 'outside the lines';
    const place = `${v ? 'bottom' : 'top'} line, ${q === 0 || q === 3 ? 'right' : 'left'}, ${side}`;
    el.setAttribute('aria-label', `${sizeOf(q)} degree angle, ${place}`);
  });
}

function caption() {
  const { rule, quad, step, moving } = state;
  const moves = rules[rule];
  const size = `${sizeOf(quad)}°`;
  const start = `<b class="start">${size}</b>`;
  const moved = `<b class="moved">${size}</b>`;
  const done = step === moves.length;
  const k = kind();

  if (done) {
    if (rule === 'opposite') return `<b>Opposite angles are equal:</b> ${start} = ${moved}. They face each other across an X.`;
    if (rule === 'corresponding') return `<b>Corresponding angles are equal:</b> ${start} = ${moved}. They sit in the same position at each line, in an F shape.`;
    return `<b>Alternate ${k} angles are equal:</b> ${start} = ${moved}. Both are ${k === 'interior' ? 'between' : 'outside'} the parallel lines, on opposite sides of the transversal, in a Z shape${k === 'interior' ? '' : ' that opens outward'}.`;
  }
  if (!moving && step === 0) {
    if (rule === 'opposite') return `Press Play to find the angle opposite ${start}.`;
    if (rule === 'corresponding') return `Press Play to find the angle that corresponds to ${start}.`;
    return `This angle is ${k === 'interior' ? 'between the parallel lines (interior)' : 'outside the parallel lines (exterior)'}. Press Play to find the alternate ${k} angle equal to ${start}.`;
  }
  if (rule === 'opposite') return 'Turn the angle halfway around the point where the lines cross. Each arm lands on the other half of the same line.';
  if (rule === 'corresponding') return 'Slide the angle along the transversal. The lines are parallel, so it fits exactly at the other line.';
  if (step === 0) return '<b>Step 1: the F rule.</b> Slide the angle along the transversal. It fits exactly at the other line.';
  if (!moving) return `<b>Step 1: the F rule.</b> These corresponding angles are equal: ${start} = ${moved}.`;
  return `<b>Step 2: opposite angles.</b> Turn it halfway around the point. Opposite angles are equal, so it is still ${moved}.`;
}

let shown = '';
function draw() {
  drawLines();
  drawSpots();
  drawAngles();
  const text = caption();
  if (text !== shown) $('caption').innerHTML = text;
  shown = text;
  document.querySelectorAll('#rules button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rule === state.rule)));
  document.querySelectorAll('#kinds button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind())));
  $('kinds').hidden = state.rule !== 'alternate';
  $('play').textContent = state.playing ? 'Pause' : state.step === rules[state.rule].length ? 'Replay' : 'Play';
}

// ---------- Animation ----------

function stop() {
  cancelAnimationFrame(state.raf);
  clearTimeout(state.timer);
  state.playing = false;
}

function reset() {
  stop();
  Object.assign(state, { step: 0, t: 0, moving: false });
  draw();
}

function runMove() {
  const moves = rules[state.rule];
  const ms = moves[state.step] === 'slide' ? SLIDE_MS : TURN_MS;
  let last = performance.now();
  state.moving = true;
  const frame = (now) => {
    state.t = clamp(state.t + Math.max(0, now - last) / ms, 0, 1);
    last = now;
    if (state.t < 1) {
      state.raf = requestAnimationFrame(frame);
    } else {
      Object.assign(state, { step: state.step + 1, t: 0, moving: false });
      if (state.step < moves.length) state.timer = setTimeout(runMove, PAUSE_MS);
      else state.playing = false;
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
  if (state.step === rules[state.rule].length) reset();
  state.playing = true;
  runMove();
  draw();
}

// ---------- Events ----------

for (let v = 0; v < 2; v++) {
  for (let q = 0; q < 4; q++) {
    const el = add('spots', 'path', { class: 'spot', tabindex: 0, role: 'button', 'data-vertex': v, 'data-quad': q });
    const choose = () => {
      state.vertex = v;
      state.quad = q;
      reset();
    };
    el.addEventListener('click', choose);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      choose();
    });
  }
}

$('rules').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.rule = btn.dataset.rule;
  reset();
});

// Interior and exterior swap the chosen angle for the one next to it on the transversal's
// same side, at the same vertex.
$('kinds').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn || btn.dataset.kind === kind()) return;
  state.quad = 3 - state.quad;
  reset();
});

$('play').addEventListener('click', play);
$('reset').addEventListener('click', reset);

function tilt(deg) {
  state.theta = clamp(Math.round(deg), MIN, MAX);
  draw();
}

const handle = $('handle');
handle.addEventListener('pointerdown', (e) => {
  handle.setPointerCapture(e.pointerId);
  e.preventDefault();
});
handle.addEventListener('pointermove', (e) => {
  if (!handle.hasPointerCapture(e.pointerId)) return;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform($('svg').getScreenCTM().inverse());
  tilt((Math.atan2(Math.max(1, CY - p.y), p.x - CX) * 180) / Math.PI);
});
handle.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 }[e.key];
  if (!by) return;
  e.preventDefault();
  tilt(state.theta + by);
});

draw();
