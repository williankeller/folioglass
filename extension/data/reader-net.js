// The small neural network behind reader.js, in plain JavaScript: a WordPiece
// tokenizer and the forward pass of a three-layer BERT encoder with one linear
// layer on top, and a second, much simpler model to compare with. It turns a wording into a score for each question it knows, and
// nothing else. scripts/ask-reader/train.py makes the weights; test/unit/
// reader.test.mjs checks that both sides compute the same scores.
//
// The weights file (reader.bin): "FGR1", the length of a JSON header, the
// header, then the tensors. Weights are int8 with one scale per row; the rest is
// float32. Pure functions, no browser APIs.

const MAGIC = 'FGR1';
const APART = 2 ** 27;

/** Reads a weights file (an ArrayBuffer): { meta, vocab, net }. Throws when it isn't one. */
export function openWeights(buffer) {
  const bytes = new Uint8Array(buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== MAGIC) throw new Error('Not a reader weights file');
  const size = new DataView(buffer).getUint32(4, true);
  const { tensors, vocab, ...meta } = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + size)));
  const base = 8 + size;
  const net = {};
  for (const { name, shape, at, scales } of tensors) {
    const count = shape.reduce((a, b) => a * b, 1);
    if (scales == null) { net[name] = new Float32Array(buffer.slice(base + at, base + at + 4 * count)); continue; }
    const q = new Int8Array(buffer, base + at, count);
    const scale = new Float32Array(buffer.slice(base + scales, base + scales + 4 * shape[0]));
    // Word vectors stay small: only a few rows are needed for a question.
    if (name === 'words' || name === 'grams') { net[name] = { q, scale }; continue; }
    const cols = count / shape[0];
    // Two rows of weights in one row of numbers, for linear().
    if (/^\d+\./.test(name)) {
      const pairs = new Float64Array(count / 2);
      for (let r = 0; r < shape[0]; r += 2) for (let i = 0; i < cols; i++) pairs[(r / 2) * cols + i] = q[r * cols + i] + q[(r + 1) * cols + i] * APART;
      // The finest whole numbers x can be rounded to with every sum still under 2^26.
      let heaviest = 1;
      for (let r = 0; r < shape[0]; r++) { let sum = 0; for (let i = 0; i < cols; i++) sum += Math.abs(q[r * cols + i]); if (sum > heaviest) heaviest = sum; }
      net[name] = { pairs, scale, most: Math.floor((APART / 2 - 1) / heaviest) };
      continue;
    }
    const w = new Float32Array(count);
    for (let r = 0, i = 0; r < shape[0]; r++) for (const s = scale[r], end = i + cols; i < end; i++) w[i] = q[i] * s;
    net[name] = w;
  }
  net.parts ??= new Float32Array(2 * meta.width);
  return { meta, vocab: new Map(vocab.map((w, i) => [w, i])), net };
}

const PIECE = /\{[A-Z]+2?\}|[a-z0-9]+|[^\sa-z0-9]/g;

/** A wording as it is shown to the network: small letters, plain quotes, no accents. Placeholders stay as they are. */
export const normal = (text) => String(text).split(/(\{[A-Z]+2?\})/).map((s, i) => (i % 2 ? s : s.replace(/[\u2018\u2019\u0060]/g, "'").replace(/[\u201c\u201d]/g, '"').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))).join('');

/** Longest wording the network reads, in tokens. A longer one is cut, and then never taken as sure. */
export const MOST = 36;

/** The pieces of a wording, longest known piece first, as BERT does it. */
function pieces(text, vocab) {
  const ids = [];
  for (const [word] of normal(text).matchAll(PIECE)) {
    if (vocab.has(word)) { ids.push(vocab.get(word)); continue; }
    const at = ids.length;
    for (let from = 0; from < word.length;) {
      let to = word.length;
      let id;
      while (to > from && (id = vocab.get((from ? '##' : '') + word.slice(from, to))) === undefined) to--;
      if (to === from) { ids.length = at; ids.push(vocab.get('[UNK]')); break; }
      ids.push(id);
      from = to;
    }
  }
  return ids;
}

/**
 * Token numbers for a wording and, in a conversation, the question before it:
 * { ids, second, cut }. second: where the question before starts.
 */
export function wordPieces(text, vocab, about = '') {
  const [start, end] = [vocab.get('[CLS]'), vocab.get('[SEP]')];
  const own = pieces(text, vocab);
  const cut = own.length > MOST - 2;
  const ids = [start, ...own.slice(0, MOST - 2), end];
  const second = ids.length;
  if (about) ids.push(...pieces(about, vocab).slice(0, 18), end);
  return { ids, second, cut };
}

/** A number for a string, the same everywhere (FNV-1a). */
const hash = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h ^ (h >>> 15)) >>> 0; };

/** The letter groups, words and pairs of words in a wording, as rows of the second opinion's table. */
export function gramsOf(text, size, about = '') {
  const words = [...normal(text).matchAll(PIECE)].map((m) => m[0]).filter((w) => !/^[?.,!]$/.test(w));
  const out = [];
  words.forEach((w, i) => {
    out.push(`w ${w}`, `p ${words[i - 1] ?? '^'} ${w}`);
    if (i === words.length - 1) out.push(`p ${w} $`);
    if (/^[a-z0-9]{3,}$/.test(w)) for (const n of [3, 4]) { const x = `<${w}>`; for (let k = 0; k + n <= x.length; k++) out.push(x.slice(k, k + n)); }
  });
  // The question before, as words apart from this one's.
  if (about) for (const [w] of normal(about).matchAll(PIECE)) if (!/^[?.,!]$/.test(w)) out.push(`b ${w}`);
  return out.map((g) => hash(g) % size);
}

/** What a much simpler model makes of it: scores from letter groups and words alone. Two that agree are seldom both wrong. */
export function secondOpinion(grams, { net, meta }) {
  const n = meta.bag.width;
  const mean = new Float32Array(n);
  for (const g of grams) { const s = net.grams.scale[g] / grams.length; for (let i = 0; i < n; i++) mean[i] += net.grams.q[g * n + i] * s; }
  return linear(mean, 1, net['bag.w'], net['bag.b'], n, meta.outputs);
}

/**
 * out[t] = x[t] · W + b for every row t. W has one row for each output.
 *
 * Most of the time goes here, so it does two sums with one multiplication: the
 * whole-number weights a and b of two outputs are kept as a + b · 2^27, and with
 * x rounded to whole numbers too, x · (a + b · 2^27) adds up both at once. x goes
 * up to `most`, so that each sum stays under 2^26 and the total under 2^53, where
 * a number is still exact.
 */
function linear(x, rows, w, b, nIn, nOut) {
  const out = new Float32Array(rows * nOut);
  if (!w.pairs) {
    for (let o = 0; o < nOut; o++) for (let t = 0; t < rows; t++) { let sum = b[o]; for (let i = 0; i < nIn; i++) sum += x[t * nIn + i] * w[o * nIn + i]; out[t * nOut + o] = sum; }
    return out;
  }
  const { pairs, scale, most } = w;
  const whole = new Float64Array(rows * nIn);
  const size = new Float64Array(rows);
  for (let t = 0; t < rows; t++) {
    let top = 1e-9;
    for (let i = 0; i < nIn; i++) { const v = Math.abs(x[t * nIn + i]); if (v > top) top = v; }
    size[t] = top / most;
    for (let i = 0; i < nIn; i++) whole[t * nIn + i] = Math.round(x[t * nIn + i] / size[t]);
  }
  const put = (sum, t, o) => {
    const high = Math.round(sum / APART);
    out[t * nOut + o] = (sum - high * APART) * scale[o] * size[t] + b[o];
    out[t * nOut + o + 1] = high * scale[o + 1] * size[t] + b[o + 1];
  };
  // Two rows and eight outputs at a time: the weights stay in the cache, the sums in registers.
  for (let o = 0; o < nOut; o += 8) {
    const w0 = (o / 2) * nIn; const w1 = w0 + nIn; const w2 = w1 + nIn; const w3 = w2 + nIn;
    for (let t = 0; t < rows; t += 2) {
      const x0 = t * nIn; const x1 = t + 1 < rows ? x0 + nIn : x0;
      let a0 = 0; let a1 = 0; let a2 = 0; let a3 = 0; let c0 = 0; let c1 = 0; let c2 = 0; let c3 = 0;
      for (let i = 0; i < nIn; i++) {
        const u = whole[x0 + i]; const v = whole[x1 + i];
        let k = pairs[w0 + i]; a0 += u * k; c0 += v * k;
        k = pairs[w1 + i]; a1 += u * k; c1 += v * k;
        k = pairs[w2 + i]; a2 += u * k; c2 += v * k;
        k = pairs[w3 + i]; a3 += u * k; c3 += v * k;
      }
      put(a0, t, o); put(a1, t, o + 2); put(a2, t, o + 4); put(a3, t, o + 6);
      if (t + 1 < rows) { put(c0, t + 1, o); put(c1, t + 1, o + 2); put(c2, t + 1, o + 4); put(c3, t + 1, o + 6); }
    }
  }
  return out;
}

function norm(x, rows, n, w, b) {
  for (let t = 0; t < rows; t++) {
    const at = t * n;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += x[at + i];
    mean /= n;
    let spread = 0;
    for (let i = 0; i < n; i++) { const d = x[at + i] - mean; spread += d * d; }
    const s = 1 / Math.sqrt(spread / n + 1e-12);
    for (let i = 0; i < n; i++) x[at + i] = (x[at + i] - mean) * s * w[i] + b[i];
  }
  return x;
}

const gelu = (v) => 0.5 * v * (1 + Math.tanh(0.7978845608028654 * (v + 0.044715 * v * v * v)));

function attention(q, k, v, rows, n, heads) {
  const size = n / heads;
  const out = new Float32Array(rows * n);
  const scores = new Float64Array(rows);
  for (let h = 0; h < heads; h++) {
    for (let t = 0; t < rows; t++) {
      const qt = t * n + h * size;
      let top = -Infinity;
      for (let u = 0; u < rows; u++) {
        const ku = u * n + h * size;
        let sum = 0;
        for (let i = 0; i < size; i++) sum += q[qt + i] * k[ku + i];
        scores[u] = sum / Math.sqrt(size);
        if (scores[u] > top) top = scores[u];
      }
      let total = 0;
      for (let u = 0; u < rows; u++) { scores[u] = Math.exp(scores[u] - top); total += scores[u]; }
      for (let u = 0; u < rows; u++) {
        const p = scores[u] / total;
        const vu = u * n + h * size;
        for (let i = 0; i < size; i++) out[qt + i] += p * v[vu + i];
      }
    }
  }
  return out;
}

/** The raw score of every class the network knows, in the order of the header's list. ids, second: from wordPieces. */
export function scoresFor(ids, second, { net, meta }) {
  const { width: n, heads, layers, inner, outputs } = meta;
  const rows = ids.length;
  let x = new Float32Array(rows * n);
  ids.forEach((id, t) => {
    const s = net.words.scale[id];
    for (let i = 0; i < n; i++) x[t * n + i] = net.words.q[id * n + i] * s + net.places[t * n + i] + net.parts[(t < second ? 0 : n) + i];
  });
  norm(x, rows, n, net['norm.w'], net['norm.b']);
  for (let l = 0; l < layers; l++) {
    const of = (name) => net[`${l}.${name}`];
    const [q, k, v] = ['q', 'k', 'v'].map((p) => linear(x, rows, of(`${p}.w`), of(`${p}.b`), n, n));
    const a = linear(attention(q, k, v, rows, n, heads), rows, of('o.w'), of('o.b'), n, n);
    for (let i = 0; i < a.length; i++) a[i] += x[i];
    norm(a, rows, n, of('n1.w'), of('n1.b'));
    const up = linear(a, rows, of('up.w'), of('up.b'), n, inner);
    for (let i = 0; i < up.length; i++) up[i] = gelu(up[i]);
    x = linear(up, rows, of('down.w'), of('down.b'), inner, n);
    for (let i = 0; i < x.length; i++) x[i] += a[i];
    norm(x, rows, n, of('n2.w'), of('n2.b'));
  }
  // The question as a whole: the average of its tokens.
  const mean = new Float32Array(n);
  for (let t = 0; t < rows; t++) for (let i = 0; i < n; i++) mean[i] += x[t * n + i] / rows;
  return linear(mean, 1, net['head.w'], net['head.b'], n, outputs);
}
