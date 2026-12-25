// Someone who taps "Did you mean": asks the question that was offered, with what was remembered.
import { calculate } from '../../extension/data/calculator.js';

/** calculate(), and when a question is offered instead of an answer, the answer to that question. */
export function tapping(q, book, memory = null) {
  const r = calculate(q, book, memory);
  return r.offered ? { ...calculate(r.suggestions[0], book, r.memory), offered: r.suggestions, kind: r.kind } : r;
}
