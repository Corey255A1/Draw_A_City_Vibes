/**
 * Where the city sits in the room. Real points are in the XR session's base space (metres, right handed,
 * +Y up); city points are Babylon scene units (left handed). Pure math, so it can be unit tested.
 */
export interface V3 { x: number; y: number; z: number }
export interface Placement {
  /** Where the city's origin is, in the room. */
  x: number; y: number; z: number;
  /** Turn about the vertical, radians. */
  yaw: number;
  /** City units per real metre: bigger means a smaller city. */
  scale: number;
}
/** The rectangle of the city that is shown in AR. */
export interface Board { x0: number; z0: number; x1: number; z1: number }

export const MIN_SCALE = 8, MAX_SCALE = 1200;

const turn = (v: V3, a: number): V3 => {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: c * v.x + s * v.z, y: v.y, z: -s * v.x + c * v.z };
};

/** Direction from the room into the city (unit length is kept). */
export function dirToCity(p: Placement, d: V3): V3 {
  const o = turn(d, -p.yaw);
  return { x: o.x, y: o.y, z: -o.z };
}
export function toCity(p: Placement, r: V3): V3 {
  const d = dirToCity(p, { x: r.x - p.x, y: r.y - p.y, z: r.z - p.z });
  return { x: d.x * p.scale, y: d.y * p.scale, z: d.z * p.scale };
}
export function toReal(p: Placement, c: V3): V3 {
  const o = turn({ x: c.x / p.scale, y: c.y / p.scale, z: -c.z / p.scale }, p.yaw);
  return { x: o.x + p.x, y: o.y + p.y, z: o.z + p.z };
}

/** Put the middle of the board at a real point, with city north pointing away along `forward`. */
export function centreAt(board: Board, at: V3, forward: V3, scale: number): Placement {
  const p: Placement = { x: 0, y: 0, z: 0, yaw: Math.atan2(-forward.x, -forward.z), scale };
  const mid = toReal(p, { x: (board.x0 + board.x1) / 2, y: 0, z: (board.z0 + board.z1) / 2 });
  return { ...p, x: at.x - mid.x, y: at.y - mid.y, z: at.z - mid.z };
}

/** Where a ray meets the horizontal plane at height y; null if it points away or along it. */
export function onPlane(origin: V3, dir: V3, y: number): V3 | null {
  if (Math.abs(dir.y) < 0.05) return null;
  const t = (y - origin.y) / dir.y;
  return t > 0 && t < 20 ? { x: origin.x + dir.x * t, y, z: origin.z + dir.z * t } : null;
}

/** One held point drags the city. */
export function drag(p: Placement, from: V3, to: V3): Placement {
  return { ...p, x: p.x + to.x - from.x, z: p.z + to.z - from.z };
}

/** Two held points drag, turn and resize it, like a map. */
export function pinch(p: Placement, a0: V3, b0: V3, a1: V3, b1: V3): Placement {
  const d0 = Math.hypot(b0.x - a0.x, b0.z - a0.z), d1 = Math.hypot(b1.x - a1.x, b1.z - a1.z);
  if (d0 < 0.02 || d1 < 0.02) return p;
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, (p.scale * d0) / d1)), k = p.scale / scale;
  const da = Math.atan2(b1.x - a1.x, b1.z - a1.z) - Math.atan2(b0.x - a0.x, b0.z - a0.z);
  const arm = turn({ x: p.x - (a0.x + b0.x) / 2, y: 0, z: p.z - (a0.z + b0.z) / 2 }, da);
  return { x: (a1.x + b1.x) / 2 + arm.x * k, y: p.y, z: (a1.z + b1.z) / 2 + arm.z * k, yaw: p.yaw + da, scale };
}

/** Grow or shrink about the middle of the board, so it stays where it is. */
export function resize(p: Placement, board: Board, k: number): Placement {
  const mid = { x: (board.x0 + board.x1) / 2, y: 0, z: (board.z0 + board.z1) / 2 };
  const before = toReal(p, mid), scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, p.scale / k));
  const after = toReal({ ...p, scale }, mid);
  return { ...p, scale, x: p.x + before.x - after.x, y: p.y + before.y - after.y, z: p.z + before.z - after.z };
}
