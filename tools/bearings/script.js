// Bearings. A true bearing is the angle clockwise from north, written with three digits (060°).
// A compass bearing starts facing north or south and turns toward east or west (N30°E, S45°W).
// It can also start from east or west and turn toward north or south (E30°N), though that's less usual.
// Directions are kept as true bearings: degrees clockwise from north, 0 up to 360.

const CX = 250;
const CY = 250;
const R = 185;           // radius of the compass ring
const ARC_R = 70;        // the bearing's own arc
const OTHER_R = 112;     // the arc for the other way of writing it
const PAUSE_MS = 700;

const $ = (id) => document.getElementById(id);
const state = {
  mode: 'true',
  from: 'N',             // compass bearing: start facing N, S, E or W ...
  toward: 'E',           // ... and turn toward one of the two directions beside it
  dir: null,             // the direction entered, or null if the input is invalid
  compass: null,         // the compass bearing as typed, which may go past 90° (N120°E)
  shown: 0,              // how far the pointer has turned, 0 to 1
  other: false,          // whether the other form is showing
  raf: 0,
  timer: 0,
};

// ---------- Numbers ----------

const rad = (deg) => (deg * Math.PI) / 180;
const ease = (t) => t * t * (3 - 2 * t);
const round1 = (n) => Math.round(n * 10) / 10;
const at = (deg, r) => ({ x: CX + r * Math.sin(rad(deg)), y: CY - r * Math.cos(rad(deg)) });

// 60 → "060°", 7.5 → "007.5°".
function trueText(deg) {
  const n = round1(deg) % 360;
  const [whole, part] = String(n).split('.');
  return `${whole.padStart(3, '0')}${part ? `.${part}` : ''}°`;
}

// The compass form of a direction: start at N or S, turn toward E or W.
function compassOf(deg) {
  const d = round1(deg) % 360;
  if (d <= 90) return { from: 'N', angle: d, toward: 'E' };
  if (d <= 180) return { from: 'S', angle: round1(180 - d), toward: 'E' };
  if (d < 270) return { from: 'S', angle: round1(d - 180), toward: 'W' };
  return { from: 'N', angle: round1(360 - d), toward: 'W' };
}
const compassText = ({ from, angle, toward }) => `${from}${angle}°${toward}`;

const BASE = { N: 0, E: 90, S: 180, W: 270 };
const SIDES = { N: ['E', 'W'], S: ['E', 'W'], E: ['N', 'S'], W: ['N', 'S'] };
// Turning from `from` toward `toward` is clockwise when `toward` is 90° clockwise of it.
const clockwise = (from, toward) => (BASE[from] + 90) % 360 === BASE[toward];

// Where a compass bearing points, as a true bearing.
function trueOf({ from, angle, toward }) {
  const turn = clockwise(from, toward) ? angle : -angle;
  return ((BASE[from] + turn) % 360 + 360) % 360;
}

// Reads 60, 060, 7.5 (one decimal place at most). Returns { value } or { error }.
function readNumber(raw, max, name) {
  const s = raw.trim().replace(/°$/, '');
  if (!/^\d{1,3}(\.\d)?$/.test(s)) return { error: `${name} must be a number like ${max === 360 ? '60 or 245.5' : '30 or 120'}.` };
  const v = Number(s);
  if (v > max || (max === 360 && v === 360)) return { error: max === 360 ? 'A bearing must be from 000° up to (not including) 360°.' : `The angle must be from 0° to ${max}°.` };
  return { value: v };
}

// ---------- Drawing ----------

function el(parent, tag, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (text !== undefined) node.textContent = text;
  $(parent).append(node);
  return node;
}

function drawRose() {
  el('rose', 'circle', { class: 'ring', cx: CX, cy: CY, r: R });
  for (let d = 0; d < 360; d += 10) {
    const big = d % 90 === 0;
    const a = at(d, R);
    const b = at(d, R - (big ? 16 : d % 30 === 0 ? 11 : 6));
    el('rose', 'line', { class: `tick${big ? ' big' : ''}`, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    if (d % 30 === 0 && !big) {
      const t = at(d, R - 26);
      el('rose', 'text', { class: 'deg-label', x: t.x, y: t.y }, String(d).padStart(3, '0'));
    }
  }
  [0, 90].forEach((d) => {
    const a = at(d, R);
    const b = at(d + 180, R);
    el('rose', 'line', { class: 'axis', x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  });
  ['N', 'E', 'S', 'W'].forEach((name, i) => {
    const t = at(i * 90, R + 26);
    el('rose', 'text', { class: `point-label${name === 'N' ? ' north' : ''}`, x: t.x, y: t.y }, name);
  });
}

// An arc from direction `from` turning by `turn` degrees (clockwise if positive), with its size.
function arc(group, from, turn, r, label, sector) {
  if (Math.abs(turn) < 0.05) return;
  const a = at(from, r);
  const b = at(from + turn, r);
  const flags = `${Math.abs(turn) > 180 ? 1 : 0} ${turn > 0 ? 1 : 0}`;
  if (sector) el(group, 'path', { class: 'sector', d: `M ${CX} ${CY} L ${a.x} ${a.y} A ${r} ${r} 0 ${flags} ${b.x} ${b.y} Z` });
  el(group, 'path', { class: 'arc', d: `M ${a.x} ${a.y} A ${r} ${r} 0 ${flags} ${b.x} ${b.y}` });
  if (label) {
    const t = at(from + turn / 2, r + 24);
    el(group, 'text', { class: 'arc-text', x: t.x, y: t.y }, label);
  }
}

// The compass bearing being shown: as typed in compass mode, otherwise the usual form (0° to 90°).
const compassNow = () => (state.mode === 'compass' && state.compass) || compassOf(state.dir);

// The way the direction is being shown: where the turn starts and how far it goes.
function turnFor(mode, dir) {
  if (mode === 'true') return { from: 0, turn: dir };
  const c = compassNow();
  return { from: BASE[c.from], turn: clockwise(c.from, c.toward) ? c.angle : -c.angle };
}

function draw() {
  $('arcs').replaceChildren();
  $('pointer').replaceChildren();
  const handle = $('handle');
  if (state.dir === null) {
    handle.style.display = 'none';
    return;
  }
  const main = turnFor(state.mode, state.dir);
  const now = main.from + main.turn * state.shown;

  // The other way of writing it, dashed, once the turn is done.
  const otherMode = state.mode === 'true' ? 'compass' : 'true';
  const other = turnFor(otherMode, state.dir);
  const g = el('arcs', 'g', { class: `other${state.other ? ' show' : ''}` });
  g.id = 'other';
  arc('other', other.from, other.turn, OTHER_R, otherMode === 'true' ? trueText(state.dir) : `${Math.abs(other.turn)}°`, false);

  // Where the turn starts, then the turn so far.
  const start = at(main.from, R - 22);
  el('pointer', 'line', { class: 'start-ray', x1: CX, y1: CY, x2: start.x, y2: start.y });
  const size = Math.abs(main.turn * state.shown);
  arc('arcs', main.from, main.turn * state.shown, ARC_R, state.shown === 1 || size > 12 ? `${round1(size)}°` : '', true);
  const tip = at(now, R - 6);
  const base = at(now, R - 26);
  const side = (d) => at(now + d, R - 30);
  el('pointer', 'line', { class: 'ray', x1: CX, y1: CY, x2: base.x, y2: base.y });
  el('pointer', 'path', { class: 'ray-head', d: `M ${tip.x} ${tip.y} L ${side(4.5).x} ${side(4.5).y} L ${side(-4.5).x} ${side(-4.5).y} Z` });
  el('pointer', 'circle', { class: 'centre', cx: CX, cy: CY, r: 5 });

  handle.style.display = '';
  handle.setAttribute('cx', tip.x);
  handle.setAttribute('cy', tip.y);
  handle.setAttribute('aria-valuenow', round1(state.dir));
  handle.setAttribute('aria-valuetext', `${trueText(state.dir)}, ${compassText(compassOf(state.dir))}`);
}

// ---------- Text ----------

function caption() {
  if (state.dir === null) return '';
  const c = compassNow();
  const turning = state.shown < 1;
  if (state.mode === 'true') {
    if (turning) return `Start facing <b>north</b>, then turn <b>clockwise</b> by ${round1(state.dir)}°.`;
    return `A true bearing is the angle turned <b>clockwise from north</b>, written with three digits: ${trueText(state.dir)}.`;
  }
  const way = clockwise(c.from, c.toward) ? 'clockwise' : 'anticlockwise';
  const name = { N: 'north', S: 'south', E: 'east', W: 'west' };
  if (turning) return `Start facing <b>${name[c.from]}</b>, then turn ${c.angle}° toward <b>${name[c.toward]}</b>.`;
  const text = `${compassText(c)} means: start facing ${name[c.from]} and turn ${c.angle}° toward ${name[c.toward]} (${way}). `;
  const short = compassText(compassOf(state.dir));
  if (c.angle > 90) return text + `That goes past ${name[c.toward]}, so it's usually written the short way, from the nearer of north and south: <b>${short}</b>.`;
  if (c.from === 'E' || c.from === 'W') return text + `Compass bearings are usually written from north or south instead: <b>${short}</b>.`;
  return text + 'A compass bearing usually starts from north or south.';
}

function show() {
  $('caption').innerHTML = caption();
  if (state.dir === null || !state.other) {
    $('result').innerHTML = '';
    return;
  }
  const t = `<span class="${state.mode === 'true' ? 'main' : 'other-form'}">${trueText(state.dir)}</span>`;
  const c = `<span class="${state.mode === 'compass' ? 'main' : 'other-form'}">${compassText(compassNow())}</span>`;
  const short = compassText(compassOf(state.dir));
  const also = compassText(compassNow()) !== short ? ` = <span class="other-form">${short}</span>` : '';
  $('result').innerHTML = state.mode === 'true' ? `${t} = ${c}` : `${c} = ${t}${also}`;
}

// ---------- Inputs ----------

function readInputs() {
  let result;
  if (state.mode === 'true') {
    result = readNumber($('deg').value, 360, 'The bearing');
    $('deg').setAttribute('aria-invalid', String(Boolean(result.error)));
  } else {
    result = readNumber($('cdeg').value, 180, 'The angle');
    $('cdeg').setAttribute('aria-invalid', String(Boolean(result.error)));
    state.compass = result.error ? null : { from: state.from, angle: result.value, toward: state.toward };
    if (!result.error) result.value = trueOf(state.compass);
  }
  $('error').hidden = !result.error;
  $('error').textContent = result.error || '';
  $('go').disabled = Boolean(result.error);
  state.dir = result.error ? null : result.value;
}

// Write a direction into both sets of inputs.
function fillInputs(dir) {
  $('deg').value = trueText(dir).replace('°', '');
  const c = compassOf(dir);
  $('cdeg').value = String(c.angle);
  state.from = c.from;
  state.toward = c.toward;
  state.compass = c;
  ['deg', 'cdeg'].forEach((id) => $(id).setAttribute('aria-invalid', 'false'));
  $('error').hidden = true;
  $('go').disabled = false;
}

function syncButtons() {
  document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
  document.querySelectorAll('#from button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === state.from)));
  document.querySelectorAll('#toward button').forEach((b, i) => {
    b.dataset.v = b.textContent = SIDES[state.from][i];
    b.setAttribute('aria-pressed', String(b.dataset.v === state.toward));
  });
  $('true-entry').hidden = state.mode !== 'true';
  $('compass-entry').hidden = state.mode !== 'compass';
}

// ---------- Animation ----------

function stop() {
  cancelAnimationFrame(state.raf);
  clearTimeout(state.timer);
}

// Back to facing the start direction, with nothing turned.
function reset() {
  stop();
  readInputs();
  syncButtons();
  state.shown = 0;
  state.other = false;
  draw();
  show();
  if (state.dir !== null) $('caption').innerHTML = 'Press → to turn to this bearing.';
}

function play() {
  reset();
  if (state.dir === null) return;
  const { turn } = turnFor(state.mode, state.dir);
  const ms = 700 + Math.abs(turn) * 10;
  const t0 = performance.now();
  const frame = (now) => {
    state.shown = ease(Math.min(1, (now - t0) / ms));
    draw();
    show();
    if (state.shown < 1) {
      state.raf = requestAnimationFrame(frame);
    } else {
      state.timer = setTimeout(() => {
        state.other = true;
        draw();
        show();
      }, PAUSE_MS);
    }
  };
  state.raf = requestAnimationFrame(frame);
}

// Point straight at a direction, with both forms showing.
function pointAt(dir) {
  stop();
  state.dir = dir;
  fillInputs(dir);
  syncButtons();
  state.shown = 1;
  state.other = true;
  draw();
  show();
}

// ---------- Events ----------

$('modes').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (state.dir !== null) fillInputs(state.dir); // keep the same direction in the new form
  state.mode = btn.dataset.mode;
  reset();
});
['from', 'toward'].forEach((id) => $(id).addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state[id] = btn.dataset.v;
  // Starting from E or W, the turn is toward N or S (and the other way round): keep the same button.
  if (id === 'from' && !SIDES[state.from].includes(state.toward)) state.toward = SIDES[state.from][state.toward === 'E' || state.toward === 'N' ? 0 : 1];
  reset();
}));
['deg', 'cdeg'].forEach((id) => $(id).addEventListener('input', reset));
['deg', 'cdeg'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('go').disabled) play(); }));
$('go').addEventListener('click', play);
$('reset').addEventListener('click', reset);

const handle = $('handle');
handle.addEventListener('pointerdown', (e) => {
  handle.setPointerCapture(e.pointerId);
  e.preventDefault();
});
handle.addEventListener('pointermove', (e) => {
  if (!handle.hasPointerCapture(e.pointerId)) return;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform($('svg').getScreenCTM().inverse());
  const deg = (Math.round((Math.atan2(p.x - CX, CY - p.y) * 180) / Math.PI) + 360) % 360;
  if (deg !== state.dir) pointAt(deg);
});
handle.addEventListener('keydown', (e) => {
  const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (!by || state.dir === null) return;
  e.preventDefault();
  pointAt((Math.round(state.dir) + by + 360) % 360);
});

drawRose();
reset();
