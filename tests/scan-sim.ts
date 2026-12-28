/** Simulated photographs of a sheet, with known ground truth. Runs in node and in the browser. */
import { PAGE } from '../src/shared/template';
import { apply, solveHomography, type Mat3 } from '../src/scan/homography';
import { makeImage, type RGBA } from '../src/scan/image';

export interface PhotoOptions {
  width?: number; height?: number;
  /** clockwise page rotation in degrees */
  rotate?: number;
  /** 0 = straight above, ~0.25 = strongly tilted */
  tilt?: number;
  /** page long side as a share of the photo's fitting size */
  fill?: number;
  blur?: number; noise?: number; shadow?: number; cast?: [number, number, number];
  /** covers a page corner (0 TL, 1 TR, 2 BR, 3 BL) with a hand-colored blob */
  coverCorner?: number;
}

export function rng(seed: number): () => number {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function photograph(page: RGBA, o: PhotoOptions = {}): { photo: RGBA; truth: Mat3 } {
  const W = o.width ?? 1920, H = o.height ?? 1440, tilt = o.tilt ?? 0.12, rot = ((o.rotate ?? 0) * Math.PI) / 180;
  const co = Math.cos(rot), si = Math.sin(rot);
  const bw = Math.abs(co) * PAGE.w + Math.abs(si) * PAGE.h, bh = Math.abs(si) * PAGE.w + Math.abs(co) * PAGE.h;
  const s = Math.min(W / bw, H / bh) * (o.fill ?? 0.9);
  const mm = [{ x: 0, y: 0 }, { x: PAGE.w, y: 0 }, { x: PAGE.w, y: PAGE.h }, { x: 0, y: PAGE.h }];
  const quad = mm.map((p) => {
    const x = p.x - PAGE.w / 2, y = p.y - PAGE.h / 2;
    let X = (x * co - y * si) * s, Y = (x * si + y * co) * s;
    const k = 1 / (1 + tilt * (0.8 * (-Y / H) + 0.35 * (X / W)) * 2); // farther toward the top right
    X *= k; Y *= k;
    return { x: W / 2 + X, y: H / 2 + Y };
  });
  const truth = solveHomography(mm, quad)!, inv = solveHomography(quad, mm)!;
  const ppmm = page.width / PAGE.w, rand = rng(7), cast = o.cast ?? [1, 0.94, 0.8], shade = o.shadow ?? 0.35;
  const f = new Float32Array(W * H * 3), N = 2;
  const cover = o.coverCorner === undefined ? null : [{ x: 14, y: 14 }, { x: 265.4, y: 14 }, { x: 265.4, y: 201.9 }, { x: 14, y: 201.9 }][o.coverCorner];
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 3) {
    const c = [0, 0, 0];
    for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
      const p = apply(inv, x + (u + 0.5) / N, y + (v + 0.5) / N);
      if (p.x < 0 || p.y < 0 || p.x >= PAGE.w || p.y >= PAGE.h) {
        const g = 12 * Math.sin(p.y * 0.5 + 2 * Math.sin(p.x * 0.02)); // wood table
        c[0] += 150 + g; c[1] += 104 + g; c[2] += 66 + g;
      } else if (cover && Math.hypot(p.x - cover.x, p.y - cover.y) < 16) { c[0] += 214; c[1] += 160; c[2] += 130; } else {
        const k = (Math.floor(p.y * ppmm) * page.width + Math.floor(p.x * ppmm)) * 4;
        c[0] += page.data[k]; c[1] += page.data[k + 1]; c[2] += page.data[k + 2];
      }
    }
    // Falloff across the frame plus the soft edge of someone's shadow.
    const edge = 1 / (1 + Math.exp(-((x * 0.8 + y) - (W * 0.8 + H) * 0.62) / (W * 0.03)));
    const light = (0.92 - 0.22 * (x / W) ** 2) * (1 - shade * edge);
    for (let ch = 0; ch < 3; ch++) f[i + ch] = (c[ch] / (N * N)) * light * cast[ch];
  }
  const sigma = o.blur ?? 0.8, photo = makeImage(W, H);
  if (sigma > 0) gaussian(f, W, H, sigma);
  for (let i = 0; i < W * H; i++) {
    for (let ch = 0; ch < 3; ch++) {
      const n = (rand() + rand() + rand() - 1.5) * 2 * (o.noise ?? 4);
      photo.data[i * 4 + ch] = f[i * 3 + ch] + n;
    }
    photo.data[i * 4 + 3] = 255;
  }
  return { photo, truth };
}

function gaussian(f: Float32Array, W: number, H: number, sigma: number): void {
  const r = Math.ceil(sigma * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b, 0), tmp = new Float32Array(f.length);
  for (const [a, b, dx, dy] of [[f, tmp, 1, 0], [tmp, f, 0, 1]] as const) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let ch = 0; ch < 3; ch++) {
      let s = 0;
      for (let j = -r; j <= r; j++) {
        const X = Math.min(W - 1, Math.max(0, x + j * dx)), Y = Math.min(H - 1, Math.max(0, y + j * dy));
        s += a[(Y * W + X) * 3 + ch] * k[j + r];
      }
      b[(y * W + x) * 3 + ch] = s / sum;
    }
  }
}
