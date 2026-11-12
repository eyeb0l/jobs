/**
 * Metrics for checking whether a score separates jobs you wanted from jobs you didn't.
 * Pure functions, used by scripts/eval-screening.ts and covered by unit tests.
 */

export interface Labelled {
  /** True for jobs you saved or applied to, false for ones you dismissed. */
  positive: boolean;
  score: number;
}

/**
 * Area under the ROC curve: the probability that a random positive outscores a random negative
 * (ties count half). 0.5 is no better than chance. Null when either class is empty.
 */
export function auc(items: Labelled[]): number | null {
  const pos = items.filter((i) => i.positive).map((i) => i.score);
  const neg = items.filter((i) => !i.positive).map((i) => i.score);
  if (!pos.length || !neg.length) return null;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

export interface ThresholdRow {
  threshold: number;
  /** Share of positives at or above the threshold (would still be assessed). */
  keptPositives: number;
  /** Share of negatives below the threshold (assessment spend saved). */
  droppedNegatives: number;
  /** Share of jobs at or above the threshold that are positives. Null if none pass. */
  precision: number | null;
}

export function thresholdTable(items: Labelled[], thresholds: number[]): ThresholdRow[] {
  const pos = items.filter((i) => i.positive);
  const neg = items.filter((i) => !i.positive);
  return thresholds.map((t) => {
    const keptPos = pos.filter((i) => i.score >= t).length;
    const keptNeg = neg.filter((i) => i.score >= t).length;
    return {
      threshold: t,
      keptPositives: pos.length ? keptPos / pos.length : 0,
      droppedNegatives: neg.length ? (neg.length - keptNeg) / neg.length : 0,
      precision: keptPos + keptNeg ? keptPos / (keptPos + keptNeg) : null,
    };
  });
}

/** Ranks starting at 1, with ties given their average rank. */
function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    for (let k = i; k <= j; k++) out[order[k]![1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

/** Spearman rank correlation (−1 to 1). Null with fewer than 3 pairs or no variation. */
export function spearman(pairs: [number, number][]): number | null {
  if (pairs.length < 3) return null;
  const a = ranks(pairs.map((p) => p[0]));
  const b = ranks(pairs.map((p) => p[1]));
  const ma = mean(a)!;
  const mb = mean(b)!;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : null;
}

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
