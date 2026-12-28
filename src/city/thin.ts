import { Mesh, type Material, type Scene, VertexBuffer, VertexData } from '@babylonjs/core';
import type { Geo } from './Kit';

/** One draw call for many moving copies. Write matrices, set `count`, call flush(). */
export class Crowd {
  readonly mesh: Mesh; readonly m: Float32Array; readonly color: Float32Array;
  constructor(scene: Scene, name: string, geo: Geo, material: Material, readonly cap: number, colors = false) {
    this.mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = geo.pos; vd.normals = geo.nrm; vd.colors = geo.col; vd.indices = geo.idx;
    vd.applyToMesh(this.mesh);
    this.mesh.material = material; this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.m = new Float32Array(cap * 16); this.color = new Float32Array(colors ? cap * 4 : 0).fill(1);
    this.mesh.thinInstanceSetBuffer('matrix', this.m, 16, false);
    if (colors) this.mesh.thinInstanceSetBuffer(VertexBuffer.ColorInstanceKind, this.color, 4, false);
    this.count = 0;
  }
  /** Never really zero: a mesh first seen without instances would cache a shader without instance colors. */
  set count(n: number) {
    if (n === 0) { this.m.fill(0, 0, 16); this.m[13] = -90; this.m[15] = 1; this.flush(); }
    this.mesh.thinInstanceCount = Math.max(1, n);
  }
  flush() { this.mesh.thinInstanceBufferUpdated('matrix'); }
  flushColors() { this.mesh.thinInstanceBufferUpdated(VertexBuffer.ColorInstanceKind); }

  /** RotX(pitch) or RotZ(roll) about the part pivot, then yaw, uniform scale and position. */
  set(i: number, x: number, y: number, z: number, yaw: number, s = 1, pitch = 0, roll = 0, px = 0, py = 0, pz = 0, sy = s) {
    const o = i * 16, a = this.m, cy = Math.cos(yaw), sn = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    // rows of RotZ * RotX
    const r = [cr, sr * cp, sr * sp, -sr, cr * cp, cr * sp, 0, -sp, cp];
    for (let k = 0; k < 3; k++) {
      const f = k === 1 ? sy : s, rx = r[k * 3], ry = r[k * 3 + 1], rz = r[k * 3 + 2];
      a[o + k * 4] = (rx * cy + rz * sn) * f; a[o + k * 4 + 1] = ry * f; a[o + k * 4 + 2] = (-rx * sn + rz * cy) * f; a[o + k * 4 + 3] = 0;
    }
    a[o + 12] = x + (px * cy + pz * sn) * s; a[o + 13] = y + py * s; a[o + 14] = z + (-px * sn + pz * cy) * s; a[o + 15] = 1;
  }
}
