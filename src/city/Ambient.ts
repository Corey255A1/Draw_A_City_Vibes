import type { Scene } from '@babylonjs/core';
import { LANE } from './Layout';
import type { CityMaterials, Kit, KitName } from './Kit';
import type { RoadGraph } from './RoadGraph';
import type { TrafficSim } from './Traffic';
import type { WorldInfo } from './World';
import { range, type Rng } from './rng';
import { Crowd } from './thin';
import type { Fx } from './Fx';

const LIT = { red: [1, 0.22, 0.2], yellow: [1, 0.82, 0.15], green: [0.25, 0.95, 0.4] } as const;
const DARK = 0.28;

/** Everything that moves without being asked: lamps, birds, clouds, ducks, windsock, fountain. */
export class Ambient {
  readonly casters: Crowd[] = [];
  private lamps: { c: Crowd; color: keyof typeof LIT }[] = []; private lampState: string[] = [];
  private birds: { parts: { c: Crowd; name: string; px: number; py: number; pz: number }[]; list: { cx: number; cz: number; r: number; y: number; a: number; v: number; f: number }[] };
  private clouds: { c: Crowd; list: { x: number; y: number; z: number; s: number; v: number }[] }[] = [];
  private ducks: { c: Crowd; list: { a: number; r: number; v: number }[] };
  private sock: { c: Crowd; px: number; py: number; pz: number }[] = [];
  private t = 0; private spray = 0;

  constructor(scene: Scene, kit: Kit, mats: CityMaterials, private graph: RoadGraph, private sim: TrafficSim, private world: WorldInfo, private rng: Rng, private fx: Fx) {
    for (const color of ['red', 'yellow', 'green'] as const) {
      const part = kit.get('traffic_light').parts.find((p) => p.name === color);
      if (!part) continue;
      const geo = { ...part.geo, col: new Float32Array(part.geo.col.length).fill(1) };
      const c = new Crowd(scene, `lamp-${color}`, geo, mats.glow, graph.lanes.length, true);
      graph.lanes.forEach((l, k) => {
        const off = 4.15 - LANE, s = l.len + 0.15;
        c.set(k, l.a.x + l.dir.x * s + l.right.x * off, 0.14, l.a.z + l.dir.z * s + l.right.z * off, Math.atan2(-l.dir.x, -l.dir.z), 1.0, 0, 0, part.pivot.x, part.pivot.y, part.pivot.z);
      });
      c.count = graph.lanes.length; c.flush(); this.lamps.push({ c, color });
    }
    const list = Array.from({ length: 26 }, (_, k) => ({ cx: range(rng, -90, 90) * (k % 3 ? 1 : 0.4), cz: range(rng, -110, 60), r: range(rng, 9, 26), y: range(rng, 27, 42), a: rng() * 6.28, v: range(rng, 5, 8), f: rng() * 6 }));
    this.birds = { list, parts: kit.get('bird').parts.map((p) => ({ c: new Crowd(scene, 'bird-' + p.name, p.geo, mats.city, list.length), name: p.name, px: p.pivot.x, py: p.pivot.y, pz: p.pivot.z })) };
    this.birds.parts.forEach((p) => (p.c.count = list.length));
    for (const n of ['cloud_a', 'cloud_b'] as KitName[]) {
      const cl = Array.from({ length: 13 }, () => {
        const a = rng() * 6.28, d = range(rng, 215, 420);
        return { x: Math.cos(a) * d, z: Math.sin(a) * d + 40, y: range(rng, 85, 150), s: range(rng, 4, 8), v: range(rng, 1, 2.2) };
      });
      const p = kit.get(n).parts[0], c = new Crowd(scene, n, { ...p.geo, col: p.geo.col.map((v) => Math.min(1, v * 1.05)) }, mats.city, cl.length);
      c.count = cl.length; c.mesh.applyFog = false; this.clouds.push({ c, list: cl });
    }
    const dl = Array.from({ length: 9 }, () => ({ a: rng() * 6.28, r: range(rng, 2, world.ducks.r), v: range(rng, 0.05, 0.14) * (rng() < 0.5 ? -1 : 1) }));
    this.ducks = { list: dl, c: new Crowd(scene, 'ducks', kit.get('duck').parts[0].geo, mats.city, dl.length) }; this.ducks.c.count = dl.length;
    for (const p of kit.get('windsock').parts) { const c = new Crowd(scene, 'windsock', p.geo, mats.city, 1); c.count = 1; this.sock.push({ c, px: p.pivot.x, py: p.pivot.y, pz: p.pivot.z }); if (p.name !== 'sock') c.set(0, world.sock!.pos.x, 0, world.sock!.pos.z, 0, 1, 0, 0, p.pivot.x, p.pivot.y, p.pivot.z); c.flush(); }
    this.casters.push(...this.birds.parts.map((p) => p.c), this.ducks.c);
  }

  update(dt: number) {
    this.t += dt;
    this.graph.lanes.forEach((l, k) => {
      const s = this.sim.light(l.to, l.axis);
      if (this.lampState[k] === s) return;
      this.lampState[k] = s;
      for (const { c, color } of this.lamps) { const f = color === s ? 1 : DARK, q = LIT[color]; c.color.set([q[0] * f, q[1] * f, q[2] * f, 1], k * 4); c.flushColors(); }
    });
    this.birds.list.forEach((b, k) => {
      b.a += (b.v * dt) / b.r; b.f += dt * 11;
      const x = b.cx + Math.cos(b.a) * b.r, z = b.cz + Math.sin(b.a) * b.r, y = b.y + Math.sin(b.a * 3) * 1.5, yaw = Math.atan2(-Math.sin(b.a), Math.cos(b.a));
      const flap = Math.sin(b.f) * (Math.sin(b.a * 5 + k) > -0.3 ? 0.65 : 0.12);
      for (const p of this.birds.parts) p.c.set(k, x, y, z, yaw, 1.3, 0, p.name === 'wing_l' ? -flap : p.name === 'wing_r' ? flap : 0, p.px, p.py, p.pz);
    });
    this.birds.parts.forEach((p) => p.c.flush());
    for (const { c, list } of this.clouds) {
      list.forEach((q, k) => { q.x += q.v * dt; if (q.x > 430) q.x = -430; c.set(k, q.x, q.y + Math.sin(this.t * 0.2 + k) * 1.5, q.z, k, q.s); });
      c.flush();
    }
    const w = this.world.ducks;
    this.ducks.list.forEach((d, k) => {
      d.a += d.v * dt; const s = Math.sign(d.v);
      this.ducks.c.set(k, w.x + Math.cos(d.a) * d.r * 1.35, 0.2 + Math.sin(this.t * 2 + k) * 0.03, w.z + Math.sin(d.a) * d.r * 0.92, Math.atan2(-Math.sin(d.a) * s * 1.35, Math.cos(d.a) * s * 0.92), 1.25, 0, Math.sin(this.t * 3 + k) * 0.06);
    });
    this.ducks.c.flush();
    const sp = this.world.sock!.pos;
    for (const p of this.sock) if (p.py > 1) { p.c.set(0, sp.x, 0, sp.z, 1.3 + Math.sin(this.t * 0.7) * 0.35, 1, Math.sin(this.t * 3.1) * 0.08, 0, p.px, p.py, p.pz); p.c.flush(); }
    this.spray -= dt;
    if (this.spray < 0) {
      this.spray = 0.05;
      for (const f of this.world.fountains) for (let k = 0; k < 2; k++) { const a = this.rng() * 6.28; this.fx.drop(f.x, f.y + 4.4, f.z, Math.cos(a) * 1.7, 3.6, Math.sin(a) * 1.7); }
    }
  }
}
