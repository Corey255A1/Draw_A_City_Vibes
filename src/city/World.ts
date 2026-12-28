import { Color3, Color4, DynamicTexture, Matrix, Mesh, type Scene, StandardMaterial, Texture, Vector3, VertexData } from '@babylonjs/core';
import { AIRPORT as A, BAY_HALF, BAY_TAPER, BLOCKS, CITY_X, CITY_Z, LANE, MEADOW, ROAD_HALF, STOP, WALK_EDGE, WALK_LINE, blockRect, type BlockType, type Side } from './Layout';
import { placement, tint, type CityMaterials, type Geo, type Kit, type KitName } from './Kit';
import type { RoadGraph } from './RoadGraph';
import { StaticBuilder } from './StaticBuilder';
import type { Pad } from './behaviors/types';
import { pick, range, type Rng } from './rng';

export interface Aabb { x0: number; y1: number; z0: number; x1: number; z1: number }
export interface WorldInfo { casters: Mesh[]; solids: Aabb[]; pads: Pad[]; ducks: { x: number; z: number; r: number }; fountains: Vector3[]; sock: { pos: Vector3 } | null; sea: Mesh }

const hex = (h: string) => Color3.FromHexString(h);
const C = {
  road: hex('#6c7086'), walk: hex('#e9dfcf'), curb: hex('#cfc4b4'), grass: hex('#8fd16a'), lawn: hex('#9bdc72'), pave: hex('#f3e2c0'), concrete: hex('#d5d3d8'),
  mark: hex('#ffffff'), dash: hex('#ffe08a'), bay: hex('#7d8199'), sand: hex('#ffe3a3'), runway: hex('#5d6178'), apron: hex('#b9bccb'), water: hex('#57c4ee'), sea: hex('#3fb0e8'), foam: hex('#eafaff'),
};
const SHOPS: KitName[] = ['shop_bakery', 'shop_toys', 'shop_icecream', 'diner'];
const HOMES: KitName[] = ['house_a', 'house_b'];
const YAW: Record<Side, number> = { N: 0, E: Math.PI / 2, S: Math.PI, W: -Math.PI / 2 };

/** Flat polygon as a fan around its centre, facing up. */
function fan(pts: [number, number][], y: number, c: Color3, cx?: number, cz?: number): Geo {
  const n = pts.length, pos: number[] = [], idx: number[] = [];
  let mx = cx ?? 0, mz = cz ?? 0;
  if (cx === undefined) { for (const p of pts) { mx += p[0] / n; mz += p[1] / n; } }
  pos.push(mx, y, mz);
  for (const p of pts) pos.push(p[0], y, p[1]);
  let area = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  for (let i = 0; i < n; i++) { const a = 1 + i, b = 1 + ((i + 1) % n); if (area > 0) idx.push(0, a, b); else idx.push(0, b, a); }
  return flat(pos, idx, c);
}
function flat(pos: number[], idx: number[], c: Color3): Geo {
  const n = pos.length / 3, nrm = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) nrm[i * 3 + 1] = 1;
  return { pos: Float32Array.from(pos), nrm, col: tint(n, c), idx: Uint32Array.from(idx) };
}
const rect = (x0: number, z0: number, x1: number, z1: number, y: number, c: Color3) => fan([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y, c);
/** Vertical band under a polygon outline (curbs). */
function skirt(pts: [number, number][], y0: number, y1: number, c: Color3): Geo {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [], n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const s = area > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = (s * (q[1] - p[1])) / l, nz = (-s * (q[0] - p[0])) / l, o = pos.length / 3;
    pos.push(p[0], y0, p[1], q[0], y0, q[1], q[0], y1, q[1], p[0], y1, p[1]);
    for (let k = 0; k < 4; k++) nrm.push(nx, 0, nz);
    if (s > 0) idx.push(o, o + 1, o + 2, o, o + 2, o + 3); else idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
  }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: tint(pos.length / 3, c), idx: Uint32Array.from(idx) };
}
function roundRect(x0: number, z0: number, x1: number, z1: number, r: number): [number, number][] {
  const out: [number, number][] = [];
  const corner = (cx: number, cz: number, a: number) => { for (let k = 0; k <= 6; k++) { const t = a + (k / 6) * (Math.PI / 2); out.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r]); } };
  corner(x1 - r, z1 - r, 0); corner(x0 + r, z1 - r, Math.PI / 2); corner(x0 + r, z0 + r, Math.PI); corner(x1 - r, z0 + r, Math.PI * 1.5);
  return out;
}
/** Smooth hill: a raised-cosine bump whose foot blends into the meadow. */
const bump = (u: number) => { const c = Math.cos((Math.min(1, u) * Math.PI) / 2); return c * c; };
function mound(r: number, h: number, c: Color3): Geo {
  const R = 14, N = 36, pos: number[] = [0, h, 0], nrm: number[] = [0, 1, 0], col: number[] = [c.r, c.g, c.b, 1], idx: number[] = [];
  for (let i = 1; i <= R; i++) for (let k = 0; k < N; k++) {
    const u = i / R, a = (k / N) * Math.PI * 2, slope = ((h * Math.PI) / (2 * r)) * Math.sin(u * Math.PI), l = Math.hypot(1, slope), q = Color3.Lerp(c, C.grass, u * u);
    pos.push(Math.cos(a) * u * r, h * bump(u), Math.sin(a) * u * r); nrm.push((Math.cos(a) * slope) / l, 1 / l, (Math.sin(a) * slope) / l); col.push(q.r, q.g, q.b, 1);
    const o = 1 + (i - 1) * N, n = (k + 1) % N;
    if (i === 1) idx.push(0, 1 + k, 1 + n); else idx.push(o - N + k, o + k, o + n, o - N + k, o + n, o - N + n);
  }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), idx: Uint32Array.from(idx) };
}
const circle = (cx: number, cz: number, rx: number, rz: number, n = 28): [number, number][] => Array.from({ length: n }, (_, k) => [cx + Math.cos((k / n) * 6.2832) * rx, cz + Math.sin((k / n) * 6.2832) * rz]);

export function buildWorld(scene: Scene, kit: Kit, mats: CityMaterials, graph: RoadGraph, rng: Rng): WorldInfo {
  const sb = new StaticBuilder(scene, mats), solids: Aabb[] = [], pads: Pad[] = [], fountains: Vector3[] = [];
  const marks: Geo[] = [];
  let ducks = { x: 0, z: 0, r: 5 };
  const ground = (g: Geo) => { // keyed by its own centre so chunks cull well
    const x = g.pos[0], z = g.pos[2];
    const p = g.pos.slice(); for (let i = 0; i < p.length; i += 3) { p[i] -= x; p[i + 2] -= z; }
    sb.geo({ ...g, pos: p }, Matrix.Translation(x, 0, z), 'city', false);
  };
  const put = (name: KitName, x: number, z: number, yaw = 0, s = 1, y = 0.14, solid = false, cast = true) => {
    const m = kit.get(name);
    sb.model(m, placement(x, y, z, yaw, s), { cast });
    if (solid) {
      const c = Math.abs(Math.cos(yaw)), k = Math.abs(Math.sin(yaw));
      const cx = (m.min.x + m.max.x) / 2, cz = (m.min.z + m.max.z) / 2;
      const wx = x + (cx * Math.cos(yaw) + cz * Math.sin(yaw)) * s, wz = z + (-cx * Math.sin(yaw) + cz * Math.cos(yaw)) * s;
      const hx = ((m.size.x * c + m.size.z * k) / 2) * s, hz = ((m.size.x * k + m.size.z * c) / 2) * s;
      solids.push({ x0: wx - hx, x1: wx + hx, z0: wz - hz, z1: wz + hz, y1: y + m.max.y * s });
    }
    return { at: (a: string) => Vector3.TransformCoordinates(m.anchors[a] ?? Vector3.Zero(), placement(x, y, z, yaw, s)) };
  };

  // ---- terrain -----------------------------------------------------------
  const shoreZ = -CITY_Z - 26, W = 900;
  ground(rect(-W, -CITY_Z - 8, W, W, -0.06, C.grass));
  ground(rect(-W, shoreZ, W, -CITY_Z - 8, -0.05, C.sand));
  ground(rect(-CITY_X + 4.4, -CITY_Z + 4.4, CITY_X - 4.4, CITY_Z - 4.4, 0, C.road));
  const sea = new Mesh('sea', scene);
  { const g = rect(-W, -W, W, shoreZ + 1.5, -0.35, C.sea), vd = new VertexData(); vd.positions = g.pos; vd.normals = g.nrm; vd.colors = g.col; vd.indices = g.idx; vd.applyToMesh(sea); sea.material = mats.water; sea.isPickable = false; sea.freezeWorldMatrix(); }
  { // sloping beach edge
    const pos = [-W, -0.05, shoreZ, W, -0.05, shoreZ, W, -1.2, shoreZ - 6, -W, -1.2, shoreZ - 6];
    ground(flat(pos, [0, 2, 1, 0, 3, 2], C.sand));
  }

  // ---- roads -------------------------------------------------------------
  const stripe = (x0: number, z0: number, x1: number, z1: number, c = C.mark) => marks.push(rect(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), 0.02, c));
  for (const l of graph.lanes) {
    const p = (s: number, lat: number): [number, number] => [l.a.x + l.dir.x * s + l.right.x * lat, l.a.z + l.dir.z * s + l.right.z * lat];
    const q = (s0: number, s1: number, a: number, b: number, c?: Color3) => { const u = p(s0, a), v = p(s1, b); stripe(u[0], u[1], v[0], v[1], c); };
    q(l.len - 0.05, l.len + 0.3, -LANE + 0.15, ROAD_HALF - LANE - 0.15);
    if (l.from < l.to) for (let s = 1.2; s < l.len - 1.5; s += 3) q(s, s + 1.5, -LANE - 0.09, -LANE + 0.09, C.dash);
    // zebra: across the end of the road, both directions share it
    if (l.from < l.to) for (const e of [l.len + STOP - WALK_LINE, WALK_LINE - STOP]) for (let k = -3; k < 3; k++) { const c = -LANE + (k + 0.5) * (ROAD_HALF / 3); q(e - 1, e + 1, c - 0.32, c + 0.32); }
    if (l.bay) {
      const s = l.bay.s, a = ROAD_HALF - LANE, d = 5.95 - LANE, c = l.bay.kind === 'bus' ? C.dash : C.mark;
      q(s - BAY_HALF, s + BAY_HALF, a, a + 0.1, c); q(s - BAY_HALF, s - BAY_HALF + 0.12, a, d, c); q(s + BAY_HALF - 0.12, s + BAY_HALF, a, d, c);
    }
  }

  // ---- outer sidewalk ring -----------------------------------------------
  {
    const ix = CITY_X - WALK_EDGE + ROAD_HALF, iz = CITY_Z - WALK_EDGE + ROAD_HALF, ox = CITY_X - 1.2, oz = CITY_Z - 1.2, y = 0.14;
    for (const [x0, z0, x1, z1] of [[-ox, iz, ox, oz], [-ox, -oz, ox, -iz], [-ox, -iz, -ix, iz], [ix, -iz, ox, iz]] as const) {
      ground(rect(x0, z0, x1, z1, y, C.walk));
      ground(skirt([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], -0.1, y, C.curb));
    }
  }

  // ---- blocks ------------------------------------------------------------
  const paint: Record<BlockType, Color3> = { homes: C.lawn, shops: C.pave, office: C.pave, warehouse: C.concrete, park: C.lawn, pond: C.lawn, school: C.lawn, hospital: C.pave, fire: C.pave, apartments: C.lawn, plaza: C.pave };
  BLOCKS.forEach((row, bj) => row.forEach((def, bi) => {
    const r = blockRect(bi, bj), o = WALK_EDGE - ROAD_HALF, X0 = r.x0 - o, X1 = r.x1 + o, Z0 = r.z0 - o, Z1 = r.z1 + o, cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2;
    // Outline with rounded corners and a notch for each bay.
    const D = 5.95 - ROAD_HALF, H = BAY_HALF, T = BAY_HALF + BAY_TAPER, pts: [number, number][] = [];
    const base = roundRect(X0, Z0, X1, Z1, 3);
    base.forEach((p, k) => {
      pts.push(p);
      const side: Side | null = k === 6 ? 'N' : k === 13 ? 'W' : k === 20 ? 'S' : k === 27 ? 'E' : null;
      if (!side || !def.bays[side]) return;
      if (side === 'N') pts.push([cx + T, Z1], [cx + H, Z1 - D], [cx - H, Z1 - D], [cx - T, Z1]);
      if (side === 'S') pts.push([cx - T, Z0], [cx - H, Z0 + D], [cx + H, Z0 + D], [cx + T, Z0]);
      if (side === 'W') pts.push([X0, cz + T], [X0 + D, cz + H], [X0 + D, cz - H], [X0, cz - T]);
      if (side === 'E') pts.push([X1, cz - T], [X1 - D, cz - H], [X1 - D, cz + H], [X1, cz + T]);
    });
    ground(fan(pts, 0.14, C.walk, cx, cz)); ground(skirt(pts, -0.05, 0.14, C.curb));
    const inner = roundRect(r.x0, r.z0, r.x1, r.z1, 1.5);
    ground(fan(inner, 0.18, paint[def.type], cx, cz));

    /** Buildings along one side, evenly spread and facing the street. */
    const row1 = (side: 'N' | 'S', names: KitName[], x0 = r.x0, x1 = r.x1) => {
      const slot = (x1 - x0) / names.length;
      return names.map((n, k) => {
        const m = kit.get(n), s = Math.min(1, (slot - 0.6) / m.size.x, 12.6 / m.size.z), x = x0 + slot * (k + 0.5);
        const front = 0.9 + m.max.z * s;
        return put(n, x, side === 'N' ? r.z1 - front : r.z0 + front, YAW[side], s, 0.18, true);
      });
    };
    const pickN = (from: KitName[], n: number) => { const start = Math.floor(rng() * from.length); return Array.from({ length: n }, (_, k) => from[(start + k) % from.length]); };
    const yard = (n: KitName, x: number, z: number, s = 1, yaw = rng() * 6.28) => put(n, x, z, yaw, s, 0.18);
    const TREES: KitName[] = ['tree_round', 'tree_tall', 'tree_round'];
    switch (def.type) {
      case 'homes':
        row1('S', pickN(HOMES, 3)); row1('N', pickN(HOMES, 3));
        for (let k = 0; k < 5; k++) yard(k % 2 ? 'bush' : pick(rng, TREES), r.x0 + 3 + k * 6.6, cz + range(rng, -0.6, 0.6), 0.85);
        for (const sx of [r.x0 + 0.35, r.x1 - 0.35]) for (let k = -1; k <= 1; k++) put('fence', sx, cz + k * 2.5, Math.PI / 2, 1, 0.18);
        break;
      case 'apartments': row1('S', ['apartments', 'house_a', 'apartments']); row1('N', ['house_b', 'apartments', 'house_b']); for (let k = 0; k < 4; k++) yard(pick(rng, TREES), r.x0 + 5 + k * 7.4, cz, 0.85); break;
      case 'shops': row1('S', pickN(SHOPS, 3)); row1('N', pickN(SHOPS, 3)); for (let k = 0; k < 4; k++) { yard('planter', r.x0 + 5 + k * 7.4, cz, 1, 0); if (k % 2) yard('trash_bin', r.x0 + 7.5 + k * 7.4, cz, 1, 0); } break;
      case 'office': {
        const t = row1('S', ['apartments', 'office_tall', 'shop_toys'])[1].at('helipad');
        pads.push({ id: 0, label: 'the tower roof', by: null, x: t.x, y: t.y, z: t.z });
        row1('N', ['diner', 'apartments', 'shop_bakery']); break;
      }
      case 'warehouse': row1('S', ['warehouse', 'shop_toys'], r.x0, r.x1); row1('N', ['shop_icecream', 'warehouse'], r.x0, r.x1);
        for (let k = 0; k < 6; k++) yard('crate', r.x0 + 4 + k * 4.4, cz + range(rng, -1, 1), 1, rng()); break;
      case 'school': row1('S', ['house_b', 'school', 'house_a']); put('playground', cx - 7, r.z1 - 5.2, 0, 1, 0.18); for (const x of [3, 9, 13]) yard(pick(rng, TREES), cx + x, r.z1 - 3 - rng() * 5); put('bench', cx + 6, r.z1 - 2, Math.PI, 1, 0.18); break;
      case 'hospital': {
        const h = row1('S', ['hospital', 'house_a'], r.x0, r.x1)[0].at('helipad');
        pads.push({ id: 0, label: 'the hospital roof', by: null, x: h.x, y: h.y, z: h.z });
        row1('N', ['house_b', 'shop_bakery', 'house_a']); break;
      }
      case 'fire': row1('S', ['fire_station', 'shop_icecream', 'diner']); row1('N', ['house_a', 'apartments', 'house_b']); break;
      case 'plaza':
        put('clock_tower', cx, cz, Math.PI, 1, 0.18, true);
        for (const [dx, dz] of [[-11, -7], [11, -7], [-11, 7], [11, 7]]) { put('planter', cx + dx, cz + dz, 0, 1.3, 0.18); yard('tree_round', cx + dx * 1.2, cz + dz * 1.35, 0.9); }
        for (const s of [-1, 1]) { put('bench', cx + s * 7, cz - 6, Math.PI, 1, 0.18); put('bench', cx + s * 7, cz + 6, 0, 1, 0.18); put('flowers', cx + s * 5.6, cz, 0, 1.6, 0.18); }
        break;
      case 'park': {
        put('fountain', cx, cz, 0, 1.15, 0.18); fountains.push(new Vector3(cx, 0.18, cz));
        sb.geo(rect(-1.4, -13, 1.4, 13, 0.21, C.pave), Matrix.Translation(cx, 0, cz), 'city', false); sb.geo(rect(-16, -1.4, 16, 1.4, 0.215, C.pave), Matrix.Translation(cx, 0, cz), 'city', false);
        for (let k = 0; k < 26; k++) {
          const x = range(rng, r.x0 + 2, r.x1 - 2), z = range(rng, r.z0 + 2, r.z1 - 2);
          if (Math.abs(x - cx) < 3.4 || Math.abs(z - cz) < 3.4 || Math.hypot(x - cx, z - cz) < 6.5) continue;
          yard(k < 14 ? pick(rng, ['tree_round', 'tree_tall', 'tree_pine'] as KitName[]) : pick(rng, ['bush', 'flowers', 'flowers'] as KitName[]), x, z, range(rng, 0.85, 1.15));
        }
        for (const s of [-1, 1]) { put('bench', cx + s * 8, cz + 2.2, Math.PI, 1, 0.18); put('bench', cx + s * 8, cz - 2.2, 0, 1, 0.18); }
        break;
      }
      case 'pond': {
        ducks = { x: cx, z: cz, r: 6.5 };
        ground(fan(circle(cx, cz, 11.4, 8.4), 0.2, C.sand)); 
        const w = fan(circle(0, 0, 10.4, 7.4), 0.23, C.water); sb.geo(w, Matrix.Translation(cx, 0, cz), 'water', false);
        for (let k = 0; k < 30; k++) {
          const a = rng() * 6.28, x = cx + Math.cos(a) * range(rng, 12.4, 15), z = cz + Math.sin(a) * range(rng, 9.6, 12);
          yard(k < 11 ? pick(rng, ['tree_round', 'tree_tall'] as KitName[]) : pick(rng, ['bush', 'flowers', 'rock', 'flowers'] as KitName[]), x, z, range(rng, 0.8, 1.1));
        }
        break;
      }
    }
  }));

  // ---- street furniture ----------------------------------------------------
  const small: KitName[] = ['hydrant', 'mailbox', 'trash_bin', 'planter', 'bench'];
  for (const l of graph.lanes) {
    const face = Math.atan2(-l.right.x, -l.right.z);   // +Z towards the road
    const at = (s: number, lat: number) => ({ x: l.a.x + l.dir.x * s + l.right.x * (lat - LANE), z: l.a.z + l.dir.z * s + l.right.z * (lat - LANE) });
    const tl = at(l.len + 0.15, 4.15);
    put('traffic_light', tl.x, tl.z, Math.atan2(-l.dir.x, -l.dir.z), 1, 0.14);
    const lamp = at(3.1, 4.1); put('street_lamp', lamp.x, lamp.z, face);
    if (!l.bay) { const p = at(l.len / 2, 4.1); put('street_lamp', p.x, p.z, face); }
    for (let s = 6; s < l.len - 3; s += 6) {
      if (l.bay && Math.abs(s - l.bay.s) < BAY_HALF + BAY_TAPER + 0.8) continue;
      if (!l.bay && Math.abs(s - l.len / 2) < 2) continue;
      const p = at(s, 4.9); put(rng() < 0.7 ? 'tree_round' : 'tree_tall', p.x, p.z, rng() * 6, 0.68);
    }
    const p = at(l.len - 3, 4.6); put(pick(rng, small), p.x, p.z, face);
    if (l.bay?.kind === 'bus') { const b = at(l.bay.s, 8.9); put('bus_stop', b.x, b.z, face, 1, 0.18); }
    if (l.bay?.kind === 'dock') for (const [ds, y] of [[-0.6, 0], [0.55, 0], [0, 0.98]]) { const c = at(l.bay.s + 5 + ds, 8.6); put('crate', c.x, c.z, face, 1, 0.16 + y); }
  }

  // ---- airport -------------------------------------------------------------
  {
    const { x0, x1, runwayZ, taxiZ, standZ } = A;
    ground(rect(x0 - 8, runwayZ - A.runwayHalfW, x1 + 8, runwayZ + A.runwayHalfW, 0, C.runway));
    ground(rect(x0, taxiZ - A.taxiHalfW, x1 + 2, taxiZ + A.taxiHalfW, 0, C.bay));
    for (const x of [x0 + 4, x1 - 2]) ground(rect(x - 3.6, taxiZ, x + 3.6, runwayZ, -0.01, C.bay));
    ground(rect(A.standX(0) - 9, CITY_Z + 4, 58, taxiZ, -0.02, C.apron)); ground(rect(56, CITY_Z + 4, 100, CITY_Z + 33, -0.03, C.apron));
    for (let x = x0 + 14; x < x1 - 8; x += 9) stripe(x, runwayZ - 0.25, x + 4.5, runwayZ + 0.25);
    for (const x of [x0 - 5, x1 + 1]) for (let k = -4; k <= 4; k++) if (k) stripe(x, runwayZ + k * 1.2 - 0.35, x + 5, runwayZ + k * 1.2 + 0.35);
    for (const s of [-1, 1]) stripe(x0 - 7, runwayZ + s * (A.runwayHalfW - 0.4) - 0.12, x1 + 7, runwayZ + s * (A.runwayHalfW - 0.4) + 0.12);
    stripe(x0 + 4, taxiZ - 0.1, x1 - 2, taxiZ + 0.1, C.dash);
    for (let k = 0; k < A.stands; k++) { const x = A.standX(k); stripe(x - 0.1, standZ - 4, x + 0.1, taxiZ, C.dash); stripe(x - 2, standZ - 4, x + 2, standZ - 3.8, C.dash); }
    for (const dx of [-24, -12, 0]) put('terminal', A.terminal.x + dx + 12, A.terminal.z, 0, 1, 0, true);
    put('hangar', A.hangar.x - 3, A.hangar.z - 6, 0, 1.05, 0, true); put('hangar', A.hangar.x + 11, A.hangar.z - 6, 0, 1.05, 0, true);
    put('control_tower', A.tower.x, A.tower.z, 0, 1, 0, true);
    A.pads.forEach((p) => { const h = put('helipad', p.x, p.z, 0, 1, 0).at('helipad'); pads.push({ id: 0, label: 'the airport helipad', by: null, x: h.x, y: h.y, z: h.z }); });
    for (let x = x0 - 6; x <= x1 + 6; x += 12) for (const s of [-1, 1]) put('cone', x, runwayZ + s * (A.runwayHalfW + 0.8), 0, 0.7, -0.05);
  }
  pads.forEach((p, k) => (p.id = k));

  // ---- meadow and outskirts --------------------------------------------------
  ground(fan(circle(MEADOW.x, MEADOW.z, MEADOW.r - 3, MEADOW.r - 3, 40), -0.03, hex('#b5e57f')));
  for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) marks.push(fan(circle(MEADOW.x + c * 13, MEADOW.z + r * 13, 2.6, 2.6, 24), 0.0, hex('#d8f3a3')));
  for (let k = 0; k < 60; k++) { const a = rng() * 6.28, d = range(rng, 6, MEADOW.r + 2), x = MEADOW.x + Math.cos(a) * d, z = MEADOW.z + Math.sin(a) * d; if (Math.abs(((x - MEADOW.x + 6.5 + 26) % 13) - 6.5) < 3.4 && Math.abs(((z - MEADOW.z + 6.5 + 26) % 13) - 6.5) < 3.4) continue; put('flowers', x, z, a, range(rng, 0.9, 1.5), -0.05, false, false); }
  const hill = (x: number, z: number, r: number, h: number) => sb.geo(mound(r, h, Color3.Lerp(C.grass, hex('#74bd72'), 0.25 + rng() * 0.6)), Matrix.Translation(x, -0.4, z), 'city', false);
  const hills: [number, number, number, number][] = [];
  for (let x = -330; x <= 330; x += 52) hills.push([x + range(rng, -14, 14), 305 + range(rng, 0, 45), range(rng, 70, 105), range(rng, 22, 46)]);
  for (let z = -60; z <= 260; z += 50) { hills.push([-315 - range(rng, 0, 40), z, range(rng, 65, 95), range(rng, 18, 38)]); hills.push([275 + range(rng, 0, 40), z, range(rng, 65, 95), range(rng, 18, 38)]); }
  hills.forEach((h) => hill(...h));
  const blocked = (x: number, z: number) => (Math.abs(x) < CITY_X + 5 && Math.abs(z) < CITY_Z + 4) || (z > CITY_Z && z < A.runwayZ + 13 && x > A.x0 - 34 && x < A.x1 + 30)
    || Math.hypot(x - MEADOW.x, z - MEADOW.z) < MEADOW.r + 4 || z < -CITY_Z - 10;
  for (let k = 0; k < 420; k++) {
    const x = range(rng, -260, 240), z = range(rng, -100, 250);
    if (blocked(x, z)) continue;
    if (hills.some((h) => Math.hypot(x - h[0], z - h[1]) < h[2] * 0.8)) continue;
    put(pick(rng, ['tree_pine', 'tree_round', 'tree_pine', 'tree_tall', 'bush', 'rock'] as KitName[]), x, z, rng() * 6, range(rng, 0.9, 1.7), -0.08);
  }
  for (const h of hills) for (let k = 0; k < 9; k++) {
    const a = rng() * 6.28, d = rng() * 0.8 * h[2], x = h[0] + Math.cos(a) * d, z = h[1] + Math.sin(a) * d;
    if (blocked(x, z)) continue;
    put('tree_pine', x, z, a, range(rng, 1.6, 2.6), -0.8 + bump(d / h[2]) * h[3], false, false);
  }
  for (let k = 0; k < 14; k++) put(pick(rng, ['rock', 'rock', 'bush'] as KitName[]), range(rng, -150, 150), range(rng, shoreZ + 1, -CITY_Z - 10), rng() * 6, range(rng, 0.8, 1.8), -0.1);

  // ---- billboards ------------------------------------------------------------
  const board = kit.get('billboard'), screen = board.parts.find((p) => p.name === 'screen');
  for (const [x, z, yaw] of [[-70, CITY_Z + 7, Math.PI], [CITY_X + 5, 0, -Math.PI / 2]] as const) {
    sb.model(board, placement(x, 0, z, yaw), { skip: (p) => p === 'screen' });
    if (screen) sign(scene, new Vector3(x, 0, z).add(Vector3.TransformNormal(screen.pivot.add(new Vector3(0, 0, 0.06)), Matrix.RotationY(yaw))), yaw);
  }

  // ---- markings, one mesh drawn just above the asphalt --------------------------
  {
    const mat = new StandardMaterial('marks', scene); mat.specularColor = Color3.Black(); mat.zOffset = -2;
    const pos: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [];
    for (const g of marks) { const o = pos.length / 3; pos.push(...g.pos); nrm.push(...g.nrm); col.push(...g.col); for (const i of g.idx) idx.push(i + o); }
    const m = new Mesh('marks', scene), vd = new VertexData(); vd.positions = pos; vd.normals = nrm; vd.colors = col; vd.indices = idx; vd.applyToMesh(m);
    m.material = mat; m.isPickable = false; m.receiveShadows = true; m.freezeWorldMatrix();
  }
  buildSky(scene);
  const { casters } = sb.build();
  return { casters, solids, pads, ducks, fountains, sock: { pos: new Vector3(A.x0 - 4, 0, A.runwayZ - 12) }, sea };
}

/** "Coloring City" poster, drawn at runtime. */
function sign(scene: Scene, pos: Vector3, yaw: number) {
  const t = new DynamicTexture('poster', { width: 768, height: 422 }, scene, true), c = t.getContext() as CanvasRenderingContext2D;
  const g = c.createLinearGradient(0, 0, 768, 422); g.addColorStop(0, '#ff9ec7'); g.addColorStop(0.5, '#ffd86b'); g.addColorStop(1, '#7fd8ff');
  c.fillStyle = g; c.fillRect(0, 0, 768, 422);
  c.textAlign = 'center'; c.lineJoin = 'round'; c.font = '900 118px "Baloo 2", "Comic Sans MS", system-ui, sans-serif'; c.lineWidth = 22; c.strokeStyle = '#3b3560'; c.fillStyle = '#fff';
  for (const [s, y] of [['Coloring', 180], ['City', 312]] as const) { c.strokeText(s, 384, y); c.fillText(s, 384, y); }
  t.update(); t.anisotropicFilteringLevel = 8; t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  const m = new StandardMaterial('poster', scene); m.diffuseTexture = t; m.specularColor = Color3.Black(); m.emissiveColor = new Color3(0.25, 0.25, 0.25);
  // Own quad: seen from +Z the image reads left to right.
  const p = new Mesh('poster', scene), vd = new VertexData();
  vd.positions = [3, -1.65, 0, -3, -1.65, 0, -3, 1.65, 0, 3, 1.65, 0]; vd.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]; vd.uvs = [0, 0, 1, 0, 1, 1, 0, 1]; vd.indices = [0, 1, 2, 0, 2, 3];
  vd.applyToMesh(p); m.backFaceCulling = false;
  p.material = m; p.position = pos; p.rotation.y = yaw; p.isPickable = false; p.freezeWorldMatrix();
}

export const HORIZON = new Color4(0.80, 0.93, 1, 1);
function buildSky(scene: Scene) {
  const vd = VertexData.CreateSphere({ diameter: 1500, segments: 24, sideOrientation: Mesh.BACKSIDE }), p = vd.positions!, col: number[] = [];
  const top = hex('#3d9df2'), mid = hex('#8fd0fb'), low = new Color3(HORIZON.r, HORIZON.g, HORIZON.b);
  for (let i = 0; i < p.length; i += 3) {
    const h = p[i + 1] / 750, c = h < 0.03 ? low : h < 0.3 ? Color3.Lerp(low, mid, (h - 0.03) / 0.27) : Color3.Lerp(mid, top, (h - 0.3) / 0.7);
    col.push(c.r, c.g, c.b, 1);
  }
  vd.colors = col;
  const m = new Mesh('sky', scene); vd.applyToMesh(m);
  const mat = new StandardMaterial('sky', scene); mat.disableLighting = true; mat.emissiveColor = Color3.White(); mat.fogEnabled = false; mat.disableDepthWrite = true; mat.backFaceCulling = false;
  m.material = mat; m.infiniteDistance = true; m.applyFog = false; m.isPickable = false;
}
