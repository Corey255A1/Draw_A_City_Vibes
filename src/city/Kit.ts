import { Color3, LoadAssetContainerAsync, Matrix, type Scene, StandardMaterial, Vector3, VertexBuffer, VertexData } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { assetUrl } from '../shared/loadTemplate';

export type MatKind = 'city' | 'glow' | 'water';
export interface Geo { pos: Float32Array; nrm: Float32Array; col: Float32Array; idx: Uint32Array }
/** One node of a kit model. Geometry is relative to `pivot`, which is in model space. */
export interface Part { name: string; kind: MatKind; pivot: Vector3; geo: Geo }
export interface KitModel { name: string; parts: Part[]; size: Vector3; min: Vector3; max: Vector3; anchors: Record<string, Vector3> }

const NAMES = [
  'shop_bakery', 'shop_toys', 'shop_icecream', 'diner', 'house_a', 'house_b', 'apartments', 'office_tall', 'hospital', 'fire_station', 'warehouse', 'school', 'clock_tower',
  'terminal', 'control_tower', 'hangar', 'windsock', 'helipad', 'traffic_light', 'street_lamp', 'bus_stop', 'bench', 'hydrant', 'mailbox', 'trash_bin', 'fence', 'planter',
  'crate', 'cone', 'billboard', 'tree_round', 'tree_tall', 'tree_pine', 'bush', 'flowers', 'rock', 'fountain', 'playground', 'duck', 'cloud_a', 'cloud_b', 'bird', 'person',
] as const;
export type KitName = (typeof NAMES)[number];

const toGamma = (c: number) => Math.pow(Math.max(0, c), 1 / 2.2);

/** City props. A model that fails to load becomes a plain box, so the city always comes up. */
export class Kit {
  private models = new Map<string, KitModel>();
  missing: string[] = [];

  static async load(scene: Scene, onProgress?: (f: number) => void): Promise<Kit> {
    const kit = new Kit();
    let info: Record<string, { size: number[]; anchors: Record<string, number[]> }> = {};
    try { info = await (await fetch(assetUrl('assets/city/kit.json'))).json(); } catch { /* sizes are only needed for placeholders and anchors */ }
    let done = 0;
    await Promise.all(NAMES.map(async (name) => {
      let parts: Part[];
      try { parts = await extract(scene, name); } catch (e) {
        console.warn(`[city] ${name}.glb unavailable, using a box`, e);
        kit.missing.push(name);
        const [w, h, d] = info[name]?.size ?? [1, 1, 1];
        parts = [{ name: 'main', kind: 'city', pivot: Vector3.Zero(), geo: box(w, h, d, new Color3(0.8, 0.75, 0.7)) }];
      }
      const min = new Vector3(1e9, 1e9, 1e9), max = min.negate();
      for (const p of parts) for (let i = 0; i < p.geo.pos.length; i += 3) {
        const v = new Vector3(p.geo.pos[i] + p.pivot.x, p.geo.pos[i + 1] + p.pivot.y, p.geo.pos[i + 2] + p.pivot.z);
        min.minimizeInPlace(v); max.maximizeInPlace(v);
      }
      const anchors: Record<string, Vector3> = {};
      for (const [k, a] of Object.entries(info[name]?.anchors ?? {})) anchors[k] = Vector3.FromArray(a);
      kit.models.set(name, { name, parts, min, max, size: max.subtract(min), anchors });
      onProgress?.(++done / NAMES.length);
    }));
    return kit;
  }
  get(name: KitName): KitModel { return this.models.get(name)!; }
}

async function extract(scene: Scene, name: string): Promise<Part[]> {
  const c = await LoadAssetContainerAsync(assetUrl(`assets/city/${name}.glb`), scene);
  const out: Part[] = [];
  for (const m of c.meshes) {
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    if (!pos) continue;
    const world = m.computeWorldMatrix(true), pivot = Vector3.TransformCoordinates(Vector3.Zero(), world);
    const n = pos.length / 3, geo: Geo = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), col: new Float32Array(n * 4).fill(1), idx: Uint32Array.from(m.getIndices()!) };
    const nrm = m.getVerticesData(VertexBuffer.NormalKind)!, vb = m.getVertexBuffer(VertexBuffer.ColorKind);
    const col = vb ? vb.getFloatData(n)! : null, cs = vb ? vb.getSize() : 4;
    const v = new Vector3();
    for (let i = 0; i < n; i++) {
      Vector3.TransformCoordinatesFromFloatsToRef(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], world, v);
      geo.pos.set([v.x - pivot.x, v.y - pivot.y, v.z - pivot.z], i * 3);
      Vector3.TransformNormalFromFloatsToRef(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2], world, v); v.normalize();
      geo.nrm.set([v.x, v.y, v.z], i * 3);
      if (col) geo.col.set([toGamma(col[i * cs]), toGamma(col[i * cs + 1]), toGamma(col[i * cs + 2]), 1], i * 4);
    }
    fixWinding(geo);
    const mat = m.material?.name ?? '';
    out.push({ name: m.name.replace(/_primitive\d+$/, ''), kind: mat.startsWith('glow') ? 'glow' : mat.startsWith('water') ? 'water' : 'city', pivot, geo });
  }
  c.dispose();
  if (!out.length) throw new Error('no geometry');
  return out;
}

/** Babylon's default front face has cross(b-a, c-a) pointing against the normal. */
export function fixWinding(g: Geo) {
  const p = g.pos, q = g.nrm, ix = g.idx;
  let vote = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    vote += Math.sign((uy * vz - uz * vy) * q[a] + (uz * vx - ux * vz) * q[a + 1] + (ux * vy - uy * vx) * q[a + 2]);
  }
  if (vote > 0) for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
}

export function box(w: number, h: number, d: number, c: Color3): Geo {
  const vd = VertexData.CreateBox({ width: w, height: h, depth: d }), pos = Float32Array.from(vd.positions!);
  for (let i = 1; i < pos.length; i += 3) pos[i] += h / 2;
  return { pos, nrm: Float32Array.from(vd.normals!), idx: Uint32Array.from(vd.indices!), col: tint(pos.length / 3, c) };
}
export function sphere(r: number, seg: number, c: Color3, sy = 1): Geo {
  const vd = VertexData.CreateSphere({ diameter: r * 2, segments: seg }), pos = Float32Array.from(vd.positions!), nrm = Float32Array.from(vd.normals!);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i + 1] *= sy;
    const l = Math.hypot(nrm[i] * sy, nrm[i + 1], nrm[i + 2] * sy) || 1;
    nrm[i] *= sy / l; nrm[i + 1] /= l; nrm[i + 2] *= sy / l;
  }
  return { pos, nrm, idx: Uint32Array.from(vd.indices!), col: tint(pos.length / 3, c) };
}
export function tint(n: number, c: Color3): Float32Array {
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) out.set([c.r, c.g, c.b, 1], i * 4);
  return out;
}

export interface CityMaterials { city: StandardMaterial; glow: StandardMaterial; water: StandardMaterial }
export function cityMaterials(scene: Scene): CityMaterials {
  const make = (name: string) => { const m = new StandardMaterial(name, scene); m.specularColor = Color3.Black(); return m; };
  const city = make('city'), glow = make('city-glow'), water = make('city-water');
  glow.disableLighting = true; glow.emissiveColor = Color3.White();
  water.specularColor = new Color3(0.35, 0.35, 0.35); water.specularPower = 60;
  return { city, glow, water };
}
export const placement = (x: number, y: number, z: number, yaw = 0, s = 1) =>
  Matrix.Scaling(s, s, s).multiply(Matrix.RotationY(yaw)).multiply(Matrix.Translation(x, y, z));
