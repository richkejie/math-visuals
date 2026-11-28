// Writes a parsed expression (the `tree` from LimitMath.parse) as MathML, the browser's own
// maths typesetting. Brackets come from the order of operations, not from what was typed.
const LimitNotation = (() => {
  const row = (...parts) => `<mrow>${parts.join('')}</mrow>`;
  const mo = (s, attrs = '') => `<mo${attrs}>${s}</mo>`;
  const fence = (open, inner, close, kind = '') =>
    row(mo(open, ` fence="true" form="prefix" stretchy="true"${kind}`), inner, mo(close, ` fence="true" form="postfix" stretchy="true"${kind}`));
  const paren = (inner) => fence('(', inner, ')');
  const sup = (base, power) => `<msup>${base}${power}</msup>`;
  const number = (text) => `<mn>${text.replace(/^\./, '0.').replace(/\.$/, '')}</mn>`;
  const isSum = (t) => t.type === '+' || t.type === '-';

  // The first and last things written in an expression.
  const first = (t) => (isSum(t) || t.type === '*' ? first(t.a) : t);
  const last = (t) => (t.type === '*' || isSum(t) ? last(t.b) : t.type === 'neg' ? last(t.a) : t);
  const startsWithMinus = (t) => first(t).type === 'neg';

  // −a/b and −a·b as a minus sign in front of the whole thing.
  function tidy(t) {
    if (!t || !t.a) return t;
    const a = tidy(t.a);
    const b = tidy(t.b);
    if ((t.type === '/' || t.type === '*') && a.type === 'neg') return { type: 'neg', a: tidy({ ...t, a: a.a, b }) };
    return { ...t, a, b, base: tidy(t.base) };
  }

  // Exponents and other small text write fractions on one line, as 1/3.
  let small = 0;
  function writeSmall(t) {
    small++;
    const out = row(write(t));
    small--;
    return out;
  }

  function wrap(t, when) {
    return when ? paren(write(t)) : write(t);
  }

  // Whether two factors need a dot between them, as in 2 · 3 or x · 2.
  function needsDot(a, b) {
    let start = first(b);
    while (start.type === '^') start = first(start.a);
    if (isSum(b) || startsWithMinus(b)) return false; // it will be in brackets
    if (start.type === 'number') return true;
    return (start.type === '/' && ['number', '/'].includes(last(a).type)) || (last(a).type === '/' && start.type === '/');
  }

  function call(t) {
    const inside = write(t.a);
    const bars = { abs: ['|', '|'], floor: ['⌊', '⌋'], ceil: ['⌈', '⌉'] }[t.name];
    let whole = null;
    if (bars) whole = fence(bars[0], inside, bars[1]);
    else if (t.name === 'sqrt') whole = `<msqrt>${inside}</msqrt>`;
    else if (t.name === 'cbrt') whole = `<mroot>${row(inside)}<mn>3</mn></mroot>`;
    else if (t.name === 'exp') whole = sup('<mi>e</mi>', writeSmall(t.a));
    if (whole) return t.n === 1 ? whole : sup(bars ? whole : paren(whole), number(String(t.n)));

    const name = `<mi mathvariant="normal">${{ asin: 'arcsin', acos: 'arccos', atan: 'arctan', sign: 'sgn' }[t.name] || t.name}</mi>`;
    const base = t.base && writeSmall(t.base);
    const n = t.n === 1 ? null : number(String(t.n));
    const label = base && n ? `<msubsup>${name}${base}${n}</msubsup>`
      : base ? `<msub>${name}${base}</msub>` : n ? sup(name, n) : name;
    return row(label, mo('&#x2061;'), paren(inside));
  }

  function write(t) {
    switch (t.type) {
      case 'number': return number(t.text);
      case 'x': return '<mi>x</mi>';
      case 'constant': return `<mi>${t.name === 'pi' ? 'π' : t.name}</mi>`;
      case 'call': return call(t);
      case 'neg': return row(mo('−', ' form="prefix"'), wrap(t.a, isSum(t.a) || startsWithMinus(t.a)));
      case '+': return row(write(t.a), mo('+'), wrap(t.b, startsWithMinus(t.b)));
      case '-': return row(write(t.a), mo('−'), wrap(t.b, isSum(t.b) || startsWithMinus(t.b)));
      case '*': return row(wrap(t.a, isSum(t.a) || (small && t.a.type === '/')), needsDot(t.a, t.b) ? mo('·') : mo('&#x2062;'), wrap(t.b, isSum(t.b) || startsWithMinus(t.b) || (small && t.b.type === '/')));
      case '/':
        if (small) return row(wrap(t.a, isSum(t.a) || t.a.type === '/'), mo('/', ' lspace="0" rspace="0"'), wrap(t.b, isSum(t.b) || t.b.type === '*' || t.b.type === '/' || t.b.type === 'neg'));
        return `<mfrac>${row(write(t.a))}${row(write(t.b))}</mfrac>`;
      default: { // '^'
        const simple = ['number', 'x', 'constant'].includes(t.a.type) || (t.a.type === 'call' && ['abs', 'floor', 'ceil'].includes(t.a.name) && t.a.n === 1);
        return sup(row(wrap(t.a, !simple)), writeSmall(t.b));
      }
    }
  }

  const math = (inner) => `<math display="block">${inner}</math>`;

  // The answer as written by LimitMath.nice, such as −1/6, 3√2/2 or ln 3.
  function answer(text) {
    const minus = text.startsWith('−');
    const size = minus ? text.slice(1) : text;
    const big = /^([\d.]+)e\+?(-?\d+)$/.exec(size);
    const body = big
      ? row(number(big[1]), mo('×'), sup('<mn>10</mn>', `<mn>${big[2].replace('-', '−')}</mn>`))
      : write(LimitMath.parse(size.replace(/√(\d+)/, 'sqrt($1)').replace(/ln (\d+)/, 'ln($1)')).tree);
    return minus ? row(mo('−', ' form="prefix"'), body) : body;
  }

  // lim x→point fn, followed by "= value" if there is one ({ text, exact } from LimitMath.nice).
  function limit(point, typed, value) {
    const fn = tidy(typed);
    const lim = `<munder><mo movablelimits="false" lspace="0" rspace="0.25em">lim</mo>${row('<mi>x</mi>', mo('→', ' stretchy="false"'), writeSmall(tidy(point)))}</munder>`;
    const body = wrap(fn, isSum(fn) || startsWithMinus(fn));
    const end = value ? `${mo(value.exact ? '=' : '≈', ' class="answer"')}<mrow class="answer">${answer(value.text)}</mrow>` : '';
    return math(row(lim, body, end));
  }

  return { limit };
})();
