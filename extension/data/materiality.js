// Which flags earn a card. A flag that wouldn't change what the user does this
// week isn't a flag, it's a fact (and facts already live in Snapshot). Each
// flag gets a dollar size; below a floor scaled to the account it isn't shown.
// Preference-type flags (cash, tiny positions, crypto share) can be muted for
// good: they stay off until the situation clearly changes.

const pctOfTotal = (dollars, total) => (total > 0 ? (dollars / total) * 100 : 0);

/** Flags that describe a standing choice rather than a moment: "Don't flag this" mutes them. */
export const PREFERENCE_FLAGS = new Set(['low-cash', 'tiny-positions', 'crypto-share']);
export const isPreference = (flag) => PREFERENCE_FLAGS.has(flag.id);

/** Dollars at stake for a flag (what a move or decision on it is worth). */
export function flagDollars(flag, analysis) {
  const pos = flag.symbol ? analysis?.positions.find((p) => p.symbol === flag.symbol) : null;
  const group = flag.group ? analysis?.groups.find((g) => g.name === flag.group) : null;
  const id = flag.id;
  if (flag.dollars != null && (id === 'dividends-pending' || id.startsWith('target:'))) return Math.abs(flag.dollars);
  if (id.startsWith('drop:') || id.startsWith('group-drop:')) {
    const value = pos?.value ?? group?.value ?? 0;
    return (value * (flag.measure ?? 0)) / 100; // lost today
  }
  if (id.startsWith('cost:')) return pos ? Math.abs(pos.value * (flag.measure / (100 - flag.measure))) : 0; // ~ loss vs cost
  if (id.startsWith('concentration:') || id.startsWith('earnings:')) return pos?.value ?? 0;
  if (id === 'top-two') return analysis ? (flag.measure / 100) * analysis.total : 0;
  if (id === 'crypto-share') return group?.value ?? 0;
  if (id === 'tiny-positions') return (flag.symbols ?? []).reduce((n, s) => n + (analysis?.positions.find((p) => p.symbol === s)?.value ?? 0), 0);
  return 0;
}

/** The smallest dollar size worth a card for this kind of flag, scaled to the account. */
export function floorFor(flag, total) {
  const id = flag.id;
  if (id.startsWith('drop:') || id.startsWith('group-drop:')) return Math.max(2, total * 0.0025); // $2 or 0.25%
  if (id === 'dividends-pending') return Math.max(1, total * 0.001); // $1 or 0.1%
  if (id.startsWith('cost:')) return Math.max(5, total * 0.0025);
  if (id.startsWith('target:')) return Math.max(5, total * 0.005);
  if (id.startsWith('earnings:')) return total * 0.01; // the holding is at least 1% of the account
  return 0; // concentration, crypto share, tiny positions, cash: already percentage rules
}

/** Mute record for a preference flag: remembers the situation it was muted in. */
export function muteRecord(flag, analysis, now = Date.now()) {
  const cashPct = analysis && analysis.total > 0 ? (analysis.cash / analysis.total) * 100 : null;
  return { at: now, measure: flag.measure ?? null, cashPct };
}

/** A muted preference flag stays off until the situation clearly changes. */
export function stillMuted(flag, rec, analysis) {
  if (!rec) return false;
  if (flag.id === 'low-cash') {
    // Fully invested on purpose; if the user starts keeping cash (2%+) and it runs out again, say so.
    const cashPct = analysis && analysis.total > 0 ? (analysis.cash / analysis.total) * 100 : 0;
    return !(rec.cashPct != null && rec.cashPct < 2 && cashPct >= 2) && !rec.changed;
  }
  if (rec.measure != null && flag.measure != null) return flag.measure <= rec.measure * 1.5 + 1;
  return true;
}

/**
 * Sorts flags into what shows. Returns { shown, small, muted }: `small` are under
 * the floor (their facts stay in Snapshot), `muted` are preference flags the
 * user turned off. Shown flags come warnings first, then by dollars at stake.
 */
export function applyMateriality(flags, analysis, { muted = {} } = {}) {
  const total = analysis?.total ?? 0;
  const shown = [];
  const small = [];
  const mutedOut = [];
  for (const f of flags) {
    const dollars = flagDollars(f, analysis);
    const g = { ...f, dollars, pctOfAccount: pctOfTotal(dollars, total) };
    if (isPreference(f) && stillMuted(f, muted[f.id], analysis)) mutedOut.push(g);
    else if (dollars < floorFor(f, total)) small.push(g);
    else shown.push(g);
  }
  shown.sort((a, b) => (a.level === b.level ? b.dollars - a.dollars : a.level === 'warn' ? -1 : 1));
  return { shown, small, muted: mutedOut };
}

/** When cash later reaches 2%+, a low-cash mute is released for good (behavior changed). */
export function updateMutes(muted, analysis) {
  const next = { ...muted };
  const rec = next['low-cash'];
  const cashPct = analysis && analysis.total > 0 ? (analysis.cash / analysis.total) * 100 : 0;
  if (rec && rec.cashPct != null && rec.cashPct < 2 && cashPct >= 2) next['low-cash'] = { ...rec, changed: true };
  return next;
}
