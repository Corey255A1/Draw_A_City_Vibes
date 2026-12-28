import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';
import { beforeAll, describe, expect, it } from 'vitest';
import { colorizeRegions } from '../src/shared/demoTexture';
import type { LoadedTemplate } from '../src/shared/loadTemplate';
import { MARKER, MARKERS, PAGE, PX_PER_MM, QR, TEX_RECT, parseQrPayload, qrPayload } from '../src/shared/template';
import { hexToRgb } from '../src/shared/textureOps';
import { VEHICLE_IDS, type VehicleId } from '../src/shared/types';
import { cleanTexture, detectSheet, rectify, scanImage, type RGBA } from '../src/scan';
import { apply, scaleAt, solveHomography } from '../src/scan/homography';
import { configureQr } from '../src/scan/qr';
import { photograph, type PhotoOptions } from './scan-sim';

const dir = 'public/assets/sheets';
const ready = VEHICLE_IDS.filter((v) => existsSync(`${dir}/${v}.json`) && existsSync(`${dir}/${v}_regions.png`) && existsSync(`${dir}/${v}_lines.png`));

const gray = (file: string) => { const p = PNG.sync.read(readFileSync(file)); const g = new Uint8Array(p.width * p.height); for (let i = 0; i < g.length; i++) g[i] = p.data[i * 4]; return { g, w: p.width, h: p.height }; };
const cache = new Map<VehicleId, LoadedTemplate & { lines: ReturnType<typeof gray> }>();
function loadFile(id: VehicleId) {
  let l = cache.get(id);
  if (!l) {
    l = { template: JSON.parse(readFileSync(`${dir}/${id}.json`, 'utf8')), regionMap: gray(`${dir}/${id}_regions.png`).g, lines: gray(`${dir}/${id}_lines.png`) };
    cache.set(id, l);
  }
  return l;
}

/** The printed and colored page as pixels, without a canvas. */
function page(id: VehicleId, opts: { palette?: Record<string, string>; version?: number; qr?: boolean } = {}): RGBA {
  const l = loadFile(id), art = colorizeRegions(l, opts.palette), s = 10;
  const W = Math.round(PAGE.w * s), H = Math.round(PAGE.h * s), out: RGBA = { data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H };
  const qr = QRCode.create([{ data: qrPayload(id, opts.version ?? l.template.version), mode: 'alphanumeric' }], { errorCorrectionLevel: 'Q', version: 1 });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const mx = (x + 0.5) / s, my = (y + 0.5) / s, i = (y * W + x) * 4;
    const tx = (mx - TEX_RECT.x) * PX_PER_MM, ty = (my - TEX_RECT.y) * PX_PER_MM;
    if (tx >= 0 && ty >= 0 && tx < art.width && ty < art.height) {
      const k = ((ty | 0) * art.width + (tx | 0)) * 4, lx = Math.min(l.lines.w - 1, ((tx / art.width) * l.lines.w) | 0), ly = Math.min(l.lines.h - 1, ((ty / art.height) * l.lines.h) | 0);
      const line = l.lines.g[ly * l.lines.w + lx] / 255;
      for (let c = 0; c < 3; c++) out.data[i + c] = art.data[k + c] * line;
    }
    let v = -1;
    const q = QR.size / 21, a = Math.floor((mx - QR.x) / q), b = Math.floor((my - QR.y) / q);
    if (opts.qr !== false && a >= 0 && b >= 0 && a < 21 && b < 21) v = qr.modules.get(b, a) ? 0 : 255;
    for (const m of MARKERS) { const d = Math.hypot(mx - m.x, my - m.y); if (d < MARKER.outer) v = d < MARKER.dot || d > MARKER.ring ? 0 : 255; }
    if (v >= 0) out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
  }
  return out;
}

/** Worst corner-marker error and worst error over the whole drawing area, in texture pixels. */
async function alignment(photo: RGBA, truth: number[]) {
  const d = await detectSheet(photo);
  if (!d.ok) throw new Error(`${d.reason}: ${d.message}`);
  const err = (x: number, y: number, p: { x: number; y: number }) => { const t = apply(truth, x, y); return (Math.hypot(p.x - t.x, p.y - t.y) / scaleAt(truth, x, y)) * PX_PER_MM; };
  const markers = Math.max(...MARKERS.map((m, i) => err(m.x, m.y, d.markers[i])));
  let everywhere = 0;
  for (let x = 20; x < 262; x += 15) for (let y = 20; y < 200; y += 15) everywhere = Math.max(everywhere, err(x, y, apply(d.h, x, y)));
  return { d, markers, everywhere };
}

function colorError(tex: RGBA, l: LoadedTemplate, palette: Record<string, string> = {}) {
  let worst = 0, where = '';
  const W = tex.width, map = l.regionMap;
  for (const r of l.template.regions) {
    if (r.panel === 'all') continue;
    const v3: number[][] = [[], [], []]; // medians, because printed lines may cross a region
    for (let i = 8 * W + 8; i < map.length - 8 * W - 8; i++) {
      if (map[i] !== r.id || map[i - 8] !== r.id || map[i + 8] !== r.id || map[i - 8 * W] !== r.id || map[i + 8 * W] !== r.id) continue;
      for (let c = 0; c < 3; c++) v3[c].push(tex.data[i * 4 + c]);
    }
    if (v3[0].length < 60) continue;
    const s = v3.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);
    const want = hexToRgb(r.fixed ? r.color : palette[r.name] ?? r.color);
    const [sx, sy] = r.swatch, k = ((sy + 8) * W + sx + 8) * 4;
    const e = Math.max(...want.flatMap((v, c) => [Math.abs(v - s[c]), Math.abs(v - tex.data[k + c])]));
    if (e > worst) { worst = e; where = `${r.name}@${r.panel}`; }
  }
  return { worst, where };
}

beforeAll(() => {
  const wasm = readFileSync(createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm'));
  configureQr({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
});

describe('page geometry', () => {
  it('solves a homography exactly from four points and least-squares from more', () => {
    const from = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }, { x: 4, y: 3 }];
    const h = [1.2, 0.1, 30, -0.2, 1.4, 12, 0.004, 0.002, 1];
    for (const n of [4, 5]) solveHomography(from.slice(0, n), from.slice(0, n).map((p) => apply(h, p.x, p.y)))!.forEach((v, i) => expect(v).toBeCloseTo(h[i], 6));
    const line = [0, 1, 2, 3].map((x) => ({ x, y: x }));
    expect(solveHomography(line, line)).toBeNull();
  });
  it('round-trips the QR payload and rejects foreign codes', () => {
    for (const v of VEHICLE_IDS) expect(parseQrPayload(qrPayload(v, 3))).toEqual({ vehicle: v, version: 3 });
    for (const t of ['https://example.com', 'CC1:SPACESHIP:1', 'CC1:CAR:', 'CC2:CAR:1']) expect(parseQrPayload(t)).toBeNull();
  });
});

describe.each(ready)('scan %s', (id) => {
  it.each<[string, PhotoOptions]>([
    ['upright', {}], ['turned 90', { rotate: 90 }], ['turned 180', { rotate: 180 }], ['turned 270', { rotate: 270 }],
    ['skewed 20 deg, strong tilt', { rotate: 20, tilt: 0.25 }],
    ['phone portrait 12 MP', { width: 3024, height: 4032, rotate: 3, blur: 1.5, noise: 7 }],
    ['720p webcam', { width: 1280, height: 720, blur: 0.7, noise: 6 }],
  ])('aligns and keeps colors: %s', async (label, o) => {
    const l = loadFile(id), { photo, truth } = photograph(page(id), o);
    const { d, markers, everywhere } = await alignment(photo, truth);
    expect(d.vehicle).toBe(id);
    const { worst, where } = colorError(cleanTexture(rectify(photo, d.h), l), l);
    console.log(`${id} | ${label}: markers ${markers.toFixed(2)} px, page ${everywhere.toFixed(2)} px, color ${worst.toFixed(0)}/255 (${where}), sharp ${d.sharpness.toFixed(2)}`);
    expect(markers).toBeLessThan(2);
    expect(everywhere).toBeLessThan(3);
    expect(worst).toBeLessThan(45);
  }, 60_000);

  it('names the covered corner', async () => {
    for (const [i, m] of MARKERS.entries()) {
      const r = await detectSheet(photograph(page(id), { coverCorner: i }).photo);
      expect(r).toMatchObject({ ok: false, reason: 'missing-corners', missing: [m.name] });
      expect((r as { message: string }).message).toContain(`${m.name} corner`);
    }
  }, 60_000);
});

describe.runIf(ready.length)('scan failures', () => {
  const id = ready[0];
  it('reports no code and an outdated sheet', async () => {
    expect(await scanImage(photograph(page(id, { qr: false })).photo)).toMatchObject({ ok: false, reason: 'no-qr' });
    expect(await scanImage(photograph(page(id, { version: 999 })).photo, async (v) => loadFile(v))).toMatchObject({ ok: false, reason: 'old-sheet' });
  }, 60_000);
  it('leaves an uncolored sheet white', async () => {
    const l = loadFile(id), palette = Object.fromEntries(l.template.regions.map((r) => [r.name, '#ffffff']));
    const r = await scanImage(photograph(page(id, { palette })).photo, async () => l);
    if (!r.ok) throw new Error(r.message);
    expect(colorError(r.texture, l, palette).worst).toBeLessThan(20);
  }, 60_000);
});
