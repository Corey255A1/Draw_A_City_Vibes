import { describe, expect, it } from 'vitest';
import { centreAt, drag, pinch, resize, toCity, toReal, type Placement, type V3 } from '../src/ar/placement';
import { sheetPose } from '../src/ar/sheetPose';
import { MARKERS, PAGE } from '../src/shared/template';

const close = (a: V3, b: V3, digits = 6) => { for (const k of ['x', 'y', 'z'] as const) expect(a[k]).toBeCloseTo(b[k], digits); };
const P: Placement = { x: 0.4, y: 0.8, z: -1.2, yaw: 0.7, scale: 150 };
const BOARD = { x0: -150, x1: 110, z0: -90, z1: 130 };
const MID = { x: -20, y: 0, z: 20 };

describe('placing the city', () => {
  it('maps room and city points both ways', () => {
    const c = { x: 12, y: 3, z: -40 };
    close(toCity(P, toReal(P, c)), c);
  });

  it('sets the middle of the board where asked, north pointing away', () => {
    const at = { x: 1, y: 0.7, z: -2 }, p = centreAt(BOARD, at, { x: 1, y: 0, z: 0 }, 200);
    close(toReal(p, MID), at);
    const north = toReal(p, { ...MID, z: MID.z + 200 });
    close(north, { x: at.x + 1, y: at.y, z: at.z });
  });

  it('keeps held points under the fingers when dragged and pinched', () => {
    const a = { x: 0, y: 0.8, z: -1 }, b = { x: 0.3, y: 0.8, z: -1 };
    const a1 = { x: 0.2, y: 0.8, z: -1.4 }, b1 = { x: 0.2, y: 0.8, z: -2 };
    const under = [toCity(P, a), toCity(P, b)], p = pinch(P, a, b, a1, b1);
    close(toReal(p, under[0]), a1);
    close(toReal(p, under[1]), b1);
    expect(p.scale).toBeCloseTo(75);
    close(toReal(drag(P, a, a1), under[0]), a1);
  });

  it('resizes about the middle', () => {
    const p = resize(P, BOARD, 2);
    close(toReal(p, MID), toReal(P, MID));
    expect(p.scale).toBe(75);
  });
});

describe('finding the sheet in the room', () => {
  /** A pinhole camera at `eye` looking straight down, image top towards -Z. */
  const W = 1080, H = 1920, f = 1500;
  const proj = [(2 * f) / W, 0, 0, 0, 0, (2 * f) / H, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0];
  const eye = { x: 0.1, y: 1.3, z: -0.5 };
  const view = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, eye.x, eye.y, eye.z, 1];
  const project = (p: V3) => {
    const x = p.x - eye.x, down = p.z - eye.z, depth = eye.y - p.y;
    return { x: W / 2 + (f * x) / depth, y: H / 2 + (f * down) / depth };
  };

  it('recovers the position, direction and size of a sheet on a table', () => {
    const centre = { x: 0.14, y: 0.75, z: -0.46 }, turn = 0.4;
    const right = { x: Math.cos(turn), y: 0, z: -Math.sin(turn) }, down = { x: Math.sin(turn), y: 0, z: Math.cos(turn) };
    const markers = MARKERS.map((m) => {
      const u = (m.x - PAGE.w / 2) / 1000, v = (m.y - PAGE.h / 2) / 1000;
      return project({ x: centre.x + right.x * u + down.x * v, y: centre.y, z: centre.z + right.z * u + down.z * v });
    });
    const spot = sheetPose(markers, { width: W, height: H }, proj, view)!;
    close(spot.centre, centre, 4);
    close(spot.right, right, 4);
    close(spot.normal, { x: 0, y: 1, z: 0 }, 4);
    expect(spot.width).toBeCloseTo(0.2794);
  });
});
