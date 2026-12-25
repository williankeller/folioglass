// Renders what Ask's calculator worked out: the answer, how the question was
// read, the working behind a disclosure, and what a decline needs. Text only,
// never HTML: names in it come from web pages.

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const button = ({ label, run }, cls) => {
  const b = Object.assign(el('button', cls, label), { type: 'button' });
  b.onclick = run;
  return b;
};

function answered(p) {
  const box = el('div', 'calc-part');
  box.append(el('p', 'calc-head', p.headline));
  const read = [
    p.readAs ? `I read this as: “${p.readAs}”` : null,
    p.reading ? `Read as: ${p.reading}.` : null,
    ...(p.corrections ?? []).map(([from, to]) => `“${from}” read as “${to}”.`),
  ].filter(Boolean);
  if (read.length) box.append(el('p', 'calc-read', read.join(' ')));
  const notes = [...(p.notes ?? []), p.source ? `${/^From /.test(p.source) ? '' : 'Source: '}${p.source}.` : null].filter(Boolean);
  if (p.steps?.length || notes.length) {
    const work = el('details', 'calc-work');
    work.open = true;
    work.append(el('summary', null, 'How I worked it out'));
    if (p.steps?.length) {
      const ol = el('ol');
      ol.append(...p.steps.map((s) => el('li', null, s)));
      work.append(ol);
    }
    if (notes.length) {
      const box2 = el('div', 'notes');
      box2.append(...notes.map((n) => el('p', null, n)));
      work.append(box2);
    }
    box.append(work);
  }
  return box;
}

/** Questions that do have an answer, to pick from: nothing is answered until one is tapped. */
function didYouMean(p, ask) {
  const row = el('div', 'chips calc-mean');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Did you mean');
  row.append(el('p', 'calc-read', 'Did you mean:'), ...p.suggestions.map((q) => button({ label: q, run: () => ask(q) }, 'chip small calc-do')));
  return row;
}

function declined(p, reasons, several, ask) {
  const box = el('div', 'calc-part');
  if (several) box.append(el('p', 'calc-read', `“${p.question}”`));
  const known = p.need?.home ? reasons.home : null;
  const more = p.need?.details ? reasons.details : null;
  box.append(el('p', 'calc-reason', known ?? [p.reason, more].filter(Boolean).join(' ')));
  if (ask && !known && p.suggestions?.length) box.append(didYouMean(p, ask));
  return box;
}

/**
 * out: the chat bubble. r: workOut()'s result.
 * skip: declined parts the model takes. warnings: shown above the answer.
 * reasons: { home, details }: why a part still lacks its numbers after a read.
 * ask(q): asks a suggested question; without it none are shown.
 * asOf: when the numbers were read. actions: [{ label, run }]. aside: { text, action? }.
 */
export function renderAnswer(out, r, { skip = [], warnings = [], reasons = {}, asOf = null, actions = [], aside = null, ask = null }) {
  const parts = r.parts.filter((p) => !skip.includes(p));
  out.replaceChildren(
    ...warnings.map((w) => el('p', 'calc-warn', w)),
    ...parts.map((p) => (p.status === 'answered' ? answered(p) : declined(p, reasons, r.parts.length > 1, ask))),
  );
  if (asOf) out.append(el('p', 'calc-asof', asOf));
  if (actions.length) {
    const row = el('div', 'calc-actions');
    row.append(...actions.map((a) => button(a, 'btn small calc-do')));
    out.append(row);
  }
  if (aside) {
    const p = el('p', 'calc-aside', aside.text);
    if (aside.action) p.append(' ', button(aside.action, 'text-btn'));
    out.append(p);
  }
}
