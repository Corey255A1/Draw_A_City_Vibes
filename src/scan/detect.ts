import { MARKER, MARKERS, PAGE, QR, parseQrPayload } from '../shared/template';
import type { VehicleId } from '../shared/types';
import { findBullseyes, toGray, type Bullseye } from './bullseye';
import { apply, isPageQuad, scaleAt, solveHomography, type Mat3, type Pt } from './homography';
import type { RGBA } from './image';
import { readQrs } from './qr';

export type ScanFailure = {
  ok: false;
  reason: 'no-qr' | 'wrong-qr' | 'missing-corners' | 'bad-shape' | 'old-sheet';
  message: string;
  missing?: string[];
  /** Best guess of the page outline, when the QR was readable. */
  outline?: Pt[];
};

export interface Detection {
  ok: true;
  vehicle: VehicleId;
  version: number;
  /** page mm -> image px */
  h: Mat3;
  /** TL, TR, BR, BL marker centers, image px */
  markers: Pt[];
  outline: Pt[];
  /** 0 (blurry) .. 1 (crisp) */
  sharpness: number;
}

const QR_MM: Pt[] = [
  { x: QR.x, y: QR.y }, { x: QR.x + QR.size, y: QR.y },
  { x: QR.x + QR.size, y: QR.y + QR.size }, { x: QR.x, y: QR.y + QR.size },
];

const outlineOf = (h: Mat3): Pt[] =>
  [[0, 0], [PAGE.w, 0], [PAGE.w, PAGE.h], [0, PAGE.h]].map(([x, y]) => apply(h, x, y));

export async function detectSheet(img: RGBA): Promise<Detection | ScanFailure> {
  const hits = await readQrs(img);
  const hit = hits.find((q) => parseQrPayload(q.text));
  if (!hit) {
    return hits.length
      ? { ok: false, reason: 'wrong-qr', message: 'That code is not from a Coloring City sheet.' }
      : { ok: false, reason: 'no-qr', message: 'I can\'t see the square code yet. Fit the whole page in the picture.' };
  }
  const id = parseQrPayload(hit.text)!;
  const badShape: ScanFailure = { ok: false, reason: 'bad-shape', message: 'The page looks bent or tilted. Lay it flat and hold the camera above it.' };
  const rough = solveHomography(QR_MM, hit.corners);
  if (!rough || !isPageQuad(hit.corners)) return badShape;

  const g = toGray(img);
  const pxPerMm = scaleAt(rough, QR.x + QR.size / 2, QR.y + QR.size / 2);
  const match = matchCorners(rough, hit.corners, findBullseyes(g, img.width, img.height, pxPerMm), pxPerMm);
  let h: Mat3 | null = match.h;
  const missing = new Set([0, 1, 2, 3].filter((i) => !match.found[i]));
  if (missing.size) {
    const names = [...missing].map((i) => MARKERS[i].name);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} corners` : `${names[0]} corner`;
    return { ok: false, reason: 'missing-corners', message: `I can't see the ${list}. Make sure all four circles show.`, missing: names, outline: outlineOf(h) };
  }
  const markers = match.found as Pt[];
  h = solveHomography(MARKERS.map(({ x, y }) => ({ x, y })), markers);
  if (!h || !isPageQuad(markers)) return badShape;
  // The code must sit where the four corners say it is; otherwise a corner was mismatched or the page is folded.
  const off = Math.max(...QR_MM.map((q, i) => { const p = apply(h!, q.x, q.y); return Math.hypot(p.x - hit.corners[i].x, p.y - hit.corners[i].y); }));
  if (off > 5 * pxPerMm) return { ...badShape, outline: outlineOf(h) };
  return { ok: true, ...id, h, markers, outline: outlineOf(h), sharpness: sharpness(g, img.width, img.height, h) };
}

/**
 * Assigns targets to page corners. The QR is too small to extrapolate positions across the page,
 * but it does give each corner's direction; among the assignments that fit those directions, the
 * right one is the one that puts the QR back where it was seen.
 */
function matchCorners(rough: Mat3, qr: Pt[], targets: Bullseye[], pxPerMm: number): { h: Mat3; found: (Pt | null)[] } {
  const center = apply(rough, QR.x + QR.size / 2, QR.y + QR.size / 2);
  const ex = apply(rough, QR.x + QR.size / 2 + 1, QR.y + QR.size / 2), ey = apply(rough, QR.x + QR.size / 2, QR.y + QR.size / 2 + 1);
  const options = MARKERS.map((m) => {
    const dx = m.x - QR.x - QR.size / 2, dy = m.y - QR.y - QR.size / 2;
    const vx = (ex.x - center.x) * dx + (ey.x - center.x) * dy, vy = (ex.y - center.y) * dx + (ey.y - center.y) * dy, far = Math.hypot(vx, vy);
    const list = targets.filter((t) => {
      const ux = t.x - center.x, uy = t.y - center.y, d = Math.hypot(ux, uy), size = t.r / (MARKER.outer * pxPerMm);
      // The QR's own finder squares look like targets too, but sit much closer in.
      return d > far * 0.45 && d < far * 2 && (ux * vx + uy * vy) / (d * far) > 0.8 && size > 0.4 && size < 2.2;
    });
    return list.slice(0, 5) as (Bullseye | null)[];
  });
  let best = { h: rough, found: [null, null, null, null] as (Pt | null)[], n: 0, err: Infinity };
  const pick: (Bullseye | null)[] = [];
  const visit = (i: number) => {
    if (i < 4) {
      for (const t of [...options[i], null]) {
        if (t && pick.slice(0, i).includes(t)) continue;
        pick[i] = t;
        visit(i + 1);
      }
      return;
    }
    const n = pick.filter(Boolean).length;
    if (!n || n < best.n) return;
    const from = [...QR_MM], to = [...qr], weights = [1, 1, 1, 1];
    pick.forEach((t, k) => { if (t) { from.push({ x: MARKERS[k].x, y: MARKERS[k].y }); to.push({ x: t.x, y: t.y }); weights.push(30); } });
    const h = solveHomography(from, to, weights);
    if (!h || !isPageQuad(MARKERS.map((m) => apply(h, m.x, m.y)))) return;
    const err = Math.max(...from.map((p, k) => { const q = apply(h, p.x, p.y); return Math.hypot(q.x - to[k].x, q.y - to[k].y); })) / pxPerMm;
    if (err < 6 && (n > best.n || err < best.err)) best = { h, found: pick.map((t) => t && { x: t.x, y: t.y }), n, err };
  };
  visit(0);
  return best;
}

/** Share of QR pixels that are clearly black or clearly white, relative to what crisp modules would give. */
function sharpness(g: Uint8Array, w: number, h: number, hm: Mat3): number {
  const vals: number[] = [], N = 84;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const p = apply(hm, QR.x + ((i + 0.5) / N) * QR.size, QR.y + ((j + 0.5) / N) * QR.size);
    const x = Math.floor(p.x), y = Math.floor(p.y);
    if (x >= 0 && y >= 0 && x < w && y < h) vals.push(g[y * w + x]);
  }
  if (vals.length < 100) return 0;
  const s = [...vals].sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.05)], hi = s[Math.floor(s.length * 0.95)];
  if (hi - lo < 30) return 0;
  let mid = 0;
  for (const v of vals) { const t = (v - lo) / (hi - lo); if (t > 0.25 && t < 0.75) mid++; }
  return Math.max(0, 1 - (mid / vals.length) * 1.6);
}
