import type { Bay } from '../RoadGraph';
import type { TrafficVehicle } from '../Traffic';
import { pick, range } from '../rng';
import type { Behavior, Env, Pose } from './types';

const HOP_T = 0.55;

abstract class GroundBehavior implements Behavior {
  pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  status = 'Driving around town';
  distance = 0; power = 0;
  v: TrafficVehicle | null = null;
  protected timer = 0;
  private hopT = 0; private lastV = 0; private t = 0; private held = false;

  constructor(protected env: Env, readonly id: string, private length: number, private speed: number, near?: { x: number; z: number }) {
    this.timer = range(env.rng, 1, 4);
    this.spawn(near);
  }
  get hold() { return this.held; }
  set hold(h: boolean) { this.held = h; if (this.v) this.v.hold = h; }
  /** `v` stays null while every street is full; update() keeps trying. */
  private spawn(near?: { x: number; z: number }) {
    this.v = this.env.sim.add(this.id, this.length, this.speed, near);
    if (this.v) this.v.hold = this.held;
    this.sync();
  }
  private sync() {
    if (!this.v) { this.pose.y = -50; return; }
    const p = this.env.sim.pose(this.v);
    this.pose.x = p.x; this.pose.z = p.z; this.pose.yaw = p.heading;
  }
  /** Reserve a random free bay of a kind. */
  protected goTo(kinds: Bay['kind'][], not?: Bay | null): Bay | null {
    const free = this.env.graph.bays.filter((b) => kinds.includes(b.kind) && !b.reservedBy && b !== not);
    if (!free.length) return null;
    const bay = pick(this.env.rng, free);
    return this.env.sim.setGoal(this.v!, bay) ? bay : null;
  }
  update(dt: number) {
    this.t += dt;
    if (!this.v) { this.spawn(); if (!this.v) return; }
    const v = this.v;
    this.sync();
    this.distance = v.v * dt; this.power = v.v / v.maxSpeed;
    // Toy suspension: squat on acceleration, wobble while rolling.
    const acc = dt > 0 ? (v.v - this.lastV) / dt : 0; this.lastV = v.v;
    this.pose.pitch += (Math.max(-0.05, Math.min(0.05, acc * 0.012)) - this.pose.pitch) * Math.min(1, dt * 8);
    this.pose.roll = Math.sin(this.t * 9) * 0.008 * this.power;
    this.hopT = Math.max(0, this.hopT - dt);
    const h = this.hopT / HOP_T;
    this.pose.y = 4 * h * (1 - h) * 1.3 + Math.abs(Math.sin(this.t * 11)) * 0.025 * this.power;
    if (!this.held) this.think(dt, v);
  }
  protected abstract think(dt: number, v: TrafficVehicle): void;
  poke() { this.hopT = HOP_T; this.env.emit({ type: 'honk', id: this.id }); }
  dispose() { this.env.sim.remove(this.id); }
}

export class CarBehavior extends GroundBehavior {
  private bay: Bay | null = null; private inside = false; private honk = 12;
  constructor(env: Env, id: string, length: number, near?: { x: number; z: number }) { super(env, id, length, 7.5 + env.rng() * 1.2, near); }
  protected think(dt: number, v: TrafficVehicle) {
    this.honk -= dt;
    if (this.honk < 0) { this.honk = range(this.env.rng, 18, 45); if (v.v < 1 && v.mode === 'drive') this.env.emit({ type: 'honk', id: this.id }); }
    this.timer -= dt;
    if (v.mode === 'parked') {
      if (!this.inside) { this.inside = true; this.timer = range(this.env.rng, 5, 10); this.status = `Visiting ${this.bay?.label ?? 'a shop'}`; }
      if (this.timer <= 0) this.env.sim.depart(v);
      return;
    }
    if (this.inside && v.mode === 'leaving') { this.inside = false; this.timer = range(this.env.rng, 8, 25); this.status = 'Cruising around town'; }
    if (!v.goal) {
      if (this.timer <= 0) {
        this.bay = this.goTo(['shop']); this.timer = 6;
        if (this.bay) this.status = `Driving to ${this.bay.label}`;
      } else if (v.wait > 1.5) this.status = 'Waiting at a red light';
      else if (v.v > 2) this.status = 'Cruising around town';
    }
  }
}

export class TruckBehavior extends GroundBehavior {
  loaded = false; private bay: Bay | null = null; private busy = false;
  constructor(env: Env, id: string, length: number, near?: { x: number; z: number }) { super(env, id, length, 6.6 + env.rng() * 0.8, near); }
  protected think(dt: number, v: TrafficVehicle) {
    this.timer -= dt;
    if (v.mode === 'parked') {
      if (!this.busy) {
        this.busy = true; this.timer = 6.5;
        this.status = this.loaded ? `Unloading crates at ${this.bay?.label}` : `Loading crates at ${this.bay?.label}`;
        this.env.emit({ type: 'crates', id: this.id, load: !this.loaded, bay: v.goal!.id });
      }
      if (this.timer <= 0) this.env.sim.depart(v);
      return;
    }
    if (this.busy && v.mode === 'leaving') { this.busy = false; this.loaded = !this.loaded; this.timer = 0; }
    if (!v.goal && this.timer <= 0) {
      this.timer = 5;
      this.bay = this.goTo([this.loaded ? 'shop' : 'dock'], this.bay);
      this.status = this.bay ? (this.loaded ? `Delivering crates to ${this.bay.label}` : `Driving to ${this.bay.label}`) : 'Looking for a free loading dock';
    }
  }
}

export class BusBehavior extends GroundBehavior {
  private bay: Bay | null = null; private busy = false; private recent: Bay[] = [];
  constructor(env: Env, id: string, length: number, near?: { x: number; z: number }) { super(env, id, length, 6.4 + env.rng() * 0.6, near); }
  protected think(dt: number, v: TrafficVehicle) {
    this.timer -= dt;
    if (v.mode === 'parked') {
      if (!this.busy) { this.busy = true; this.timer = 7; this.status = `Picking up riders at ${this.bay?.label}`; this.env.emit({ type: 'busArrive', id: this.id, bay: v.goal!.id }); }
      if (this.timer <= 0) this.env.sim.depart(v);
      return;
    }
    if (this.busy && v.mode === 'leaving') { this.busy = false; this.timer = 0; }
    if (!v.goal && this.timer <= 0) {
      this.timer = 4;
      // Nearest stop not served lately, which makes a round trip of all of them.
      const free = this.env.graph.bays.filter((b) => b.kind === 'bus' && !b.reservedBy && !this.recent.includes(b));
      const d = (b: Bay) => Math.hypot(b.pos.x - this.pose.x, b.pos.z - this.pose.z);
      free.sort((a, b) => d(a) - d(b));
      if (free[0] && this.env.sim.setGoal(v, free[0])) {
        this.bay = free[0]; this.recent.push(free[0]); if (this.recent.length > 9) this.recent.shift();
        this.status = `Next stop: ${this.bay.label}`;
      } else { this.recent.shift(); this.status = 'Driving the scenic route'; }
    }
  }
}
