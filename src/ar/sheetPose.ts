/** Where a scanned sheet is in the room, from its four corner circles and the AR camera. */
import { apply, solveHomography, type Pt } from '../scan/homography';
import { MARKERS, PAGE } from '../shared/template';
import type { V3 } from './placement';

export interface SheetSpot {
  /** Middle of the page, base space metres. */
  centre: V3;
  /** Unit vector along the page, left to right. */
  right: V3;
  /** Unit vector out of the printed side. */
  normal: V3;
  /** Page width, metres. */
  width: number;
}

/**
 * @param markers TL, TR, BR, BL corner circle centres in image pixels, y down
 * @param size    size of that image; it must cover exactly the camera's view
 * @param proj    the view's projection matrix (column major, as WebXR gives it)
 * @param view    the view's transform matrix: camera to base space (column major)
 */
export function sheetPose(markers: Pt[], size: { width: number; height: number }, proj: ArrayLike<number>, view: ArrayLike<number>): SheetSpot | null {
  const h = solveHomography(MARKERS.map(({ x, y }) => ({ x, y })), markers);
  if (!h || !apply(h, 0, 0)) return null;
  const { width: W, height: H } = size;
  const fx = (proj[0] * W) / 2, fy = (proj[5] * H) / 2, cx = ((1 - proj[8]) * W) / 2, cy = ((1 + proj[9]) * H) / 2;
  // Columns of K^-1 H are the page's x axis, y axis and origin, up to one common factor.
  const col = (i: number): number[] => [(h[i] - cx * h[i + 6]) / fx, (h[i + 3] - cy * h[i + 6]) / fy, h[i + 6]];
  const a = col(0), b = col(1), o = col(2);
  const len = (v: number[]) => Math.hypot(v[0], v[1], v[2]), dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const k = (o[2] < 0 ? -2 : 2) / (len(a) + len(b));
  const unit = (v: number[]) => { const l = len(v); return v.map((c) => c / l); };
  const r1 = unit(a.map((c) => c * k)), along = dot(r1, b.map((c) => c * k));
  const r2 = unit(b.map((c, i) => c * k - r1[i] * along));
  const t = o.map((c) => c * k);
  const mid = [0, 1, 2].map((i) => (r1[i] * (PAGE.w / 2) + r2[i] * (PAGE.h / 2) + t[i]) / 1000);
  // Page y runs down, so y cross x comes out of the printed side.
  const n = [r2[1] * r1[2] - r2[2] * r1[1], r2[2] * r1[0] - r2[0] * r1[2], r2[0] * r1[1] - r2[1] * r1[0]];
  if (!mid.every(Number.isFinite) || mid[2] <= 0) return null;
  // Image axes (x right, y down, z ahead) to view axes (x right, y up, z back), then into the room.
  const room = (v: number[], w: 0 | 1): V3 => {
    const x = v[0], y = -v[1], z = -v[2];
    return { x: view[0] * x + view[4] * y + view[8] * z + view[12] * w, y: view[1] * x + view[5] * y + view[9] * z + view[13] * w, z: view[2] * x + view[6] * y + view[10] * z + view[14] * w };
  };
  return { centre: room(mid, 1), right: room(r1, 0), normal: room(n, 0), width: PAGE.w / 1000 };
}
