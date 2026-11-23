// Formula for the area of a circle.
// A circle of radius R is cut into an upper and a lower half, each half into N equal slices
// (sectors of angle θ = π/N). Each half fans its slices out into a row, and the two rows
// interlock into a shape that gets closer to a rectangle, πr long and r tall, as N grows.
//
// Every slice is drawn from one path: apex at the origin, arc of radius R centred on the +x
// axis. A pose { x, y, a } places the apex at (x, y) and turns the slice so it points at
// angle a (degrees, SVG y-down: -90 is up, 90 is down).

const R = 110;          // radius in SVG units
const CX = 320;         // centre of the 640 × 400 drawing
const CY = 200;
const HALF_GAP = 16;    // step 2: how far each half moves away from the cut
const EXPLODE = 5;      // step 3: how far each slice pulls away from the centre
const FAN_GAP = 45;     // step 4: how far apart the two fanned rows sit before they merge
const MOVE_MS = 900;    // one step's animation
const PAUSE_MS = 500;   // pause between steps when playing

const STAGES = 5;       // circle, halves, slices, fan out, rectangle
const CAPTIONS = [
  'A circle with radius <i>r</i>. Its circumference is 2π<i>r</i>.',
  'Cut it into two halves. The curved edge of each half is half the circumference: π<i>r</i>.',
  'Cut each half into {n} equal slices.',
  'Fan each half out so its slices sit side by side. Each row’s curved edge is still π<i>r</i> long.',
  'Slot the two halves together. The shape is close to a rectangle π<i>r</i> long and <i>r</i> tall. ' +
    'More slices make it even closer.',
];

const $ = (id) => document.getElementById(id);
const svg = $('svg');
const sectorsLayer = $('sectors');
const slicesInput = $('slices');
const slicesValue = $('slices-value');
const playBtn = $('play');
const resetBtn = $('reset');
const stageButtons = [...document.querySelectorAll('#stages button')];
const radiusLabel = $('radius-label');
const rectLabels = $('rect-labels');
const captionText = $('caption-text');
const formula = $('formula');

const state = {
  n: Number(slicesInput.value), // slices per half
  stage: 0,                     // step shown (or being animated to)
  poses: [],                    // current pose of every slice
  els: [],                      // slice <path> elements, same order as poses
  raf: 0,
  timers: [],
  playing: false,
};

const rad = (deg) => (deg * Math.PI) / 180;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function later(ms, fn) {
  state.timers.push(setTimeout(fn, ms));
}

function stopAll() {
  state.timers.forEach(clearTimeout);
  state.timers = [];
  cancelAnimationFrame(state.raf);
  state.playing = false;
  playBtn.textContent = 'Play';
}

// ---------- Geometry ----------

// Shape measurements for N slices per half.
function dims(n) {
  const theta = Math.PI / n;              // angle of one slice
  const h = R * Math.sin(theta / 2);      // half the straight distance across a slice's arc
  const d = R * Math.cos(theta / 2);      // apex to the middle of that straight line
  const width = 2 * h * n + h;            // the rows overlap, offset by half a slice
  const x0 = CX - width / 2;              // left edge of the merged shape
  const y0 = CY - d / 2;                  // row of the lower half's apexes (top of the shape)
  return { theta, h, d, x0, y0 };
}

// Pose of every slice at a given step. Slices 0…n-1 are the upper half (left to right),
// n…2n-1 the lower half (right to left round the circle, so none cross over when fanning).
function posesFor(stage, n) {
  const { theta, h, d, x0, y0 } = dims(n);
  const step = (theta * 180) / Math.PI;
  const poses = [];

  for (let half = 0; half < 2; half++) {
    const upper = half === 0;
    for (let k = 0; k < n; k++) {
      // Where the slice points while it is still part of the circle.
      const circleA = upper ? -180 + (k + 0.5) * step : (k + 0.5) * step;

      if (stage === 0) {
        poses.push({ x: CX, y: CY, a: circleA });
      } else if (stage === 1 || stage === 2) {
        const pull = stage === 2 ? EXPLODE : 0;
        poses.push({
          x: CX + pull * Math.cos(rad(circleA)),
          y: CY + (upper ? -HALF_GAP : HALF_GAP) + pull * Math.sin(rad(circleA)),
          a: circleA,
        });
      } else {
        // Rows: upper slices point up with apexes along the bottom; lower slices point down
        // with apexes along the top, each sitting in the gap between two upper slices.
        const lift = stage === 3 ? FAN_GAP : 0;
        if (upper) {
          poses.push({ x: x0 + h + 2 * h * k, y: y0 + d - lift, a: -90 });
        } else {
          const j = n - 1 - k; // rightmost slice of the circle goes to the right of the row
          poses.push({ x: x0 + 2 * h + 2 * h * j, y: y0 + lift, a: 90 });
        }
      }
    }
  }
  return poses;
}

function slicePath(n) {
  const half = Math.PI / n / 2;
  const x = R * Math.cos(half);
  const y = R * Math.sin(half);
  return `M 0 0 L ${x} ${-y} A ${R} ${R} 0 0 1 ${x} ${y} Z`;
}

// ---------- Drawing ----------

function buildSlices() {
  const d = slicePath(state.n);
  // Keep the edge between slices a small share of a slice's width, so lots of thin slices
  // still read as solid blue and orange rather than pale stripes.
  const sliceWidth = (Math.PI * R) / state.n;
  svg.style.setProperty('--edge', Math.min(1.5, sliceWidth * 0.08).toFixed(2));
  sectorsLayer.replaceChildren();
  state.els = [];
  for (let i = 0; i < 2 * state.n; i++) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    el.setAttribute('class', `sector ${i < state.n ? 'upper' : 'lower'}`);
    el.setAttribute('d', d);
    sectorsLayer.append(el);
    state.els.push(el);
  }
}

function applyPoses(poses) {
  poses.forEach(({ x, y, a }, i) => {
    state.els[i].setAttribute('transform', `translate(${x} ${y}) rotate(${a})`);
  });
}

function setLine(id, x1, y1, x2, y2) {
  const el = $(id);
  el.setAttribute('x1', x1);
  el.setAttribute('y1', y1);
  el.setAttribute('x2', x2);
  el.setAttribute('y2', y2);
}

// Dimension lines for the merged shape: πr along the top (the upper half's curved edge),
// r down the left (the length of one slice).
function placeRectLabels() {
  const { h, d, x0, y0 } = dims(state.n);
  const T = 6; // tick half-length

  const lenY = y0 + d - R - 18;           // just above the top of the bulges
  const lenX1 = x0;
  const lenX2 = x0 + 2 * h * state.n;
  setLine('len-line', lenX1, lenY, lenX2, lenY);
  setLine('len-tick-a', lenX1, lenY - T, lenX1, lenY + T);
  setLine('len-tick-b', lenX2, lenY - T, lenX2, lenY + T);
  const lenText = $('len-text');
  lenText.setAttribute('x', (lenX1 + lenX2) / 2);
  lenText.setAttribute('y', lenY - 10);

  const widX = x0 - 18;                   // left of the shape
  setLine('wid-line', widX, y0, widX, y0 + R);
  setLine('wid-tick-a', widX - T, y0, widX + T, y0);
  setLine('wid-tick-b', widX - T, y0 + R, widX + T, y0 + R);
  const widText = $('wid-text');
  widText.setAttribute('x', widX - 16);
  widText.setAttribute('y', y0 + R / 2 + 7);
}

// Colours, slice edges, labels and caption for a step.
function styleFor(stage, arrived) {
  svg.classList.toggle('split', stage >= 1);
  svg.classList.toggle('sliced', stage >= 2);
  radiusLabel.classList.toggle('show', stage === 0 && arrived);
  rectLabels.classList.toggle('show', stage === 4 && arrived);
  formula.classList.toggle('show', stage === 4 && arrived);
  captionText.innerHTML = CAPTIONS[stage].replace('{n}', state.n);
  stageButtons.forEach((b) => {
    if (Number(b.dataset.stage) === stage) b.setAttribute('aria-current', 'step');
    else b.removeAttribute('aria-current');
  });
}

// Jump straight to a step (no animation).
function showStage(stage) {
  state.stage = stage;
  state.poses = posesFor(stage, state.n);
  applyPoses(state.poses);
  placeRectLabels();
  styleFor(stage, true);
}

// Animate every slice from where it is now to its pose at `stage`.
function animateTo(stage, done) {
  cancelAnimationFrame(state.raf);
  const from = state.poses.map((p) => ({ ...p }));
  const to = posesFor(stage, state.n);
  state.stage = stage;
  styleFor(stage, false);

  const t0 = performance.now();
  const frame = (now) => {
    const t = Math.min(1, (now - t0) / MOVE_MS);
    const e = ease(t);
    state.poses = from.map((p, i) => ({
      x: p.x + (to[i].x - p.x) * e,
      y: p.y + (to[i].y - p.y) * e,
      a: p.a + (to[i].a - p.a) * e,
    }));
    applyPoses(state.poses);
    if (t < 1) {
      state.raf = requestAnimationFrame(frame);
    } else {
      styleFor(stage, true);
      if (done) done();
    }
  };
  state.raf = requestAnimationFrame(frame);
}

// Play every remaining step in order (from the start if already at the end).
function play() {
  if (state.playing) {
    stopAll();
    return;
  }
  stopAll();
  if (state.stage === STAGES - 1) showStage(0);
  state.playing = true;
  playBtn.textContent = 'Pause';

  const next = () => {
    if (state.stage >= STAGES - 1) {
      state.playing = false;
      playBtn.textContent = 'Play';
      return;
    }
    animateTo(state.stage + 1, () => later(PAUSE_MS, next));
  };
  later(state.stage === 0 ? 400 : 0, next);
}

// ---------- Events ----------

slicesInput.addEventListener('input', () => {
  stopAll();
  state.n = Number(slicesInput.value);
  slicesValue.textContent = state.n;
  buildSlices();
  showStage(state.stage);
});

playBtn.addEventListener('click', play);

resetBtn.addEventListener('click', () => {
  stopAll();
  showStage(0);
});

stageButtons.forEach((b) => b.addEventListener('click', () => {
  stopAll();
  animateTo(Number(b.dataset.stage));
}));

buildSlices();
showStage(0);
