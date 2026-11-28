// Parsing functions of x and finding their limits numerically.
// Every evaluation carries a rounding-error bound with it, as { v, e }, so the limit finder can
// tell real behaviour from floating-point noise when it gets very close to the limit point.
const LimitMath = (() => {
  const U = 2 ** -52;
  const BAD = { v: NaN, e: 0 };
  const ok = (v, e) => ({ v, e: e + U * Math.abs(v) });

  // ---------- Evaluation ----------

  function divide(a, b) {
    if (b.v === 0 && b.e === 0) return BAD;
    if (Math.abs(b.v) <= b.e) return { v: 0, e: Infinity }; // can't tell the bottom from 0
    const v = a.v / b.v;
    return ok(v, (a.e + Math.abs(v) * b.e) / Math.abs(b.v));
  }

  // The odd/even fraction p/q equal to an exponent, so that x^(1/3) works for negative x.
  function asFraction(n) {
    for (let q = 1; q <= 25; q++) {
      const p = Math.round(n * q);
      if (Math.abs(n * q - p) < 1e-12) return { p, q };
    }
    return null;
  }

  function power(a, b, constantExponent) {
    if (constantExponent && b.v === 0) return { v: 1, e: 0 };
    if (a.v === 0) return b.v > 0 ? { v: 0, e: a.e ** Math.min(1, b.v) } : (a.e ? { v: 0, e: Infinity } : BAD);
    let sign = 1;
    if (a.v < 0) {
      const f = constantExponent ? asFraction(b.v) : null;
      if (!f || f.q % 2 === 0) return Math.abs(a.v) <= a.e ? { v: 0, e: Infinity } : BAD;
      if (f.p % 2) sign = -1;
    }
    const size = Math.abs(a.v);
    const v = sign * size ** b.v;
    const exponentError = constantExponent && Number.isInteger(b.v) ? 0 : b.e;
    return ok(v, Math.abs(v) * ((Math.abs(b.v) * a.e) / size + Math.abs(Math.log(size)) * exponentError));
  }

  const step = (fn) => (a) => {
    const near = Math.round(a.v);
    return { v: fn(Math.abs(a.v - near) <= a.e ? near : a.v), e: 0 };
  };
  const inverse = (fn) => (a) =>
    (Math.abs(a.v) > 1 ? BAD : ok(fn(a.v), a.e / Math.max(Math.sqrt(1 - a.v * a.v), Math.sqrt(a.e) || U)));
  const sin = (a) => ok(Math.sin(a.v), a.e);
  const cos = (a) => ok(Math.cos(a.v), a.e);
  const one = { v: 1, e: 0 };

  const FUNCTIONS = {
    sin, cos,
    tan: (a) => divide(sin(a), cos(a)),
    sec: (a) => divide(one, cos(a)),
    csc: (a) => divide(one, sin(a)),
    cot: (a) => divide(cos(a), sin(a)),
    arcsin: inverse(Math.asin), asin: inverse(Math.asin),
    arccos: inverse(Math.acos), acos: inverse(Math.acos),
    arctan: (a) => ok(Math.atan(a.v), a.e), atan: (a) => ok(Math.atan(a.v), a.e),
    sqrt: (a) => {
      if (a.v < -a.e) return BAD;
      if (a.v <= 0) return { v: 0, e: Math.sqrt(a.e) };
      return ok(Math.sqrt(a.v), a.e / (2 * Math.sqrt(a.v)));
    },
    cbrt: (a) => (a.v === 0 ? { v: 0, e: Math.cbrt(a.e) } : ok(Math.cbrt(a.v), a.e / (3 * Math.cbrt(a.v) ** 2))),
    abs: (a) => ({ v: Math.abs(a.v), e: a.e }),
    ln: (a) => (a.v <= 0 ? (a.e && a.v >= -a.e ? { v: 0, e: Infinity } : BAD) : ok(Math.log(a.v), a.e / a.v)),
    log: (a) => (a.v <= 0 ? (a.e && a.v >= -a.e ? { v: 0, e: Infinity } : BAD) : ok(Math.log10(a.v), a.e / (a.v * Math.LN10))),
    exp: (a) => ok(Math.exp(a.v), Math.exp(a.v) * a.e),
    floor: step(Math.floor), ceil: step(Math.ceil),
    sign: (a) => ({ v: Math.abs(a.v) <= a.e ? 0 : Math.sign(a.v), e: 0 }),
  };
  // log_b(x), by change of base.
  function logBase(b) {
    const lnb = Math.log(b);
    const value = b === 2 ? Math.log2 : b === 10 ? Math.log10 : (v) => Math.log(v) / lnb;
    return (a) => {
      const r = FUNCTIONS.ln(a);
      return r.v !== r.v || r.e === Infinity ? r : ok(value(a.v), r.e / Math.abs(lnb) + U * Math.abs(r.v / lnb));
    };
  }

  const CONSTANTS = { pi: { v: Math.PI, e: U }, e: { v: Math.E, e: U } };
  const NAMES = [...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS), 'x'].sort((a, b) => b.length - a.length);

  // ---------- Parsing ----------

  function tokenize(source) {
    let s = source.toLowerCase().replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/')
      .replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/²/g, '^2').replace(/³/g, '^3')
      .replace(/\*\*/g, '^').replace(/[[{]/g, '(').replace(/[\]}]/g, ')');
    const tokens = [];
    while ((s = s.trimStart())) {
      const number = /^(\d+\.?\d*|\.\d+)/.exec(s);
      const name = NAMES.find((n) => s.startsWith(n));
      const text = number ? number[0] : name || s[0];
      if (!number && !name && !'+-*/^()|_'.includes(text)) {
        throw new Error(`I don't recognize "${/^[a-z]+/.exec(s)?.[0] || text}".`);
      }
      tokens.push({ type: number ? 'number' : name ? 'name' : text, text });
      s = s.slice(text.length);
    }
    return tokens;
  }

  // Returns { run(x), tree, usesX }, where x and the result are { v, e }. `tree` is what notation.js writes out.
  function parse(source) {
    const tokens = tokenize(source);
    let i = 0;
    let bars = 0; // open |…| at the current bracket level
    const peek = () => tokens[i]?.type;
    const node = (run, tree, ...parts) => ({ run, tree, usesX: parts.some((p) => p.usesX) });
    const need = (type) => {
      if (peek() !== type) throw new Error(`There's a missing "${type}".`);
      i++;
    };
    const startsFactor = () => ['name', '('].includes(peek()) || (peek() === 'number' && tokens[i - 1].type !== 'number') || (peek() === '|' && !bars);

    function sum() {
      let left = product();
      while (peek() === '+' || peek() === '-') {
        const s = tokens[i++].type === '+' ? 1 : -1;
        const a = left;
        const b = product();
        left = node((x) => {
          const p = a.run(x);
          const q = b.run(x);
          return ok(p.v + s * q.v, p.e + q.e);
        }, { type: s === 1 ? '+' : '-', a: a.tree, b: b.tree }, a, b);
      }
      return left;
    }
    function product() {
      let left = unary();
      while (peek() === '*' || peek() === '/' || startsFactor()) {
        const over = peek() === '/';
        if (over || peek() === '*') i++;
        const a = left;
        const b = unary();
        left = node((x) => {
          const p = a.run(x);
          const q = b.run(x);
          return over ? divide(p, q) : ok(p.v * q.v, Math.abs(p.v) * q.e + Math.abs(q.v) * p.e);
        }, { type: over ? '/' : '*', a: a.tree, b: b.tree }, a, b);
      }
      return left;
    }
    function unary() {
      if (peek() === '+') { i++; return unary(); }
      if (peek() !== '-') return powers();
      i++;
      const a = unary();
      return node((x) => { const p = a.run(x); return { v: -p.v, e: p.e }; }, { type: 'neg', a: a.tree }, a);
    }
    function powers() {
      const a = atom();
      if (peek() !== '^') return a;
      i++;
      const b = unary();
      return node((x) => power(a.run(x), b.run(x), !b.usesX), { type: '^', a: a.tree, b: b.tree }, a, b);
    }
    function brackets() {
      const outer = bars;
      bars = 0;
      need('(');
      const a = sum();
      need(')');
      bars = outer;
      return a;
    }
    // The base after "log_": a number, e, pi, or a constant in brackets such as (1/2).
    function logBaseValue() {
      const start = i;
      const t = tokens[i];
      if (!t || !(t.type === 'number' || t.type === '(' || CONSTANTS[t.text])) {
        throw new Error('Put a number after log_, like log_2(x).');
      }
      const base = atom();
      if (base.usesX) throw new Error("The base of a log can't contain x.");
      const value = base.run({ v: 0, e: 0 }).v;
      if (!(value > 0 && Number.isFinite(value)) || value === 1) {
        throw new Error("The base of a log has to be positive, and can't be 1.");
      }
      return { value, tree: base.tree, text: tokens.slice(start, i).map((k) => k.text).join('') };
    }
    function atom() {
      const t = tokens[i];
      if (!t) throw new Error('The expression looks unfinished.');
      if (t.type === '(') return brackets();
      if (t.type === '|') {
        i++;
        bars++;
        const a = sum();
        need('|');
        bars--;
        return node((x) => FUNCTIONS.abs(a.run(x)), { type: 'call', name: 'abs', a: a.tree, n: 1 }, a);
      }
      i++;
      if (t.type === 'number') {
        const v = Number(t.text);
        return node(() => ({ v, e: Number.isInteger(v * 2 ** 20) ? 0 : U * v }), { type: 'number', text: t.text });
      }
      if (t.text === 'x') return { run: (x) => x, tree: { type: 'x' }, usesX: true };
      if (CONSTANTS[t.text]) return node(() => CONSTANTS[t.text], { type: 'constant', name: t.text });
      if (FUNCTIONS[t.text]) {
        let fn = FUNCTIONS[t.text];
        let label = t.text;
        let n = 1;
        let baseTree = null;
        if (t.text === 'log' && peek() === '_') { // log_2(x)
          i++;
          const base = logBaseValue();
          fn = logBase(base.value);
          baseTree = base.tree;
          label += `_${base.text}`;
        } else if (t.text === 'log' && peek() === 'number') {
          throw new Error(`For log base ${tokens[i].text}, type log_${tokens[i].text}(x).`);
        }
        if (peek() === '^') { // sin^2(x)
          i++;
          if (peek() !== 'number') throw new Error(`Write inverse functions as arc${t.text}(x).`);
          n = Number(tokens[i++].text);
        }
        if (peek() !== '(') throw new Error(`Put brackets after ${label}, like ${label}(x).`);
        const a = brackets();
        return node((x) => (n === 1 ? fn(a.run(x)) : power(fn(a.run(x)), { v: n, e: 0 }, true)),
          { type: 'call', name: t.text, a: a.tree, n, base: baseTree }, a);
      }
      throw new Error(`There's an unexpected "${t.text}".`);
    }

    if (!tokens.length) throw new Error('Enter a function of x.');
    const result = sum();
    if (i < tokens.length) throw new Error(`There's an unexpected "${tokens[i].text}".`);
    return result;
  }

  // A number, or an expression with no x such as pi/2.
  function parseNumber(source) {
    if (!source.trim()) throw new Error('Enter the number x approaches.');
    if (/inf|∞/i.test(source)) throw new Error('x has to approach a number, not infinity.');
    const p = parse(source);
    if (p.usesX) throw new Error("The number x approaches can't contain x.");
    const { v } = p.run({ v: 0, e: 0 });
    if (!Number.isFinite(v)) throw new Error("The number x approaches isn't a real number.");
    if (Math.abs(v) > 1e4) throw new Error('x has to approach a number between −10000 and 10000.');
    return v;
  }

  const precise = ({ v, e }) => e <= 1e-7 * Math.max(1, Math.abs(v));

  // f(x) as an ordinary number; NaN where it is undefined.
  function makeFunction(parsed, c) {
    const exact = Number.isInteger(c * 2 ** 20);
    const full = (x) => parsed.run({ v: x, e: exact ? 0 : U * Math.abs(c) });
    const f = (x) => {
      const r = full(x);
      return Number.isFinite(r.v) && (precise(r) || (x !== c && r.e < Math.abs(r.v) * 0.01)) ? r.v : NaN;
    };
    f.full = full;
    return f;
  }

  // ---------- One-sided limits ----------

  const SAMPLES = 48;
  const WINDOWS = 38;

  // What f does as x → c from one side (-1 left, 1 right):
  // { type: 'finite', value } | { type: 'infinite', sign } | { type: 'oscillates', lo, hi }
  // | { type: 'undefined' } | { type: 'unsure' }
  function side(f, c, s) {
    // Look at f on windows [h/2, h] from c, each half as wide and half as far as the last.
    const windows = [];
    for (let k = 0; k < WINDOWS; k++) {
      const h = 0.1 * 2 ** -k;
      let nan = 0;
      let vague = 0;
      const vs = [];
      let error = 0;
      for (let j = 0; j < SAMPLES; j++) {
        const r = f.full(c + s * h * (1 - (j + 0.37 * ((j * j) % 5) / 5) / (2 * SAMPLES)));
        if (Number.isNaN(r.v) && r.e !== Infinity) nan++;
        else if (!Number.isFinite(r.v) || !precise(r)) vague++;
        else {
          vs.push(r.v);
          error = Math.max(error, r.e);
        }
      }
      const state = nan > SAMPLES / 4 ? 'nan' : vague > SAMPLES / 5 ? 'vague' : 'ok';
      const end = f.full(c + s * h);
      windows.push({ state, vs, error, lo: Math.min(...vs), hi: Math.max(...vs), v: end.v, endOk: Number.isFinite(end.v) && precise(end) });
    }
    const last = windows.findLastIndex((w) => w.state === 'ok');
    const after = windows.slice(last + 1);
    if (last < 0 || (after.length >= 3 && after[0].state === 'nan')) {
      return after.some((w) => w.state === 'vague') && last < 0 ? { type: 'unsure' } : { type: 'undefined' };
    }
    let first = last;
    while (first > 0 && windows[first - 1].state === 'ok' && last - first < 13) first--;
    const run = windows.slice(first, last + 1);
    if (run.length < 4) return { type: 'unsure' };

    const m = Math.min(6, run.length - 1);
    const end = run.at(-1);
    const early = run.at(-1 - m);
    const range = (w) => w.hi - w.lo;
    const size = Math.max(1, Math.abs(end.hi), Math.abs(end.lo));
    if (range(end) <= 1e-12 * size) return { type: 'finite', value: end.vs[0] };

    const shrink = (range(end) / range(early)) ** (1 / m);
    const tiny = range(end) <= Math.max(1e-9 * size, 20 * end.error);
    const recent = run.slice(-3).flatMap((w) => w.vs);
    const ups = recent.some((v, i) => i && v > recent[i - 1] + 4 * end.error);
    const downs = recent.some((v, i) => i && v < recent[i - 1] - 4 * end.error);
    const monotone = !(ups && downs);

    if (tiny || shrink < 0.97) {
      const middle = (end.lo + end.hi) / 2;
      if (tiny) {
        // Too close to the rounding error to extrapolate from here; that only matters if h is big.
        const guess = extrapolate(run);
        return { type: 'finite', value: guess !== null && Math.abs(guess - middle) < 1e-6 * size ? guess : middle };
      }
      if (!monotone) return range(end) < 1e-3 * size ? { type: 'finite', value: middle } : { type: 'unsure' };
      const guess = extrapolate(run);
      const before = extrapolate(run.slice(0, -1));
      if (guess !== null && before !== null && Math.abs(guess - before) < 1e-5 * size) return { type: 'finite', value: guess };
      return range(end) < 1e-6 * size && shrink < 0.8 ? { type: 'finite', value: middle } : { type: 'unsure' };
    }
    if (monotone) return { type: 'infinite', sign: ups ? 1 : -1 };
    const all = run.flatMap((w) => w.vs);
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    return { type: 'oscillates', lo, hi, unbounded: shrink > 1.2 || hi - lo > 200 };
  }

  // Aitken's method: the limit of values whose differences shrink by a steady factor.
  function extrapolate(run) {
    const [a, b, c] = run.slice(-3);
    if (!a || !(a.endOk && b.endOk && c.endOk)) return null;
    const d1 = b.v - a.v;
    const d2 = c.v - b.v;
    if (Math.abs(d2) <= 4 * c.error || Math.abs(d2) >= 0.98 * Math.abs(d1)) return c.v;
    return c.v - (d2 * d2) / (d2 - d1);
  }

  function findLimit(f, c) {
    const left = side(f, c, -1);
    const right = side(f, c, 1);
    let type = 'none';
    if (left.type === 'finite' && right.type === 'finite') {
      const gap = Math.abs(left.value - right.value);
      if (gap < 1e-5 * Math.max(1, Math.abs(left.value))) type = 'exists';
    }
    const unsure = left.type === 'unsure' || right.type === 'unsure';
    if (unsure) type = 'unsure';
    return { type, left, right, value: type === 'exists' ? (left.value + right.value) / 2 : null };
  }

  // ---------- Writing numbers ----------

  const gcd = (a, b) => (b ? gcd(b, a % b) : a);

  // A limit's value as { text, exact }: a decimal, fraction, root or multiple of π if it matches one.
  function nice(value) {
    const size = Math.max(1, Math.abs(value));
    const close = (v, tol = 2e-6) => Math.abs(value - v) < tol * size;
    const minus = value < 0 ? '−' : '';
    const abs = Math.abs(value);
    if (close(0, 1e-5)) return { text: '0', exact: true };
    if (close(Math.round(value))) return { text: minus + Math.round(abs), exact: true };
    const decimal = Number(abs.toFixed(3));
    const fraction = (t, limit) => {
      for (let q = 1; q <= limit; q++) {
        const p = Math.round(t * q);
        if (p && Math.abs(t - p / q) < 2e-6 * Math.max(1, t)) return [p, q];
      }
      return null;
    };
    const plain = fraction(abs, 12);
    if (plain) return { text: `${minus}${plain[0]}/${plain[1]}`, exact: true };
    if (Math.abs(abs - decimal) < 1e-8 * size) return { text: minus + decimal, exact: true };
    const pi = fraction(abs / Math.PI, 12);
    if (pi) return { text: `${minus}${pi[0] === 1 ? '' : pi[0]}π${pi[1] === 1 ? '' : `/${pi[1]}`}`, exact: true };
    if (Math.abs(abs - Math.E) < 2e-6) return { text: `${minus}e`, exact: true };
    if (Math.abs(abs - 1 / Math.E) < 2e-6) return { text: `${minus}1/e`, exact: true };
    for (let q = 1; q <= 12; q++) {
      for (let n = 2; n <= 30; n++) {
        for (let p = 1; p <= 4; p++) {
          if (gcd(p, q) === 1 && Math.abs(abs - (p * Math.sqrt(n)) / q) < 1e-7 * size && ![4, 8, 9, 12, 16, 18, 20, 24, 25, 27, 28].includes(n)) {
            return { text: `${minus}${p === 1 ? '' : p}√${n}${q === 1 ? '' : `/${q}`}`, exact: true };
          }
        }
      }
    }
    for (let n = 2; n <= 20; n++) {
      if (Math.abs(abs - Math.log(n)) < 1e-7) return { text: `${minus}ln ${n}`, exact: true };
    }
    return { text: minus + Number(abs.toPrecision(5)), exact: false };
  }

  return { parse, parseNumber, makeFunction, findLimit, nice };
})();
if (typeof module !== 'undefined') module.exports = LimitMath;
