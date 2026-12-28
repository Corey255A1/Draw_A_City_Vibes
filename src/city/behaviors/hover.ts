import { CITY_X, CITY_Z, MEADOW } from '../Layout';
import { angleDelta, clamp, damp, pick, range } from '../rng';
import type { Behavior, Env, Pad, Pose, Spot } from './types';

/** Everything that floats, so helicopters and balloons can keep apart. */
export class Airspace {
  readonly flyers = new Set<Hoverer>();
  /** Cruise heights must clear the tallest roof. */
  constructor(readonly pads: Pad[], readonly meadow: Pad[], readonly heliAlt = 33, readonly balloonAlt = 44) {}
  static meadowSpots(): Pad[] {
    const out: Pad[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ id: out.length, label: 'the balloon meadow', by: null, x: MEADOW.x + (c - 1) * 13, y: 0, z: MEADOW.z + (r - 1) * 13 });
    return out;
  }
}

abstract class Hoverer implements Behavior {
  pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  status = ''; distance = 0; power = 0; hold = false;
  vx = 0; vy = 0; vz = 0;
  pad: Pad | null = null;
  protected timer = 0; protected t = 0;
  abstract readonly sep: number;
  constructor(protected env: Env, protected air: Airspace, readonly id: string) { air.flyers.add(this); this.t = env.rng() * 20; }
  get landed() { return !!this.pad && this.pose.y <= this.pad.y + 0.02; }

  /** Accelerate towards a velocity while being pushed off neighbours. */
  protected steer(dt: number, tx: number, ty: number, tz: number, acc: number) {
    let px = 0, py = 0, pz = 0, near = false;
    for (const o of this.air.flyers) {
      if (o === this || o.landed) continue;
      const dx = this.pose.x - o.pose.x, dz = this.pose.z - o.pose.z, dy = Math.abs(this.pose.y - o.pose.y), R = this.sep + o.sep;
      const d = Math.hypot(dx, dz);
      if (dy > 9 || d > R) continue;
      const w = ((R - d) / R) * 24; near = true;
      if (d < R * 0.75 && this.pose.y > 18) py += (this.pose.y - o.pose.y || (this.id < o.id ? 1 : -1)) > 0 ? 5 : -2;
      if (d < 0.01) { px += this.id < o.id ? w : -w; continue; }
      // Push apart, and always pass on the same side so nobody dances head-on.
      px += ((dx + dz * 0.5) / d) * w; pz += ((dz - dx * 0.5) / d) * w;
    }
    const f = damp(near ? Math.max(acc, 3) : acc, dt);
    this.vx += (tx + px - this.vx) * f; this.vy += (ty + py - this.vy) * f; this.vz += (tz + pz - this.vz) * f;
    this.pose.x += this.vx * dt; this.pose.y += this.vy * dt; this.pose.z += this.vz * dt;
  }
  /** Is somebody else in the column we want to go down (or all the way up)? */
  protected columnBusy(p: Spot, up = false) {
    for (const o of this.air.flyers) if (o !== this && !o.landed && Math.hypot(o.pose.x - p.x, o.pose.z - p.z) < this.sep + o.sep * 0.6 && (up || o.pose.y < this.pose.y + 9)) return true;
    return false;
  }
  protected reserve(p: Pad | null) { if (this.pad?.by === this.id) this.pad.by = null; this.pad = p; if (p) p.by = this.id; }
  abstract update(dt: number): void;
  poke() { this.env.emit({ type: 'honk', id: this.id }); }
  dispose() { this.reserve(null); this.air.flyers.delete(this); }
}

const SIGHTS: { x: number; z: number; label: string }[] = [
  { x: -48, z: 21, label: 'the park' }, { x: 0, z: 21, label: 'the clock tower' }, { x: 0, z: -63, label: 'the duck pond' },
  { x: 30, z: -112, label: 'the beach' }, { x: -90, z: -60, label: 'the houses' }, { x: 96, z: 0, label: 'the warehouses' }, { x: -60, z: 100, label: 'the school' },
];

export class HeliBehavior extends Hoverer {
  readonly sep = 6.5; carrying = false;
  state: 'pad' | 'up' | 'fly' | 'hover' | 'down' = 'pad';
  private dest: Spot = { x: 0, y: 0, z: 0 }; private from: Pad | null = null; private boost = 0; private crate = false; private label = ''; private lane: number;
  constructor(env: Env, air: Airspace, id: string) {
    super(env, air, id);
    this.lane = Math.floor(env.rng() * 3) * 1.5;
    const free = air.pads.filter((p) => !p.by);
    if (free.length) {
      const p = pick(env.rng, free); this.reserve(p);
      Object.assign(this.pose, { x: p.x, y: p.y, z: p.z }); this.status = `Resting on ${p.label}`; this.timer = 2;
    } else { Object.assign(this.pose, { x: range(env.rng, -90, 90), y: air.heliAlt, z: range(env.rng, -70, 70) }); this.state = 'fly'; this.plan(); }
  }
  resume(from: Pose) {
    this.reserve(null);
    Object.assign(this.pose, from, { pitch: 0, roll: 0 });
    this.from = { id: -1, label: '', by: null, x: from.x, y: from.y, z: from.z };
    this.state = 'up'; this.crate = false; this.carrying = false; this.power = 1; this.status = 'Lifting off';
  }
  private plan() {
    const free = this.air.pads.filter((p) => !p.by && p !== this.from);
    if (free.length && this.env.rng() < 0.75) {
      const p = pick(this.env.rng, free); this.reserve(p); this.dest = p; this.carrying = this.crate;
      this.status = this.carrying ? `Carrying a crate to ${p.label}` : `Flying to ${p.label}`;
    } else {
      this.reserve(null); const s = pick(this.env.rng, SIGHTS); this.dest = { x: s.x + range(this.env.rng, -12, 12), y: 0, z: s.z + range(this.env.rng, -12, 12) };
      this.status = `Flying over ${s.label}`; this.label = s.label;
    }
  }
  update(dt: number) {
    this.distance = 0; if (this.hold) return;
    this.t += dt; this.timer -= dt; this.boost = Math.max(0, this.boost - dt);
    const alt = this.air.heliAlt + this.lane;
    const dx = this.dest.x - this.pose.x, dz = this.dest.z - this.pose.z, d = Math.hypot(dx, dz);
    switch (this.state) {
      case 'pad':
        this.power = this.timer < 1.6 ? Math.min(1, this.power + dt * 0.7) : Math.max(0, this.power - dt * 0.4);
        this.pose.pitch = this.pose.roll = 0; this.vx = this.vy = this.vz = 0;
        if (this.timer <= 0 && !this.columnBusy(this.pose, true)) { this.state = 'up'; this.from = this.pad; this.crate = this.env.rng() < 0.5; this.status = 'Lifting off'; }
        break;
      case 'up':
        this.steer(dt, this.from!.x - this.pose.x, 6, this.from!.z - this.pose.z, 1.6);
        if (this.pose.y > alt - 3) { this.state = 'fly'; this.plan(); }
        break;
      case 'fly': {
        const sp = Math.min(13, d * 0.7);
        this.steer(dt, d ? (dx / d) * sp : 0, clamp((alt - this.pose.y) * 1.2, -4, 5), d ? (dz / d) * sp : 0, 1.4);
        if (d >= (this.pad ? 1.2 : 7)) break;
        if (this.pad) { this.state = 'down'; this.status = this.carrying ? 'Lowering the crate' : 'Landing'; }
        else { this.state = 'hover'; this.timer = range(this.env.rng, 4, 8); this.status = `Hovering over ${this.label}`; }
        break;
      }
      case 'hover':
        this.steer(dt, Math.sin(this.t) * 0.8, (alt - this.pose.y) * 0.8 + Math.sin(this.t * 2) * 0.4, Math.cos(this.t * 0.8) * 0.8, 1.4);
        this.pose.yaw += dt * 0.7;
        if (this.timer <= 0) { this.from = null; this.plan(); this.state = 'fly'; }
        break;
      case 'down': {
        const p = this.pad!, h = this.pose.y - p.y, wait = this.columnBusy(p) && h > 6;
        this.steer(dt, dx * 1.6, wait ? 0 : -clamp(h * 0.9, 0.7, 5), dz * 1.6, 2.2);
        if (this.pose.y <= p.y) {
          Object.assign(this.pose, { x: p.x, y: p.y, z: p.z }); this.carrying = false; this.state = 'pad'; this.timer = range(this.env.rng, 7, 13);
          this.status = `Resting on ${p.label}`;
        } else if (h < 3) { this.pose.x += dx * Math.min(1, dt * 4); this.pose.z += dz * Math.min(1, dt * 4); }
        break;
      }
    }
    if (this.state === 'pad') return;
    this.power = 1;
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 2 && this.state !== 'hover') this.pose.yaw += clamp(angleDelta(this.pose.yaw, Math.atan2(this.vx, this.vz)), -2.2 * dt, 2.2 * dt);
    const f = Math.sin(this.pose.yaw) * this.vx + Math.cos(this.pose.yaw) * this.vz, r = Math.cos(this.pose.yaw) * this.vx - Math.sin(this.pose.yaw) * this.vz, k = damp(4, dt);
    this.pose.pitch += (-f * 0.018 - this.pose.pitch) * k; this.pose.roll += (clamp(r * 0.03, -0.3, 0.3) - this.pose.roll) * k;
    if (this.boost > 0) this.pose.yaw += dt * 9;
  }
  poke() { super.poke(); this.boost = 0.7; if (this.state === 'pad') this.timer = Math.min(this.timer, 1); }
}

export class BalloonBehavior extends Hoverer {
  readonly sep = 5.5;
  state: 'ground' | 'up' | 'drift' | 'home' | 'down' = 'ground';
  private dest: Spot = { x: 0, y: 0, z: 0 }; private stops = 0; private burn = 0; private alt: number;
  constructor(env: Env, air: Airspace, id: string) {
    super(env, air, id);
    this.alt = air.balloonAlt + range(env.rng, 0, 5);
    const free = air.meadow.filter((p) => !p.by);
    this.pose.yaw = range(env.rng, 0, 6.28);
    if (free.length) {
      const p = pick(env.rng, free); this.reserve(p);
      Object.assign(this.pose, { x: p.x, y: 0, z: p.z }); this.status = 'Getting ready in the meadow'; this.timer = 4;
    } else { Object.assign(this.pose, { x: range(env.rng, -CITY_X, CITY_X), y: this.alt, z: range(env.rng, -CITY_Z, CITY_Z) }); this.wander(true); }
  }
  resume(from: Pose) {
    this.reserve(null);
    Object.assign(this.pose, from, { pitch: 0, roll: 0 });
    this.dest = { x: from.x, y: 0, z: from.z }; this.state = 'up'; this.status = 'Floating back up';
  }
  private wander(first = false) {
    if (first) this.stops = Math.round(range(this.env.rng, 3, 6));
    this.state = 'drift';
    this.dest = { x: range(this.env.rng, -CITY_X + 15, CITY_X - 15), y: 0, z: range(this.env.rng, -CITY_Z - 15, CITY_Z - 10) };
    this.status = pick(this.env.rng, ['Drifting over the city', 'Enjoying the view', 'Floating with the clouds', 'Waving at everybody']);
  }
  update(dt: number) {
    this.distance = 0; if (this.hold) return;
    this.t += dt; this.timer -= dt; this.burn -= dt;
    const dx = this.dest.x - this.pose.x, dz = this.dest.z - this.pose.z, d = Math.hypot(dx, dz);
    let climb = false;
    const travel = (next: () => void) => {
      const up = clamp((this.alt + Math.sin(this.t * 0.25) * 1.5 - this.pose.y) * 0.5, -1.2, 1.8), sp = Math.min(5, d * 0.4 + 0.3);
      this.steer(dt, d ? (dx / d) * sp : 0, up, d ? (dz / d) * sp : 0, 0.6);
      if (d < (this.pad ? 1.5 : 9)) next();
    };
    switch (this.state) {
      case 'ground':
        this.vx = this.vy = this.vz = 0;
        climb = this.timer < 3 && this.timer > 0;
        if (this.timer <= 0 && !this.columnBusy(this.pose, true)) { this.state = 'up'; this.dest = { x: this.pad!.x, y: 0, z: this.pad!.z }; this.status = 'Lifting off!'; }
        break;
      case 'up':
        climb = true; this.steer(dt, dx * 0.5, 3, dz * 0.5, 0.5);
        if (this.pose.y > this.alt - 2) { this.reserve(null); this.wander(true); }
        break;
      case 'drift':
        travel(() => {
          if (--this.stops > 0) { this.wander(); return; }
          const free = this.air.meadow.filter((p) => !p.by);
          if (!free.length) { this.stops = 1; this.wander(); return; }
          const p = pick(this.env.rng, free); this.reserve(p); this.dest = { x: p.x, y: 0, z: p.z }; this.state = 'home'; this.status = 'Heading back to the meadow';
        });
        break;
      case 'home': travel(() => { this.state = 'down'; this.status = 'Landing softly'; }); break;
      case 'down': {
        const h = this.pose.y, wait = this.columnBusy(this.dest) && h > 12;
        this.steer(dt, dx * 0.9, wait ? 0 : -clamp(h * 0.4, 0.5, 2.8), dz * 0.9, 1);
        if (h < 6) { this.pose.x += dx * Math.min(1, dt * 1.5); this.pose.z += dz * Math.min(1, dt * 1.5); }
        if (this.pose.y <= 0) { this.pose.x = this.dest.x; this.pose.z = this.dest.z; this.pose.y = 0; this.state = 'ground'; this.timer = range(this.env.rng, 10, 18); this.status = 'Resting in the meadow'; }
        break;
      }
    }
    if (this.state === 'drift' || this.state === 'home') climb = this.burn > 0;
    if (this.burn < -5) this.burn = 1.1;
    this.power += ((climb ? 1 : 0) - this.power) * damp(10, dt);
    if (this.power < 0.02) this.power = 0;
    const g = this.state === 'ground' ? 0 : 1;
    this.pose.pitch = Math.sin(this.t * 0.9) * 0.035 * g; this.pose.roll = Math.cos(this.t * 0.7) * 0.035 * g; this.pose.yaw += dt * 0.08 * g;
  }
  poke() { super.poke(); this.burn = 1.8; if (this.state === 'ground') this.timer = Math.min(this.timer, 1); }
}
