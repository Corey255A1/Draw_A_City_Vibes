import { PX_PER_MM, TEX_H, TEX_RECT, TEX_W } from '../shared/template';
import { multiply, type Mat3 } from './homography';
import { makeImage, type RGBA } from './image';

/** Texture px -> page mm -> image px, box-filtered when the photo has more detail than the texture. */
export function rectify(img: RGBA, pageToImage: Mat3, W = TEX_W, H = TEX_H): RGBA {
  const m = multiply(pageToImage, [1 / PX_PER_MM, 0, TEX_RECT.x, 0, TEX_RECT.h / H, TEX_RECT.y, 0, 0, 1]);
  const out = makeImage(W, H), o = out.data, s = img.data, w = img.width, h = img.height;
  const corner = (x: number, y: number) => { const k = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / k, (m[3] * x + m[4] * y + m[5]) / k]; };
  const [ax, ay] = corner(0, 0), [bx, by] = corner(W, 0), [cx, cy] = corner(W, H), [dx, dy] = corner(0, H);
  const scale = Math.max(Math.hypot(bx - ax, by - ay) / W, Math.hypot(cx - dx, cy - dy) / W, Math.hypot(dx - ax, dy - ay) / H, Math.hypot(cx - bx, cy - by) / H);
  const n = Math.min(4, Math.max(1, Math.ceil(scale - 0.15)));
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    let r = 0, g = 0, b = 0;
    for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) {
      const X = x + (u + 0.5) / n, Y = y + (v + 0.5) / n, k = m[6] * X + m[7] * Y + m[8];
      let px = (m[0] * X + m[1] * Y + m[2]) / k - 0.5, py = (m[3] * X + m[4] * Y + m[5]) / k - 0.5;
      px = px < 0 ? 0 : px > w - 1.001 ? w - 1.001 : px;
      py = py < 0 ? 0 : py > h - 1.001 ? h - 1.001 : py;
      const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy;
      const p = (iy * w + ix) * 4, q = p + w * 4;
      const a0 = (1 - fx) * (1 - fy), a1 = fx * (1 - fy), a2 = (1 - fx) * fy, a3 = fx * fy;
      r += s[p] * a0 + s[p + 4] * a1 + s[q] * a2 + s[q + 4] * a3;
      g += s[p + 1] * a0 + s[p + 5] * a1 + s[q + 1] * a2 + s[q + 5] * a3;
      b += s[p + 2] * a0 + s[p + 6] * a1 + s[q + 2] * a2 + s[q + 6] * a3;
    }
    const k = 1 / (n * n);
    o[i] = r * k; o[i + 1] = g * k; o[i + 2] = b * k; o[i + 3] = 255;
  }
  return out;
}
