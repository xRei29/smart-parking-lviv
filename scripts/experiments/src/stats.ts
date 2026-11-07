// Plain descriptive statistics for the results tables.

export const mean = (values: readonly number[]): number =>
  values.length === 0 ? NaN : values.reduce((sum, v) => sum + v, 0) / values.length;

/** Sample standard deviation (n - 1). */
export function stdDev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1));
}

/** Percentile with linear interpolation, `p` in [0, 100]. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (position - lower);
}

export const median = (values: readonly number[]): number => percentile(values, 50);

/** Half-width of the 95% confidence interval of the mean (normal approximation). */
export function ci95(values: readonly number[]): number {
  return values.length < 2 ? 0 : (1.96 * stdDev(values)) / Math.sqrt(values.length);
}

export interface PairedComparison {
  n: number;
  /** Mean of (a - b). Negative means a is cheaper than b. */
  meanDifference: number;
  ci95: number;
  /** Scenarios where a is cheaper / equal / dearer than b by more than `epsilon`. */
  wins: number;
  ties: number;
  losses: number;
}

/** Compares two algorithms on the same scenarios (lower value is better). */
export function comparePaired(
  a: readonly number[],
  b: readonly number[],
  epsilon = 0.005,
): PairedComparison {
  const n = Math.min(a.length, b.length);
  const differences: number[] = [];
  let wins = 0;
  let ties = 0;
  let losses = 0;
  for (let i = 0; i < n; i++) {
    const d = a[i]! - b[i]!;
    differences.push(d);
    if (d < -epsilon) wins++;
    else if (d > epsilon) losses++;
    else ties++;
  }
  return { n, meanDifference: mean(differences), ci95: ci95(differences), wins, ties, losses };
}
