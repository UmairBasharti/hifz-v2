// The usual summary of a list of measurements (null fields when the list is empty)
export interface Summary {
  count: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
}

// Returns the value at percentile (0 to 100) by the nearest-rank method, or null for an empty list
export function percentile(values: readonly number[], percentRank: number): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const rank = Math.ceil((percentRank / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index] ?? null;
}

// Summarizes measurements as count, median, 95th percentile and maximum
export function summarize(values: readonly number[]): Summary {
  return {
    count: values.length,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    max: percentile(values, 100),
  };
}

// Formats a summary of milliseconds for one console line
export function formatMillisecondSummary(summary: Summary): string {
  if (summary.count === 0) {
    return 'no samples';
  }
  return `p50 ${summary.p50} ms · p95 ${summary.p95} ms · max ${summary.max} ms (n=${summary.count})`;
}
