import type { Spot } from './types';

/** Dense polyline with arc-length lookup. */
export class Path {
  readonly len: number; private acc: number[] = [0];
  constructor(readonly pts: Spot[]) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      this.acc.push(this.acc[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    }
    this.len = this.acc[this.acc.length - 1];
  }
  at(s: number): Spot {
    const a = this.acc; let lo = 0, hi = a.length - 1;
    if (s <= 0) return { ...this.pts[0] };
    if (s >= this.len) return { ...this.pts[hi] };
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= s) lo = m; else hi = m; }
    const t = (s - a[lo]) / (a[hi] - a[lo] || 1), p = this.pts[lo], q = this.pts[hi];
    return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t };
  }
  /** Direction from points around s. */
  dir(s: number, w = 1.2): Spot {
    const a = this.at(Math.max(0, Math.min(this.len - w * 0.5, s - w))), b = this.at(Math.min(this.len, Math.max(w * 0.5, s + w)));
    const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l, z: (b.z - a.z) / l };
  }

  /** Path through corners rounded with radius r. */
  static rounded(c: Spot[], r: number): Path {
    const out: Spot[] = [c[0]];
    for (let i = 1; i < c.length - 1; i++) {
      const p = c[i - 1], q = c[i], n = c[i + 1];
      const l1 = Math.hypot(p.x - q.x, p.z - q.z), l2 = Math.hypot(n.x - q.x, n.z - q.z), d = Math.min(r, l1 * 0.5, l2 * 0.5);
      const a = { x: q.x + ((p.x - q.x) / l1) * d, z: q.z + ((p.z - q.z) / l1) * d }, b = { x: q.x + ((n.x - q.x) / l2) * d, z: q.z + ((n.z - q.z) / l2) * d };
      for (let k = 0; k <= 12; k++) {
        const t = k / 12, u = 1 - t, m = 0.5523;   // cubic, near circular for right angles
        const c1x = a.x + (q.x - a.x) * m, c1z = a.z + (q.z - a.z) * m, c2x = b.x + (q.x - b.x) * m, c2z = b.z + (q.z - b.z) * m;
        out.push({
          x: u * u * u * a.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * b.x, y: q.y,
          z: u * u * u * a.z + 3 * u * u * t * c1z + 3 * u * t * t * c2z + t * t * t * b.z,
        });
      }
    }
    out.push(c[c.length - 1]);
    return new Path(out);
  }
  /** Cubic Hermite from a (unit direction da) to b (db). */
  static hermite(a: Spot, da: Spot, b: Spot, db: Spot, tension = 1): Path {
    const L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * tension, pts: Spot[] = [], N = 40;
    for (let k = 0; k <= N; k++) {
      const t = k / N, t2 = t * t, t3 = t2 * t;
      const h0 = 2 * t3 - 3 * t2 + 1, h1 = (t3 - 2 * t2 + t) * L, h2 = -2 * t3 + 3 * t2, h3 = (t3 - t2) * L;
      pts.push({ x: h0 * a.x + h1 * da.x + h2 * b.x + h3 * db.x, y: h0 * a.y + h1 * da.y + h2 * b.y + h3 * db.y, z: h0 * a.z + h1 * da.z + h2 * b.z + h3 * db.z });
    }
    return new Path(pts);
  }
}
