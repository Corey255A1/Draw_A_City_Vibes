import { Color3, type Scene } from '@babylonjs/core';
import { NX, NZ, WALK_LINE, nodeX, nodeZ } from './Layout';
import type { CityMaterials, Kit } from './Kit';
import type { Bay, RoadGraph } from './RoadGraph';
import type { TrafficSim } from './Traffic';
import { angleDelta, clamp, pick, range, type Rng } from './rng';
import { Crowd } from './thin';

const SHIRTS = ['#ff6b6b', '#ffd166', '#4ecdc4', '#5fa8ff', '#c792ea', '#ff9f68', '#7bd88f', '#ffffff', '#f78fb3'];
const PANTS = ['#3d5a98', '#5b4a72', '#6b705c', '#2f4858', '#a05a3c', '#e07a5f'];
const HAIR = ['#2d2320', '#6b4226', '#d9a441', '#a33b20', '#4a4a55', '#e8d8c0'];
const SKIN = ['#ffffff', '#ffe9d9', '#e6bd9a', '#b98a68', '#8f654a'];
const CURB = 4.5;

interface Corner { i: number; j: number; qx: number; qz: number }
interface Person {
  x: number; z: number; y: number; yaw: number; speed: number; size: number; phase: number; off: number; visible: number;
  mode: 'walk' | 'curb' | 'cross' | 'wait' | 'board' | 'ride' | 'alight';
  at: Corner; to: Corner; tx: number; tz: number; bay: Bay | null; moving: boolean; t: number;
  /** Sideways jump out of the way of somebody driving. */
  ox: number; oz: number; jump: number;
}

/** Walkers follow sidewalks and cross with the lights; riders use the bus stops. */
export class People {
  readonly list: Person[] = [];
  private crowds: { c: Crowd; name: string; px: number; py: number; pz: number }[] = [];
  private byBay = new Map<number, Person[]>();

  constructor(scene: Scene, kit: Kit, mats: CityMaterials, graph: RoadGraph, private sim: TrafficSim, private rng: Rng, walkers: number, perStop: number) {
    const stops = graph.bays.filter((b) => b.kind === 'bus'), total = walkers + stops.length * perStop;
    for (let k = 0; k < walkers; k++) {
      const p = this.make('walk');
      p.at = { i: Math.floor(rng() * (NX - 1)), j: Math.floor(rng() * (NZ - 1)), qx: 1, qz: 1 }; p.to = p.at;
      this.nextEdge(p); const a = this.pos(p.at, p.off), t = rng();
      p.x = a.x + (p.tx - a.x) * t; p.z = a.z + (p.tz - a.z) * t; this.list.push(p);
    }
    for (const b of stops) for (let k = 0; k < perStop; k++) { const p = this.make('wait'); p.bay = b; this.waitSpot(p, b); p.x = p.tx; p.z = p.tz; this.list.push(p); this.at(b.id).push(p); }
    const col = (a: string[]) => Color3.FromHexString(pick(rng, a));
    for (const part of kit.get('person').parts) {
      const c = new Crowd(scene, `person-${part.name}`, part.geo, mats.city, total, true);
      c.mesh.receiveShadows = true;
      this.crowds.push({ c, name: part.name, px: part.pivot.x, py: part.pivot.y, pz: part.pivot.z });
    }
    this.list.forEach((_, k) => {
      const shirt = col(SHIRTS), pants = col(PANTS), hair = col(HAIR), skin = col(SKIN);
      for (const { c, name } of this.crowds) {
        const q = name === 'hair' ? hair : name === 'head' ? skin : name === 'pants' || name.startsWith('leg') ? pants : shirt;
        c.color.set([q.r, q.g, q.b, 1], k * 4);
      }
    });
    for (const { c } of this.crowds) { c.flushColors(); c.count = total; }
  }
  get meshes() { return this.crowds.map((c) => c.c.mesh); }
  private at(id: number) { let a = this.byBay.get(id); if (!a) this.byBay.set(id, (a = [])); return a; }
  private make(mode: Person['mode']): Person {
    const r = this.rng, c: Corner = { i: 0, j: 0, qx: 1, qz: 1 };
    return { x: 0, z: 0, y: 0.14, yaw: r() * 6, speed: range(r, 1.1, 1.8), size: range(r, 0.85, 1.12), phase: r() * 6, off: range(r, -0.55, 0.55), visible: 1, mode, at: c, to: c, tx: 0, tz: 0, bay: null, moving: true, t: 0, ox: 0, oz: 0, jump: 0 };
  }
  private pos(c: Corner, off: number) { return { x: nodeX(c.i) + c.qx * (WALK_LINE + off), z: nodeZ(c.j) + c.qz * (WALK_LINE + off) }; }
  /** Walk along a side of the current block. */
  private nextEdge(p: Person) {
    const c = p.at, prev = p.to, along = this.rng() < 0.5;
    const a: Corner = { i: c.i + c.qx, j: c.j, qx: -c.qx, qz: c.qz }, b: Corner = { i: c.i, j: c.j + c.qz, qx: c.qx, qz: -c.qz };
    const same = (u: Corner, v: Corner) => u.i === v.i && u.j === v.j && u.qx === v.qx && u.qz === v.qz;
    p.to = same(a, prev) ? b : same(b, prev) ? a : along ? a : b;
    const t = this.pos(p.to, p.off); p.tx = t.x; p.tz = t.z; p.mode = 'walk';
  }
  private arrive(p: Person) {
    if (p.mode === 'cross') { p.at = p.to; p.to = { ...p.at, i: -9 }; this.nextEdge(p); return; }
    const from = p.at; p.at = p.to; p.to = from;
    const c = p.at;
    if (this.rng() < 0.45) {
      // Cross to the neighbouring block, if there is one and a road between.
      const x = this.rng() < 0.5, o: Corner = x ? { ...c, qx: -c.qx } : { ...c, qz: -c.qz };
      const bi = o.qx > 0 ? o.i : o.i - 1, bj = o.qz > 0 ? o.j : o.j - 1;
      if (bi >= 0 && bi < NX - 1 && bj >= 0 && bj < NZ - 1) {
        p.to = o; p.mode = 'curb';
        const q = this.pos(c, p.off);
        p.tx = x ? nodeX(c.i) + c.qx * CURB : q.x; p.tz = x ? q.z : nodeZ(c.j) + c.qz * CURB; return;
      }
    }
    this.nextEdge(p);
  }
  private waitSpot(p: Person, b: Bay) {
    const k = this.at(b.id).length, d = { x: -b.right.z, z: b.right.x };
    const along = (k % 5) * 0.95 - 1.7 + range(this.rng, -0.15, 0.15), out = 3.3 + range(this.rng, -0.2, 0.4);
    p.tx = b.pos.x + d.x * along + b.right.x * out; p.tz = b.pos.z + d.z * along + b.right.z * out;
  }
  /** A bus stopped here: the queue gets on, a few riders get off. */
  busAt(b: Bay) {
    const q = this.at(b.id), door = { x: b.pos.x + b.right.x * 1.2, z: b.pos.z + b.right.z * 1.2 };
    const off = this.list.filter((p) => p.mode === 'ride').slice(0, 3);
    for (const p of q.splice(0, 5)) { p.mode = 'board'; p.tx = door.x; p.tz = door.z; p.t = this.rng(); }
    off.forEach((p, k) => { p.mode = 'alight'; p.x = door.x; p.z = door.z; p.bay = b; p.t = 2 + k * 0.7; this.waitSpot(p, b); q.push(p); });
  }

  update(dt: number, drivers: { x: number; z: number; r: number }[] = []) {
    for (const p of this.list) {
      p.moving = false;
      const k = 1 - Math.min(1, dt * 1.5); p.ox *= k; p.oz *= k; p.jump = Math.max(0, p.jump - dt * 2.2);
      for (const o of drivers) {
        const ex = p.x + p.ox - o.x, ez = p.z + p.oz - o.z, d = Math.hypot(ex, ez) || 0.01, R = o.r + 0.9;
        if (d < R) { p.ox += (ex / d) * (R - d); p.oz += (ez / d) * (R - d); if (p.jump <= 0) p.jump = 1; }
      }
      if (p.mode === 'ride') { p.visible = 0; continue; }
      if ((p.mode === 'board' || p.mode === 'alight') && p.t > 0) { p.t -= dt; if (p.mode === 'alight') { p.visible = 0; continue; } }
      p.visible = Math.min(1, p.visible + dt * 4);
      const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
      if (d > 0.06) {
        const v = Math.min(d, (p.mode === 'cross' ? 2.2 : p.mode === 'board' ? 2 : p.speed) * dt);
        p.x += (dx / d) * v; p.z += (dz / d) * v; p.moving = true; p.phase += v * 4.6;
        p.yaw += clamp(angleDelta(p.yaw, Math.atan2(dx, dz)), -7 * dt, 7 * dt);
      } else if (p.mode === 'walk' || p.mode === 'cross') this.arrive(p);
      else if (p.mode === 'curb') {
        const x = p.at.qx !== p.to.qx;
        p.yaw += clamp(angleDelta(p.yaw, Math.atan2(x ? -p.at.qx : 0, x ? 0 : -p.at.qz)), -5 * dt, 5 * dt);
        if (this.sim.canWalk(p.at.j * NX + p.at.i)) { p.mode = 'cross'; if (x) p.tx = nodeX(p.at.i) - p.at.qx * CURB; else p.tz = nodeZ(p.at.j) - p.at.qz * CURB; }
      } else if (p.mode === 'board') { p.mode = 'ride'; p.bay = null; }
      else if (p.mode === 'alight') p.mode = 'wait';
      else if (p.mode === 'wait' && p.bay) p.yaw += clamp(angleDelta(p.yaw, Math.atan2(-p.bay.right.x, -p.bay.right.z)), -4 * dt, 4 * dt);
      const curb = p.mode === 'cross' ? 0 : 0.14;
      p.y += (curb - p.y) * Math.min(1, dt * 10);
    }
    for (const { c, name, px, py, pz } of this.crowds) {
      const arm = name.startsWith('arm'), leg = name.startsWith('leg'), sign = name.endsWith('_l') ? 1 : -1;
      this.list.forEach((p, k) => {
        const sw = p.moving ? Math.sin(p.phase) * (leg ? 0.65 : 0.55) * sign * (arm ? -1 : 1) : 0;
        const bob = p.moving ? Math.abs(Math.cos(p.phase)) * 0.05 : Math.sin(p.phase + this.sim.time * 2) * 0.01;
        c.set(k, p.x + p.ox, p.y + bob + 3.2 * p.jump * (1 - p.jump), p.z + p.oz, p.yaw, p.size * p.visible, arm || leg ? sw : 0, 0, px, py, pz);
      });
      c.flush();
    }
  }
}
