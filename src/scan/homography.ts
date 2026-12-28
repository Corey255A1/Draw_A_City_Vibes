/** Row-major 3x3 projective transform with h[8] = 1. */
export type Mat3 = number[];
export interface Pt { x: number; y: number }

export function apply(h: Mat3, x: number, y: number): Pt {
  const w = h[6] * x + h[7] * y + h[8];
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const o: Mat3 = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]);
  }
  return o;
}

function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    if (Math.abs(a[p][i]) < 1e-12) return null;
    [a[i], a[p]] = [a[p], a[i]];
    [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = a[r][i] / a[i][i];
      if (!f) continue;
      for (let c = i; c < n; c++) a[r][c] -= f * a[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let c = i + 1; c < n; c++) s -= a[i][c] * x[c];
    x[i] = s / a[i][i];
  }
  return x;
}

function normalizer(p: Pt[]): Mat3 {
  let cx = 0, cy = 0, d = 0;
  for (const q of p) { cx += q.x; cy += q.y; }
  cx /= p.length; cy /= p.length;
  for (const q of p) d += Math.hypot(q.x - cx, q.y - cy);
  const s = (Math.SQRT2 * p.length) / (d || 1);
  return [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1];
}

/** Weighted least-squares homography from >= 4 correspondences; null when degenerate. */
export function solveHomography(from: Pt[], to: Pt[], weights?: number[]): Mat3 | null {
  if (from.length < 4 || from.length !== to.length) return null;
  const nf = normalizer(from), nt = normalizer(to);
  const ata = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const atb = new Array<number>(8).fill(0);
  const add = (row: number[], v: number, w: number) => {
    for (let i = 0; i < 8; i++) {
      if (!row[i]) continue;
      for (let j = 0; j < 8; j++) ata[i][j] += w * row[i] * row[j];
      atb[i] += w * row[i] * v;
    }
  };
  for (let i = 0; i < from.length; i++) {
    const p = apply(nf, from[i].x, from[i].y), q = apply(nt, to[i].x, to[i].y), w = weights?.[i] ?? 1;
    add([p.x, p.y, 1, 0, 0, 0, -p.x * q.x, -p.y * q.x], q.x, w);
    add([0, 0, 0, p.x, p.y, 1, -p.x * q.y, -p.y * q.y], q.y, w);
  }
  const s = solveLinear(ata, atb);
  if (!s) return null;
  const k = nt[0];
  const ntInv: Mat3 = [1 / k, 0, -nt[2] / k, 0, 1 / k, -nt[5] / k, 0, 0, 1];
  const h = multiply(ntInv, multiply([...s, 1], nf));
  if (!h.every(Number.isFinite) || Math.abs(h[8]) < 1e-12) return null;
  return h.map((v) => v / h[8]);
}

/** Local scale (target units per source unit) at a point. */
export function scaleAt(h: Mat3, x: number, y: number): number {
  const a = apply(h, x - 0.5, y), b = apply(h, x + 0.5, y), c = apply(h, x, y - 0.5), d = apply(h, x, y + 0.5);
  return Math.sqrt(Math.abs((b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)));
}

/** Convex and clockwise on screen (y down), i.e. a page seen from its printed side. */
export function isPageQuad(q: Pt[]): boolean {
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0) return false;
  }
  return true;
}
