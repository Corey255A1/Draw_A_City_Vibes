import type { LoadedTemplate } from './loadTemplate';

interface RGBA { data: Uint8ClampedArray; width: number; height: number }

interface Sum { n: number; s: number[] }

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const LINE_PX = 6;  // stay this far from region borders, where the printed lines are
const FILL_PX = 24; // how far colors spread past the silhouettes

/** Spreads colors outward from the silhouettes and paints the per-region average swatches. */
export function finishTexture(img: RGBA, { template, regionMap: map }: LoadedTemplate): void {
  const { width: W, height: H, data: d } = img;
  fillOutside(d, map, W, H);

  /** light = blank paper or pale color, vivid = clearly colored, gray = black/gray crayon or printed lines, edge = next to a border */
  interface Acc { light: Sum; vivid: Sum; gray: Sum; edge: Sum }
  const zero = (): Sum => ({ n: 0, s: [0, 0, 0] });
  const fresh = (): Acc => ({ light: zero(), vivid: zero(), gray: zero(), edge: zero() });
  const add = (t: Sum, r: number, g: number, b: number) => { t.n++; t.s[0] += r; t.s[1] += g; t.s[2] += b; };
  const acc: Acc[] = [];
  for (let y = LINE_PX; y < H - LINE_PX; y++) for (let x = LINE_PX; x < W - LINE_PX; x++) {
    const i = y * W + x, id = map[i];
    if (!id) continue;
    const a = (acc[id] ??= fresh()), r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (map[i - LINE_PX] !== id || map[i + LINE_PX] !== id || map[i - LINE_PX * W] !== id || map[i + LINE_PX * W] !== id) {
      if (hi > 110) add(a.edge, r, g, b); // only used when a region is too thin
      continue;
    }
    add(hi - lo > 38 ? a.vivid : hi < 190 ? a.gray : a.light, r, g, b);
  }
  const mean = (list: (Acc | undefined)[]): number[] => {
    const t = fresh();
    for (const a of list) if (a) for (const k of ['light', 'vivid', 'gray', 'edge'] as const) { t[k].n += a[k].n; a[k].s.forEach((v, c) => { t[k].s[c] += v; }); }
    const n = t.light.n + t.vivid.n + t.gray.n, avg = (q: Sum) => q.s.map((v) => v / q.n);
    if (n < 20) return t.edge.n ? avg(t.edge) : [255, 255, 255];
    if (t.vivid.n > n * 0.12) return avg(t.vivid);
    // Gray only counts when it dominates; otherwise it is mostly printed lines inside the region.
    return t.gray.n > n * 0.5 || !t.light.n ? avg(t.gray) : avg(t.light);
  };
  for (const r of template.regions) {
    const c = r.fixed ? hexToRgb(r.color)
      : r.panel === 'all' ? mean(template.regions.filter((q) => q.name === r.name && q.panel !== 'all').map((q) => acc[q.id]))
      : mean([acc[r.id]]);
    const [sx, sy, sw, sh] = r.swatch;
    for (let y = sy; y < sy + sh; y++) for (let x = sx; x < sx + sw; x++) {
      const i = (y * W + x) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
  }
}

/** Two-pass nearest-source sweep, limited to FILL_PX so the rest of the page stays as scanned. */
function fillOutside(d: Uint8ClampedArray, map: Uint8Array, W: number, H: number): void {
  const src = new Int32Array(W * H).fill(-1);
  for (let i = 0; i < src.length; i++) if (map[i]) src[i] = i;
  const dist = (i: number, x: number, y: number) => { const s = src[i]; if (s < 0) return Infinity; const dx = (s % W) - x, dy = ((s / W) | 0) - y; return dx * dx + dy * dy; };
  const sweep = (from: number, to: number, step: number) => {
    for (let y = from; y !== to; y += step) for (let k = 0; k < W; k++) {
      const x = step > 0 ? k : W - 1 - k, i = y * W + x;
      if (map[i]) continue;
      let best = dist(i, x, y);
      const tryN = (nx: number, ny: number) => {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
        const j = ny * W + nx, q = dist(j, x, y);
        if (q < best && q <= FILL_PX * FILL_PX) { best = q; src[i] = src[j]; }
      };
      tryN(x - step, y); tryN(x, y - step); tryN(x - step, y - step); tryN(x + step, y - step);
    }
    // same rows, other direction
    for (let y = from; y !== to; y += step) for (let k = 0; k < W - 1; k++) {
      const x = step > 0 ? W - 2 - k : k + 1, i = y * W + x;
      if (map[i]) continue;
      const j = i + step, q = dist(j, x, y);
      if (q < dist(i, x, y) && q <= FILL_PX * FILL_PX) src[i] = src[j];
    }
  };
  sweep(0, H, 1);
  sweep(H - 1, -1, -1);
  for (let i = 0; i < src.length; i++) if (!map[i] && src[i] >= 0) {
    const s = src[i] * 4, o = i * 4;
    d[o] = d[s]; d[o + 1] = d[s + 1]; d[o + 2] = d[s + 2]; d[o + 3] = 255;
  }
}
