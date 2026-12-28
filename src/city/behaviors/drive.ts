import type { VehicleId } from '../../shared/types';
import { CITY_X, CITY_Z, NX, NZ, ROAD_HALF, nodeX, nodeZ } from '../Layout';
import { clamp, damp } from '../rng';
import type { Behavior, Env, Pose } from './types';

/** What a person holding the controls wants. x: right, y: forward (planes: climb), lift: up or down; all -1..1. */
export interface DriveInput { x: number; y: number; lift: number; boost: boolean }
export interface Box { x0: number; y1: number; z0: number; x1: number; z1: number }
export interface Ball { x: number; y: number; z: number; r: number }
/** The parts of the city a driven vehicle can bump into. */
export interface DriveWorld { solids: Box[]; pond: { x: number; z: number } | null; others(id: string): Ball[] }

const SPEC: Record<VehicleId, { kind: 'ground' | 'hover' | 'plane'; speed: number; back: number; acc: number; turn: number; climb: number; half: number; r: number }> = {
  car: { kind: 'ground', speed: 14, back: 6, acc: 10, turn: 2.2, climb: 0, half: 0.7, r: 1.05 },
  truck: { kind: 'ground', speed: 11, back: 5, acc: 7, turn: 1.6, climb: 0, half: 1.5, r: 1.15 },
  bus: { kind: 'ground', speed: 11, back: 5, acc: 6.5, turn: 1.5, climb: 0, half: 2, r: 1.2 },
  heli: { kind: 'hover', speed: 16, back: 8, acc: 9, turn: 1.9, climb: 8, half: 0.6, r: 1.7 },
  balloon: { kind: 'hover', speed: 7, back: 5, acc: 3.5, turn: 1.1, climb: 4.5, half: 0, r: 2 },
  plane: { kind: 'plane', speed: 18, back: 0, acc: 9, turn: 1.15, climb: 0, half: 1.3, r: 1.7 },
};
const GROUND = { x0: -195, x1: 165, z0: -CITY_Z - 14, z1: 180 }, AIR = { x0: -210, x1: 190, z0: -170, z1: 195 };
const CEILING = 80, LIFTOFF = 11, HOP_T = 0.55;

/** Streets are at 0, sidewalks and lawns inside the city a little higher. */
function surface(x: number, z: number): number {
  if (Math.abs(x) > CITY_X || Math.abs(z) > CITY_Z) return z < -CITY_Z - 26 ? 0.3 : 0;
  for (let i = 0; i < NX; i++) if (Math.abs(x - nodeX(i)) < ROAD_HALF) return 0;
  for (let j = 0; j < NZ; j++) if (Math.abs(z - nodeZ(j)) < ROAD_HALF) return 0;
  return 0.15;
}

/** A vehicle steered by a person. Forgiving on purpose: it slides along walls and never crashes. */
export class DriveBehavior implements Behavior {
  readonly pose: Pose;
  status = 'Somebody is driving!';
  distance = 0; power = 0; hold = false;
  input: DriveInput = { x: 0, y: 0, lift: 0, boost: false };
  private v = 0; private vy = 0; private hopT = 0; private roll = 0; private t = 0; private smoke = 0; private grounded: boolean;
  private spec: (typeof SPEC)[VehicleId];

  constructor(private env: Env, private world: DriveWorld, readonly id: string, vehicle: VehicleId, from: Pose) {
    this.spec = SPEC[vehicle];
    this.pose = from.y < -10 ? { x: 1.6, y: 0, z: -40, yaw: 0, pitch: 0, roll: 0 } : { ...from, pitch: 0, roll: 0 };
    this.grounded = this.pose.y <= this.floor() + 0.1;
    if (this.spec.kind === 'plane' && !this.grounded) this.v = this.spec.speed;
  }
  get spin() { return this.roll > 0 ? (1 - this.roll) * Math.PI * 2 : 0; }
  get speed() { return this.v; }

  /** Highest thing we could stand on here: a roof only counts when we are already above it. */
  private floor(): number {
    const p = this.pose; let y = surface(p.x, p.z);
    if (this.spec.kind === 'ground') return y;
    for (const s of this.world.solids) if (s.y1 > y && s.y1 <= p.y + 0.8 && p.x > s.x0 - 0.6 && p.x < s.x1 + 0.6 && p.z > s.z0 - 0.6 && p.z < s.z1 + 0.6) y = s.y1;
    return y;
  }

  /** Push every part of the vehicle out of walls and other vehicles. Returns how hard it was pushed back. */
  private collide(): number {
    const p = this.pose, { half, r } = this.spec, fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), sx = p.x, sz = p.z;
    const others = this.world.others(this.id);
    for (let pass = 0; pass < 3; pass++) for (const k of half ? [half, 0, -half] : [0]) {
      const cx = p.x + fx * k, cz = p.z + fz * k;
      for (const s of this.world.solids) {
        if (s.y1 <= p.y + 0.8) continue;
        const nx = clamp(cx, s.x0, s.x1), nz = clamp(cz, s.z0, s.z1); let dx = cx - nx, dz = cz - nz; const d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d > 1e-4) { p.x += (dx / d) * (r - d); p.z += (dz / d) * (r - d); continue; }
        // Center is inside: leave through the nearest wall.
        const out = [[cx - s.x0, -1, 0], [s.x1 - cx, 1, 0], [cz - s.z0, 0, -1], [s.z1 - cz, 0, 1]].sort((a, b) => a[0] - b[0])[0];
        dx = out[1]; dz = out[2]; p.x += dx * (out[0] + r); p.z += dz * (out[0] + r);
      }
      for (const o of others) {
        if (Math.abs(o.y - p.y) > 3.2) continue;
        const dx = p.x + fx * k - o.x, dz = p.z + fz * k - o.z, d = Math.hypot(dx, dz) || 0.01, R = r + o.r;
        if (d < R) { p.x += (dx / d) * (R - d); p.z += (dz / d) * (R - d); }
      }
      const w = this.world.pond;
      if (w && p.y < 1) { // ellipse 10.4 x 7.4
        const q = 10.4 / 7.4, dx = p.x + fx * k - w.x, dz = (p.z + fz * k - w.z) * q, d = Math.hypot(dx, dz) || 0.01, R = 10.4 + r;
        if (d < R) { p.x += (dx / d) * (R - d); p.z += ((dz / d) * (R - d)) / q; }
      }
    }
    const b = this.spec.kind === 'ground' ? GROUND : AIR;
    p.x = clamp(p.x, b.x0, b.x1); p.z = clamp(p.z, b.z0, b.z1);
    return -((p.x - sx) * fx + (p.z - sz) * fz) * Math.sign(this.v || 1);
  }

  update(dt: number) {
    this.distance = 0;
    if (this.hold || dt <= 0) return;
    this.t += dt; this.smoke -= dt; this.hopT = Math.max(0, this.hopT - dt); this.roll = Math.max(0, this.roll - dt / 1.2);
    const x = clamp(this.input.x, -1, 1), y = clamp(this.input.y, -1, 1), lift = clamp(this.input.lift, -1, 1), boost = this.input.boost ? 1.6 : 1;
    // Fast vehicles must not jump through walls or each other.
    const n = Math.max(1, Math.ceil((Math.abs(this.v) * dt) / 0.6));
    for (let k = 0; k < n; k++) this.move(dt / n, x, y, lift, boost);
  }

  private move(dt: number, x: number, y: number, lift: number, boost: number) {
    const s = this.spec, p = this.pose, before = this.v, h = this.hopT / HOP_T, hop = 4 * h * (1 - h) * 1.3;
    let target: number, turn = x * s.turn, tilt = 0, lean = 0;
    if (s.kind === 'ground') {
      // Pushing only sideways still rolls gently, so a small child always gets somewhere.
      const go = Math.abs(y) < 0.25 && Math.abs(x) > 0.3 ? 0.35 : y;
      target = go > 0 ? go * s.speed * boost : go * s.back;
      turn *= clamp(this.v / 4.5, -1, 1);
    } else if (s.kind === 'hover') {
      const floor = this.floor(), stick = Math.hypot(x, y) > 0.2;
      if (this.grounded && (lift > 0.1 || stick)) this.grounded = false;
      const up = lift !== 0 ? lift * s.climb : stick && p.y < floor + 2.5 ? s.climb * 0.6 : 0;
      this.vy += (up - this.vy) * damp(s.climb > 6 ? 4 : 2, dt);
      target = this.grounded ? 0 : y >= 0 ? y * s.speed * boost : y * s.back;
      if (this.grounded) { turn = 0; this.vy = 0; }
      tilt = s.climb > 6 ? -this.v * 0.018 : 0; lean = s.climb > 6 ? x * 0.22 * clamp(Math.abs(this.v) / 8, 0.3, 1) : 0;
    } else if (this.grounded) {
      // Any push rolls down the runway; it takes off by itself once fast enough.
      const push = y > 0.15 ? Math.min(1, 0.7 + y * 0.3) : Math.min(0.5, Math.abs(x)) * (y < -0.15 ? 0 : 1);
      target = push * s.speed * boost; turn *= clamp(this.v / 5, 0, 1);
      if (this.v > LIFTOFF && y > 0.15) { this.grounded = false; this.vy = 1; }
    } else {
      target = s.speed * boost; tilt = y * 0.5; lean = x * 0.6;
      let climb = Math.sin(tilt) * this.v;
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      for (const b of this.world.solids) for (const d of [6, 14, 22]) {
        const ax = p.x + fx * d, az = p.z + fz * d;
        if (p.y < b.y1 + 2.5 && ax > b.x0 - 3 && ax < b.x1 + 3 && az > b.z0 - 3 && az < b.z1 + 3) climb = Math.max(climb, 15);
      }
      this.vy += (climb - this.vy) * damp(3, dt);
    }
    this.v += clamp(target - this.v, -s.acc * (Math.sign(target - this.v) === Math.sign(this.v) ? 1 : 1.8) * dt, s.acc * (this.v < 0 && target >= 0 ? 1.8 : 1) * dt);
    p.yaw += turn * dt;
    p.x += Math.sin(p.yaw) * this.v * dt; p.z += Math.cos(p.yaw) * this.v * dt;
    const stopped = this.collide();
    if (stopped > 0.001) {
      const hard = Math.abs(this.v) > 6 && stopped > Math.abs(this.v) * dt * 0.6;
      if (s.kind !== 'plane' || this.grounded) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), (stopped / dt) * 0.9);
      if (hard) for (let k = 0; k < 4; k++) this.env.emit({ type: 'puff', x: p.x + Math.sin(p.yaw) * (s.half + s.r), y: p.y + 0.7 + k * 0.2, z: p.z + Math.cos(p.yaw) * (s.half + s.r), size: 0.6 });
    }
    const floor = this.floor();
    if (s.kind === 'ground') {
      p.y += (floor - (p.y - this.lastHop)) * damp(14, dt) + hop - this.lastHop; this.lastHop = hop;
      this.power = Math.min(1, Math.abs(this.v) / s.speed);
      tilt = clamp((this.v - before) / dt * 0.012, -0.06, 0.06); lean = -x * 0.05 * this.power + Math.sin(this.t * 9) * 0.008 * this.power;
    } else {
      if (!this.grounded) p.y = Math.min(CEILING, p.y + this.vy * dt);
      if (p.y <= floor + 0.01 || this.grounded) {
        const sinking = this.vy <= 0.05;
        if (!this.grounded && sinking && (s.kind !== 'plane' || y <= 0.05)) { this.grounded = true; for (let k = 0; k < 4; k++) this.env.emit({ type: 'puff', x: p.x, y: floor + 0.3, z: p.z, size: 0.6 }); }
        p.y = this.grounded ? floor : Math.max(p.y, floor); if (sinking) this.vy = 0;
      }
      if (this.grounded) { tilt = 0; lean = 0; }
      this.power = s.kind === 'plane' ? (this.grounded ? 0.3 + 0.5 * Math.min(1, this.v / s.speed) : 1) : s.climb > 6 ? (this.grounded ? 0.45 : 1) : lift > 0.1 ? 1 : Math.max(0, this.power - dt * 4);
      if (s.kind === 'plane' && !this.grounded && (boost > 1 || this.roll > 0) && this.smoke <= 0) {
        this.smoke = 0.055; this.env.emit({ type: 'puff', x: p.x - Math.sin(p.yaw) * 3.2, y: p.y + 1, z: p.z - Math.cos(p.yaw) * 3.2, color: '#ffd86b' });
      }
    }
    const k = damp(6, dt); p.pitch += (tilt - p.pitch) * k; p.roll += (lean - p.roll) * k;
    this.distance += this.grounded || s.kind === 'ground' ? this.v * dt : 0;
  }
  private lastHop = 0;

  poke() {
    this.env.emit({ type: 'honk', id: this.id });
    if (this.spec.kind === 'ground') { if (this.hopT <= 0) this.hopT = HOP_T; } else if (this.spec.kind === 'plane' && !this.grounded && this.roll <= 0) this.roll = 1;
  }
  dispose() { /* reserves nothing */ }
}
