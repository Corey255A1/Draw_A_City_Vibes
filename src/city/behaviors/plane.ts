import { AIRPORT } from '../Layout';
import { angleDelta, clamp, pick, range } from '../rng';
import { Path } from './path';
import type { Behavior, Env, Pose, Spot } from './types';

const A = AIRPORT;
const RX = 138, RZ = 112, CZ = 8, FLOOR = 62, LEVEL = 4, CRUISE = 21, TAXI = 12;
const COLORS = ['#ffffff', '#ff8fb8', '#8fd3ff', '#ffd86b', '#a8ef9a'];

/** Stands, the runway token and flight levels shared by all planes. */
export class Airport {
  stands: (string | null)[] = Array(A.stands).fill(null);
  /** Only one plane at a time moves on the ground or is on final approach. */
  runway: string | null = null;
  private levels: (string | null)[] = [];
  private queue: { id: string; since: number }[] = [];
  time = 0;
  private lastLanded = false;
  readonly planes = new Map<string, PlaneBehavior>();

  request(id: string): boolean {
    if (!this.queue.some((q) => q.id === id)) this.queue.push({ id, since: this.time });
    if (this.runway) return this.runway === id;
    // Longest wait first; planes in the air can only land if a stand is free.
    const freeStand = this.stands.includes(null), me = this.planes.get(id)!;
    if (!me.onGround && !freeStand) return false;
    // Take turns: a landing (slow) is followed by a departure whenever somebody is waiting to leave.
    const leaving = this.queue.some((q) => this.planes.get(q.id)!.onGround);
    if (!me.onGround && leaving && this.lastLanded && this.stands.filter((s) => !s).length < A.stands - 1) return false;
    // A flying plane only asks when it is in the right place, so it beats parked ones that waited less than a lap.
    const now = this.time;
    const rank = (q: { id: string; since: number }) => now - q.since + (this.planes.get(q.id)!.onGround ? 0 : 20);
    const mine = rank(this.queue.find((q) => q.id === id)!);
    if (me.onGround && this.queue.some((q) => q.id !== id && this.planes.get(q.id)!.onGround && rank(q) > mine)) return false;
    // Hold a departure only for a plane that has circled for a while and is about to reach the turn-in point.
    if (me.onGround && freeStand && !this.lastLanded && this.queue.some((q) => rank(q) > 60 && this.planes.get(q.id)!.nearTurnIn)) return false;
    this.runway = id; this.lastLanded = !me.onGround; this.queue = this.queue.filter((q) => q.id !== id);
    return true;
  }
  release(id: string) { if (this.runway === id) this.runway = null; }
  level(id: string): number {
    let k = this.levels.indexOf(id);
    if (k < 0) { k = this.levels.indexOf(null); if (k < 0) k = this.levels.length; this.levels[k] = id; }
    return k;
  }
  freeLevel(id: string) { this.levels = this.levels.map((l) => (l === id ? null : l)); }
  leave(id: string) {
    this.release(id); this.planes.delete(id); this.freeLevel(id);
    this.queue = this.queue.filter((q) => q.id !== id);
    this.stands = this.stands.map((s) => (s === id ? null : s));
  }
}

type State = 'parked' | 'taxiOut' | 'takeoff' | 'climb' | 'circuit' | 'loop' | 'approach' | 'land' | 'taxiIn';

export class PlaneBehavior implements Behavior {
  pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  status = 'Resting at the airport';
  distance = 0; power = 0;
  state: State = 'parked';
  hold = false;
  private timer = 2.5; private path: Path | null = null; private s = 0; private v = 0;
  private stand = -1; private phi = 0; private legs = 0; private loopA = 0; private loopC: Spot = { x: 0, y: 0, z: 0 };
  private rollLeft = 0; private smoke = 0; private color: string; private alt = FLOOR; private wantLand = false;

  constructor(private env: Env, private port: Airport, readonly id: string) {
    port.planes.set(id, this);
    this.color = pick(env.rng, COLORS);
    const k = port.stands.indexOf(null);
    if (k >= 0) {
      port.stands[k] = id; this.stand = k;
      Object.assign(this.pose, { x: A.standX(k), z: A.standZ });
    } else {
      // Airport full: arrive already flying.
      this.phi = range(env.rng, 0, Math.PI * 2); this.v = CRUISE; this.legs = 6; this.status = 'Flying around the city';
      this.enterCircuit(); this.follow(0);
    }
  }
  resume(from: Pose) {
    if (this.stand >= 0) { this.port.stands[this.stand] = null; this.stand = -1; }
    // The next bend of the oval that lies ahead of where we are.
    this.phi = Math.atan2(from.x / RX, (from.z - CZ) / RZ);
    if (this.phi < 0) this.phi += Math.PI * 2;
    Object.assign(this.pose, from, { y: clamp(from.y, 45, 75), pitch: 0, roll: 0 });
    this.v = CRUISE; this.power = 1; this.legs = Math.round(range(this.env.rng, 6, 12)); this.status = 'Flying around the city';
    this.path = new Path([{ ...this.pose }, { ...this.pose }]);
    this.enterCircuit();
  }
  get onGround() { return this.state === 'parked' || this.state === 'taxiOut' || this.state === 'taxiIn'; }
  /** On the southern or western side of the oval, under half a lap before the turn to final. */
  get nearTurnIn() { const k = (this.phi / (Math.PI / 4)) % 8; return this.state === 'circuit' && k > 3.4 && k < 6.6; }
  get spin() { return this.rollLeft > 0 ? (1 - this.rollLeft) * Math.PI * 2 : 0; }

  /** Point and direction on the holding oval, clockwise seen from above; phi 0 = north. */
  private ring(phi: number, y: number): { p: Spot; d: Spot } {
    const d = { x: RX * Math.cos(phi), y: 0, z: -RZ * Math.sin(phi) }, l = Math.hypot(d.x, d.z);
    return { p: { x: RX * Math.sin(phi), y, z: CZ + RZ * Math.cos(phi) }, d: { x: d.x / l, y: 0, z: d.z / l } };
  }
  private heading(): Spot {
    const c = Math.cos(this.pose.pitch);
    return { x: Math.sin(this.pose.yaw) * c, y: Math.sin(this.pose.pitch), z: Math.cos(this.pose.yaw) * c };
  }
  private setPath(p: Path) { this.path = p; this.s = 0; }
  private enterCircuit() {
    this.state = 'circuit';
    this.alt = FLOOR + LEVEL * this.port.level(this.id);
    if (!this.path) { const r = this.ring(this.phi, this.alt); Object.assign(this.pose, r.p); this.pose.yaw = Math.atan2(r.d.x, r.d.z); }
    this.nextLeg();
  }
  /** Next 1/8 lap. */
  private nextLeg() {
    this.phi += Math.PI / 4;
    const r = this.ring(this.phi, this.alt);
    this.setPath(Path.hermite({ ...this.pose }, this.heading(), r.p, r.d, 1.02));
  }

  /** Move along the current path; true at its end. */
  private follow(dt: number): boolean {
    const p = this.path!;
    this.s += this.v * dt; this.distance = this.v * dt;
    const at = p.at(this.s), d = p.dir(this.s);
    this.pose.x = at.x; this.pose.y = at.y; this.pose.z = at.z;
    const yaw = Math.atan2(d.x, d.z), turn = dt > 0 ? angleDelta(this.pose.yaw, yaw) / dt : 0;
    this.pose.yaw = yaw; this.pose.pitch = Math.asin(clamp(d.y, -1, 1));
    const bank = this.pose.y > 1 ? clamp(turn * 1.5, -0.8, 0.8) : 0;
    this.pose.roll += (bank - this.pose.roll) * Math.min(1, dt * 2.5);
    return this.s >= p.len;
  }
  private slowForTraffic(): number {
    const h = this.heading();
    for (const o of this.port.planes.values()) {
      if (o === this || o.onGround) continue;
      const dx = o.pose.x - this.pose.x, dy = o.pose.y - this.pose.y, dz = o.pose.z - this.pose.z, d = Math.hypot(dx, dy, dz);
      if (d < 26 && Math.abs(dy) < 7 && dx * h.x + dz * h.z > 0.01 * d) return 0.62;
    }
    return 1;
  }

  update(dt: number) {
    this.distance = 0;
    if (this.hold) return;
    this.timer -= dt; this.smoke -= dt;
    const fly = () => { this.v += (CRUISE * this.slowForTraffic() - this.v) * Math.min(1, dt * 1.2); this.power = 1; };
    switch (this.state) {
      case 'parked': {
        this.power = Math.max(0, this.power - dt);
        if (this.timer > 0) break;
        if (!this.port.request(this.id)) { this.status = 'Waiting for the runway'; break; }
        this.state = 'taxiOut'; this.status = 'Taxiing to the runway'; this.v = 0;
        const x = this.pose.x, y = 0;
        this.setPath(Path.rounded([
          { x, y, z: this.pose.z }, { x, y, z: A.taxiZ }, { x: A.x0 + 4, y, z: A.taxiZ }, { x: A.x0 + 4, y, z: A.runwayZ }, { x: A.x0 + 18, y, z: A.runwayZ },
        ], 7));
        break;
      }
      case 'taxiOut':
        this.power = 0.5; this.v = Math.min(TAXI, this.v + 5 * dt);
        if (this.follow(dt)) {
          this.state = 'takeoff'; this.status = 'Taking off!';
          if (this.stand >= 0) this.port.stands[this.stand] = null;
          this.stand = -1;
          const z = A.runwayZ, x0 = this.pose.x, pts: Spot[] = [];
          for (let k = 0; k <= 60; k++) { const u = k / 60, w = Math.max(0, (u - 0.36) / 0.64); pts.push({ x: x0 + u * 190, y: 24 * w * w * (1.6 - 0.6 * w), z }); }
          this.setPath(new Path(pts));
        }
        break;
      case 'takeoff':
        this.power = 1; this.v = Math.min(CRUISE, this.v + 6.5 * dt);
        if (this.follow(dt)) {
          this.port.release(this.id); this.state = 'climb'; this.status = 'Climbing over the city';
          this.alt = FLOOR + LEVEL * this.port.level(this.id); this.phi = Math.PI * 0.62;
          const r = this.ring(this.phi, this.alt);
          this.setPath(Path.hermite({ ...this.pose }, this.heading(), r.p, r.d, 1.15));
        }
        break;
      case 'climb':
        fly();
        if (this.follow(dt)) { this.legs = Math.round(range(this.env.rng, 9, 17)); this.status = 'Flying around the city'; this.enterCircuit(); }
        break;
      case 'circuit': {
        fly();
        if (this.rollLeft > 0) { this.rollLeft = Math.max(0, this.rollLeft - dt / 1.6); this.puff(); }
        if (!this.follow(dt)) break;
        this.legs--;
        const west = (this.phi / (Math.PI / 4)) % 8;
        this.wantLand = this.legs <= 0;
        this.status = this.wantLand ? 'Waiting to land' : 'Flying around the city';
        if (this.wantLand && west > 5.2 && west < 6.6 && this.port.request(this.id)) {
          this.stand = this.port.stands.indexOf(null); this.port.stands[this.stand] = this.id;
          this.port.freeLevel(this.id);
          this.state = 'approach'; this.status = 'Coming in to land';
          const f = { x: A.x0 - 62, y: 17, z: A.runwayZ };
          this.setPath(Path.hermite({ ...this.pose }, this.heading(), f, { x: 0.97, y: -0.24, z: 0 }, 1.25));
          break;
        }
        if (!this.wantLand && this.env.rng() < 0.3) this.trick(); else this.nextLeg();
        break;
      }
      case 'loop': {
        this.power = 1; const R = 9;
        this.loopA += (this.v * dt) / R; this.puff();
        const h = this.loopA, fx = Math.sin(this.pose.yaw), fz = Math.cos(this.pose.yaw);
        this.pose.x = this.loopC.x + fx * R * Math.sin(h); this.pose.z = this.loopC.z + fz * R * Math.sin(h);
        this.pose.y = this.loopC.y + R - R * Math.cos(h); this.pose.pitch = h; this.pose.roll = 0;
        if (h >= Math.PI * 2) { this.pose.pitch = 0; this.pose.y = this.loopC.y; this.state = 'circuit'; this.status = 'Flying around the city'; this.nextLeg(); }
        break;
      }
      case 'approach':
        this.v += (16 - this.v) * Math.min(1, dt * 0.6); this.power = 0.7;
        if (this.follow(dt)) {
          this.state = 'land';
          const y0 = this.pose.y, x0 = this.pose.x, L = A.x1 - 8 - x0, pts: Spot[] = [];
          for (let k = 0; k <= 60; k++) { const x = x0 + (L * k) / 60, u = clamp((x - x0) / (A.x0 + 22 - x0), 0, 1); pts.push({ x, y: y0 * (1 - u) * (1 - u) * (1 + 0.35 * u), z: A.runwayZ }); }
          this.setPath(new Path(pts));
        }
        break;
      case 'land': {
        const left = this.path!.len - this.s, wasUp = this.pose.y > 0.15;
        if (this.pose.y < 0.1) { this.v = Math.max(10, Math.min(this.v, Math.sqrt(100 + 2 * 4 * left))); this.power = 0.4; this.status = 'Landed!'; }
        const end = this.follow(dt);
        if (wasUp && this.pose.y <= 0.15) for (let k = 0; k < 6; k++) this.env.emit({ type: 'puff', x: this.pose.x + range(this.env.rng, -1, 1), y: 0.3, z: this.pose.z + range(this.env.rng, -2, 2), size: 0.7 });
        if (end) {
          this.state = 'taxiIn'; this.status = 'Taxiing to its parking spot';
          const x = A.standX(this.stand), y = 0, o = 3.3;
          this.setPath(Path.rounded([
            { x: this.pose.x, y, z: this.pose.z }, { x: A.x1 - 2, y, z: A.runwayZ }, { x: A.x1 - 2, y, z: A.taxiZ }, { x: x + 2 * o, y, z: A.taxiZ },
            { x: x + 2 * o, y, z: A.standZ - 3 }, { x, y, z: A.standZ - 3 }, { x, y, z: A.standZ },
          ], 7));
        }
        break;
      }
      case 'taxiIn':
        this.power = 0.45; this.v = Math.min(TAXI, Math.max(1.2, Math.min(this.v + 5 * dt, Math.sqrt(1 + 7 * Math.max(0, this.path!.len - this.s)))));
        if (this.follow(dt)) {
          this.port.release(this.id); this.state = 'parked'; this.status = 'Resting at the airport'; this.v = 0;
          Object.assign(this.pose, { yaw: 0, pitch: 0, roll: 0, y: 0, x: A.standX(this.stand), z: A.standZ });
          this.timer = range(this.env.rng, 8, 16);
        }
        break;
    }
  }

  private puff() {
    if (this.smoke > 0) return;
    this.smoke = 0.055;
    const h = this.heading();
    this.env.emit({ type: 'puff', x: this.pose.x - h.x * 3.2, y: this.pose.y + 1 - h.y * 3.2, z: this.pose.z - h.z * 3.2, color: this.color });
  }
  private trick() {
    for (const o of this.port.planes.values()) if (o !== this && !o.onGround && Math.hypot(o.pose.x - this.pose.x, o.pose.z - this.pose.z) < 48) { this.nextLeg(); return; }
    if (this.env.rng() < 0.6) {
      this.state = 'loop'; this.status = 'Doing a loop-the-loop!'; this.loopA = 0; this.pose.pitch = 0;
      this.loopC = { x: this.pose.x, y: this.pose.y, z: this.pose.z };
    } else { this.rollLeft = 1; this.status = 'Doing a barrel roll!'; this.nextLeg(); }
  }
  poke() {
    this.env.emit({ type: 'honk', id: this.id });
    if (this.state === 'circuit' && this.rollLeft <= 0) { this.rollLeft = 1; this.status = 'Doing a barrel roll!'; }
    if (this.state === 'parked') this.timer = Math.min(this.timer, 0.5);
  }
  dispose() { this.port.leave(this.id); }
}
