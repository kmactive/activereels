// Pure timing helpers (no server deps) so they can be unit-tested.
export const MIN_SHOT = 2.5;
export const MAX_SHOT = 5;

/** Share `total` seconds across text lines by reading time, each at least MIN_SHOT. */
export function allocateSegments(texts: string[], total: number, minShot = MIN_SHOT): number[] {
  const n = texts.length;
  if (!n) return [];
  const floor = Math.min(minShot, total / n);
  const weights = texts.map((t) => 1.2 + t.trim().split(/\s+/).filter(Boolean).length * 0.38);
  const sumW = weights.reduce((a, b) => a + b, 0);
  let d = weights.map((w) => (w / sumW) * total);
  // Raise anything under the floor, take the time back from the longest segments.
  for (let pass = 0; pass < 5; pass++) {
    const deficit = d.reduce((s, x) => s + Math.max(0, floor - x), 0);
    if (deficit < 1e-6) break;
    d = d.map((x) => Math.max(x, floor));
    const over = d.map((x) => Math.max(0, x - floor));
    const overSum = over.reduce((a, b) => a + b, 0) || 1;
    d = d.map((x, i) => x - (over[i] / overSum) * deficit);
  }
  return roundToTotal(d, total);
}

/** Split a segment into shots no longer than maxShot seconds (the client's pace). */
export function splitSegment(duration: number, maxShot = MAX_SHOT): number[] {
  const count = Math.max(1, Math.ceil(duration / maxShot - 1e-6));
  const each = duration / count;
  return roundToTotal(Array(count).fill(each), duration);
}

function roundToTotal(parts: number[], total: number) {
  const r = parts.map((x) => Math.round(x * 10) / 10);
  const diff = Math.round((total - r.reduce((a, b) => a + b, 0)) * 10) / 10;
  r[r.length - 1] = Math.round((r[r.length - 1] + diff) * 10) / 10;
  return r;
}
