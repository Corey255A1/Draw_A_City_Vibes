import { MARKER } from '../shared/template';
import type { Pt } from './homography';
import type { RGBA } from './image';

export interface Bullseye extends Pt { /** outer radius in image px */ r: number }

export function toGray(img: RGBA): Uint8Array {
  const n = img.width * img.height, g = new Uint8Array(n), d = img.data;
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  return g;
}

/** 1 where a pixel is clearly darker than its (2r+1)-square neighbourhood. */
function darkMask(g: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g[y * w + x];
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
    }
  }
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r) * (w + 1), y1 = Math.min(h, y + r + 1) * (w + 1);
    const rows = (y1 - y0) / (w + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const mean = (sums[y1 + x1] - sums[y0 + x1] - sums[y1 + x0] + sums[y0 + x0]) / (rows * (x1 - x0));
      if (g[y * w + x] < mean * 0.78 - 4) m[y * w + x] = 1;
    }
  }
  return m;
}

interface Blob { n: number; sx: number; sy: number; x0: number; x1: number; y0: number; y1: number }

function blobs(m: Uint8Array, w: number, h: number): Blob[] {
  const label = new Int32Array(w * h);
  const parent: number[] = [0];
  const find = (a: number) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!m[i]) continue;
    const up = y ? label[i - w] : 0, left = x ? label[i - 1] : 0;
    if (up && left) {
      const a = find(up), b = find(left);
      label[i] = Math.min(a, b);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    } else if (up || left) label[i] = up || left;
    else { parent.push(parent.length); label[i] = parent.length - 1; }
  }
  const out = new Map<number, Blob>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = label[y * w + x];
    if (!l) continue;
    const k = find(l);
    let b = out.get(k);
    if (!b) out.set(k, (b = { n: 0, sx: 0, sy: 0, x0: x, x1: x, y0: y, y1: y }));
    b.n++; b.sx += x; b.sy += y;
    if (x < b.x0) b.x0 = x;
    if (x > b.x1) b.x1 = x;
    if (y > b.y1) b.y1 = y;
  }
  return [...out.values()];
}

/** Darkness-weighted centroid of the whole target: sub-pixel, and the white ring cancels out by symmetry. */
function refine(g: Uint8Array, w: number, h: number, b: Blob): Pt {
  const pad = Math.max(2, Math.round((b.x1 - b.x0) * 0.15));
  const x0 = Math.max(0, b.x0 - pad), x1 = Math.min(w - 1, b.x1 + pad), y0 = Math.max(0, b.y0 - pad), y1 = Math.min(h - 1, b.y1 + pad);
  // White level as a plane through the four window corners, so a shadow edge does not pull the center.
  const c = (x: number, y: number) => {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = x + i, yy = y + j;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += g[yy * w + xx]; n++; }
    }
    return s / n;
  };
  const tl = c(x0, y0), tr = c(x1, y0), bl = c(x0, y1), br = c(x1, y1);
  let sw = 0, sx = 0, sy = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const u = (x - x0) / (x1 - x0), v = (y - y0) / (y1 - y0);
    const white = (tl * (1 - u) + tr * u) * (1 - v) + (bl * (1 - u) + br * u) * v;
    const d = 1 - g[y * w + x] / Math.max(1, white);
    if (d < 0.2) continue;
    sw += d; sx += d * x; sy += d * y;
  }
  return { x: sx / sw + 0.5, y: sy / sw + 0.5 };
}

/** Finds disc + white ring + dot targets anywhere in the image. pxPerMm is the approximate page scale. */
export function findBullseyes(g: Uint8Array, w: number, h: number, pxPerMm: number): Bullseye[] {
  const all = blobs(darkMask(g, w, h, Math.max(6, Math.round(9 * pxPerMm))), w, h);
  const R = MARKER.outer * pxPerMm;
  const round = (b: Blob, lo: number, hi: number) => {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    return bw >= lo && bh >= lo && bw <= hi && bh <= hi && bw / bh < 2.4 && bh / bw < 2.4;
  };
  const rings = all.filter((b) => round(b, R * 0.8, R * 5));
  const dots = all.filter((b) => b.n >= 3 && round(b, 2, R * 2));
  const out: Bullseye[] = [];
  for (const o of rings) {
    const bw = o.x1 - o.x0 + 1, bh = o.y1 - o.y0 + 1;
    const fill = o.n / (bw * bh);
    if (fill < 0.25 || fill > 0.66) continue; // annulus is 0.46 of its box
    const cx = o.sx / o.n, cy = o.sy / o.n;
    if (Math.abs(cx - (o.x0 + o.x1) / 2) > bw * 0.1 || Math.abs(cy - (o.y0 + o.y1) / 2) > bh * 0.1) continue;
    const dot = dots.find((d) => d !== o && d.x0 > o.x0 && d.x1 < o.x1 && d.y0 > o.y0 && d.y1 < o.y1
      && Math.abs(d.sx / d.n - cx) < bw * 0.1 && Math.abs(d.sy / d.n - cy) < bh * 0.1
      && d.n / o.n > 0.04 && d.n / o.n < 0.4);
    if (!dot) continue;
    out.push({ ...refine(g, w, h, o), r: Math.sqrt(bw * bh) / 2 });
  }
  return out;
}
