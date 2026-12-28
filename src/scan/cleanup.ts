import { QR, PX_PER_MM, TEX_RECT } from '../shared/template';
import type { LoadedTemplate } from '../shared/loadTemplate';
import { finishTexture, hexToRgb } from '../shared/textureOps';
import type { RGBA } from './image';

const CELL = 32;

/** Paper color per grid cell, from blank page around the drawings, smoothly carried across them. */
function paperWhite(img: RGBA, map: Uint8Array): { grid: Float32Array; cols: number; rows: number } {
  const { width: W, height: H, data: d } = img;
  const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
  const samples: { u: number; v: number; k: number; c: number[]; ok: boolean }[] = [];
  const qx0 = (QR.x - TEX_RECT.x - 2) * PX_PER_MM, qx1 = qx0 + (QR.size + 4) * PX_PER_MM, qy1 = (QR.y + QR.size + 2 - TEX_RECT.y) * PX_PER_MM;
  const GAP = 12;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const px: number[][] = [];
    for (let y = r * CELL + 2; y < Math.min(H, (r + 1) * CELL); y += 4) for (let x = c * CELL + 2; x < Math.min(W, (c + 1) * CELL); x += 4) {
      if (x > qx0 && x < qx1 && y < qy1) continue;
      const i = y * W + x;
      if (map[i] || map[i - GAP] || map[i + GAP] || (y >= GAP && map[i - GAP * W]) || (y < H - GAP && map[i + GAP * W])) continue;
      px.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
    }
    if (px.length < 8) continue;
    px.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
    const top = px.slice(Math.floor(px.length * 0.6), Math.max(Math.floor(px.length * 0.95), Math.floor(px.length * 0.6) + 1));
    const m = [0, 1, 2].map((k) => Math.max(8, top.reduce((s, p) => s + p[k], 0) / top.length));
    samples.push({ u: (c + 0.5) / cols - 0.5, v: (r + 0.5) / rows - 0.5, k: r * cols + c, c: m, ok: true });
  }
  const basis = (u: number, v: number) => [1, u, v, u * u, u * v, v * v];
  let fit: number[][] = [];
  // Scribbles outside the lines are darker or tinted: drop cells well off the smooth fit, and refit.
  for (let pass = 0; pass < 5; pass++) {
    const use = samples.filter((s) => s.ok);
    fit = [0, 1, 2].map((ch) => lsq(use.map((s) => basis(s.u, s.v)), use.map((s) => Math.log(s.c[ch]))));
    const lim = [0.5, 0.35, 0.25, 0.2, 0.2][pass];
    for (const s of samples) {
      const e = [0, 1, 2].map((ch) => Math.log(s.c[ch]) - dot(fit[ch], basis(s.u, s.v)));
      const tint = Math.max(...e) - Math.min(...e);
      s.ok = Math.min(...e) > -lim && tint < Math.max(0.09, lim * 0.4);
    }
    if (samples.filter((s) => s.ok).length < 12) { samples.forEach((s) => { s.ok = true; }); break; }
  }
  // Local detail (shadow edges) on top of the smooth fit: Gaussian-weighted residuals.
  const grid = new Float32Array(cols * rows * 3);
  const good = samples.filter((s) => s.ok).map((s) => ({ c: s.k % cols, r: (s.k / cols) | 0, e: [0, 1, 2].map((ch) => Math.log(s.c[ch]) - dot(fit[ch], basis(s.u, s.v))) }));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let sw = 0.02; const e = [0, 0, 0];
    for (const g of good) {
      const d2 = (g.c - c) ** 2 + (g.r - r) ** 2;
      const w = Math.exp(-d2 / 6) + 0.02 * Math.exp(-d2 / 60);
      sw += w; e[0] += w * g.e[0]; e[1] += w * g.e[1]; e[2] += w * g.e[2];
    }
    const b = basis((c + 0.5) / cols - 0.5, (r + 0.5) / rows - 0.5);
    for (let ch = 0; ch < 3; ch++) grid[(r * cols + c) * 3 + ch] = Math.min(400, Math.exp(dot(fit[ch], b) + e[ch] / sw));
  }
  return { grid, cols, rows };
}

const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

function lsq(a: number[][], b: number[]): number[] {
  const n = a[0]?.length ?? 6, m = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  a.forEach((row, k) => { for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) m[i][j] += row[i] * row[j]; m[i][n] += row[i] * b[k]; } });
  for (let i = 0; i < n; i++) m[i][i] += 1e-3 * a.length + 1e-6;
  for (let i = 0; i < n; i++) for (let r = 0; r < n; r++) {
    if (r === i) continue;
    const f = m[r][i] / m[i][i];
    for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c];
  }
  return m.map((row, i) => row[n] / row[i]);
}

const SATURATION = 1.15;
const BLACK = 0.05;

/** Turns the straightened photo into the model texture. Works in place and returns the image. */
export function cleanTexture(img: RGBA, loaded: LoadedTemplate): RGBA {
  const { width: W, height: H, data: d } = img;
  const { grid, cols, rows } = paperWhite(img, loaded.regionMap);
  const white = [0, 0, 0];
  for (let y = 0; y < H; y++) {
    const gy = Math.min(rows - 1.001, Math.max(0, y / CELL - 0.5)), r0 = gy | 0, fy = gy - r0;
    for (let x = 0; x < W; x++) {
      const gx = Math.min(cols - 1.001, Math.max(0, x / CELL - 0.5)), c0 = gx | 0, fx = gx - c0;
      const a = (r0 * cols + c0) * 3, b = a + cols * 3, i = (y * W + x) * 4;
      let lum = 0;
      for (let ch = 0; ch < 3; ch++) {
        const wv = (grid[a + ch] * (1 - fx) + grid[a + 3 + ch] * fx) * (1 - fy) + (grid[b + ch] * (1 - fx) + grid[b + 3 + ch] * fx) * fy;
        white[ch] = Math.max(0, (d[i + ch] / (wv * 0.98) - BLACK) / (1 - BLACK));
        lum += white[ch] * [0.3, 0.59, 0.11][ch];
      }
      for (let ch = 0; ch < 3; ch++) d[i + ch] = 255 * (lum + (white[ch] - lum) * SATURATION);
      d[i + 3] = 255;
    }
  }
  paintFixed(img, loaded);
  finishTexture(img, loaded);
  return img;
}

/** Tires, pupils and blades keep their own color no matter what was drawn on them. */
function paintFixed(img: RGBA, { template, regionMap }: LoadedTemplate): void {
  const lut: (number[] | undefined)[] = [];
  for (const r of template.regions) if (r.fixed && r.panel !== 'all') lut[r.id] = hexToRgb(r.color);
  for (let i = 0; i < regionMap.length; i++) {
    const c = lut[regionMap[i]];
    if (c) { img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; }
  }
}
