import { type Matrix, Mesh, type Scene, Vector3, VertexData } from '@babylonjs/core';
import type { CityMaterials, Geo, KitModel, MatKind } from './Kit';

const CHUNK = 96;
/** Collects static geometry and merges it into a few frozen, vertex-colored meshes. */
export class StaticBuilder {
  private buckets = new Map<string, { geo: Geo; m: Matrix }[]>();
  constructor(private scene: Scene, private mats: CityMaterials) {}

  geo(geo: Geo, m: Matrix, kind: MatKind = 'city', cast = true) {
    const key = `${kind}|${cast ? 1 : 0}|${Math.floor((m.m[12] + CHUNK / 2) / CHUNK)}|${Math.floor((m.m[14] + CHUNK / 2) / CHUNK)}`;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = []));
    b.push({ geo, m });
  }
  model(model: KitModel, m: Matrix, opts: { cast?: boolean; skip?: (part: string) => boolean } = {}) {
    for (const p of model.parts) {
      if (opts.skip?.(p.name)) continue;
      let geo = p.geo;
      if (p.pivot.lengthSquared() > 0) {
        const pos = new Float32Array(geo.pos.length);
        for (let i = 0; i < pos.length; i += 3) { pos[i] = geo.pos[i] + p.pivot.x; pos[i + 1] = geo.pos[i + 1] + p.pivot.y; pos[i + 2] = geo.pos[i + 2] + p.pivot.z; }
        geo = { ...geo, pos };
      }
      this.geo(geo, m, p.kind, (opts.cast ?? true) && p.kind === 'city');
    }
  }
  build(): { casters: Mesh[]; all: Mesh[] } {
    const casters: Mesh[] = [], all: Mesh[] = [], v = new Vector3();
    for (const [key, items] of this.buckets) {
      const [kind, cast] = key.split('|') as [MatKind, string];
      let nv = 0, ni = 0;
      for (const { geo } of items) { nv += geo.pos.length / 3; ni += geo.idx.length; }
      const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 4), idx = new Uint32Array(ni);
      let o = 0, oi = 0;
      for (const { geo, m } of items) {
        const n = geo.pos.length / 3;
        for (let i = 0; i < n; i++) {
          Vector3.TransformCoordinatesFromFloatsToRef(geo.pos[i * 3], geo.pos[i * 3 + 1], geo.pos[i * 3 + 2], m, v);
          pos[(o + i) * 3] = v.x; pos[(o + i) * 3 + 1] = v.y; pos[(o + i) * 3 + 2] = v.z;
          Vector3.TransformNormalFromFloatsToRef(geo.nrm[i * 3], geo.nrm[i * 3 + 1], geo.nrm[i * 3 + 2], m, v); v.normalize();
          nrm[(o + i) * 3] = v.x; nrm[(o + i) * 3 + 1] = v.y; nrm[(o + i) * 3 + 2] = v.z;
        }
        col.set(geo.col, o * 4);
        for (let i = 0; i < geo.idx.length; i++) idx[oi + i] = geo.idx[i] + o;
        o += n; oi += geo.idx.length;
      }
      const mesh = new Mesh(`static-${key}`, this.scene), vd = new VertexData();
      vd.positions = pos; vd.normals = nrm; vd.colors = col; vd.indices = idx;
      vd.applyToMesh(mesh);
      mesh.material = this.mats[kind]; mesh.isPickable = false; mesh.receiveShadows = kind !== 'glow';
      mesh.freezeWorldMatrix(); mesh.doNotSyncBoundingInfo = true;
      all.push(mesh); if (cast === '1') casters.push(mesh);
    }
    this.buckets.clear();
    return { casters, all };
  }
}
