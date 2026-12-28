import { BAY_LAT } from './Layout';
import { smooth, type Rng } from './rng';
import type { Bay, Conn, Lane, RoadGraph } from './RoadGraph';

export type Light = 'green' | 'yellow' | 'red';
const EW = 9, YEL = 2, AR = 1.5, NS = 9, WALK = 3, CLEAR = 5.5;
export const CYCLE = EW + YEL + AR + NS + YEL + AR + WALK + CLEAR;

const ACC = 3, BRAKE = 4.5, HARD = 9, GAP = 1.2;
const BAY_IN = 8.5, BAY_OUT = 7.5;
const REROUTE_AFTER = 22, HOP_AFTER = 75;

export interface TrafficVehicle {
  id: string; half: number; maxSpeed: number;
  el: Lane | Conn; prev: Lane | Conn | null; next: number | null;   // next = connector to take at the end of the lane
  s: number; v: number;
  goal: Bay | null; mode: 'drive' | 'parked' | 'leaving'; wantsOut: boolean;
  wait: number; claimed: boolean; hops: number; moved: number;
  /** Render height etc. is up to the caller; true while someone else moves this vehicle. */
  hold: boolean;
}
interface Claim { v: TrafficVehicle; conn: Conn }

/** Lane-following traffic. Overlaps are impossible by construction except where noted in tests. */
export class TrafficSim {
  readonly vehicles = new Map<string, TrafficVehicle>();
  time = 0;
  onHop: ((v: TrafficVehicle) => void) | null = null;
  /** Things on the road that do not follow lanes: vehicles driven by people. */
  obstacles: { x: number; z: number; r: number }[] = [];
  private occ: TrafficVehicle[][];
  private claims: Claim[][];

  constructor(readonly graph: RoadGraph, private rng: Rng) {
    this.occ = graph.elements.map(() => []);
    this.claims = graph.nodes.map(() => []);
  }

  // ---- signals -----------------------------------------------------------
  private phase(node: number) { return (this.time + this.graph.nodes[node].offset) % CYCLE; }
  light(node: number, axis: 'EW' | 'NS'): Light {
    let t = this.phase(node);
    if (axis === 'NS') t -= EW + YEL + AR;
    if (t < 0) return 'red';
    const g = axis === 'EW' ? EW : NS;
    return t < g ? 'green' : t < g + YEL ? 'yellow' : 'red';
  }
  /** Pedestrians may start crossing now. */
  canWalk(node: number): boolean {
    const t = this.phase(node) - (EW + YEL + AR + NS + YEL + AR);
    return t >= 0 && t < WALK && this.claims[node].length === 0;
  }

  // ---- vehicles ----------------------------------------------------------
  /** Is [s-half, s+half] on this lane free, with room behind for traffic already on its way? */
  private free(lane: Lane, s: number, half: number, back: number, front: number, self?: TrafficVehicle): boolean {
    for (const u of this.occ[lane.id]) {
      if (u === self || this.outOfLane(u)) continue;
      const d = u.s - s;
      if (d < 0 ? -d < u.half + half + back + (u.v * u.v) / (2 * BRAKE) : d < u.half + half + front) return false;
    }
    let need = 0;
    for (const c of this.claims[lane.from]) if (c.conn.to === lane.id && c.v !== self && c.v.el !== lane) need += c.v.half * 2 + 1.5;
    if (need && s - half - back < need) return false;
    // Tails still hanging out of the intersection ahead.
    for (const c of lane.out) for (const u of this.occ[c]) if (u !== self && lane.len + u.s - u.half < s + half + front) return false;
    return true;
  }

  add(id: string, length: number, maxSpeed: number, near?: { x: number; z: number }): TrafficVehicle | null {
    const half = length / 2;
    const spots = this.graph.lanes.map((lane) => {
      const s = lane.bay ? lane.len - half - 1 : lane.len / 2;
      const p = this.graph.point(lane, s);
      return { lane, s, d: near ? Math.hypot(p.x - near.x, p.z - near.z) + this.rng() * 12 : this.rng() };
    }).sort((a, b) => a.d - b.d);
    for (const { lane, s } of spots) {
      if (!this.free(lane, s, half, 3, 1.5)) continue;
      const v: TrafficVehicle = {
        id, half, maxSpeed, el: lane, prev: null, next: null, s, v: 0, goal: null, mode: 'drive', wantsOut: false,
        wait: 0, claimed: false, hops: 0, moved: 0, hold: false,
      };
      this.vehicles.set(id, v);
      this.occ[lane.id].push(v);
      this.choose(v);
      return v;
    }
    return null;
  }

  remove(id: string) {
    const v = this.vehicles.get(id);
    if (!v) return;
    this.setGoal(v, null);
    this.release(v);
    this.vehicles.delete(id);
    this.leaveEl(v);
  }

  /** Reserve a bay and drive to it. False if somebody else has it. */
  setGoal(v: TrafficVehicle, bay: Bay | null): boolean {
    if (bay && bay.reservedBy && bay.reservedBy !== v.id) return false;
    if (v.goal && v.goal !== bay && v.goal.reservedBy === v.id) v.goal.reservedBy = null;
    v.goal = bay;
    if (bay) bay.reservedBy = v.id;
    if (v.el.kind === 'lane' && !v.claimed) this.choose(v);
    return true;
  }
  /** Leave the bay as soon as there is a gap. */
  depart(v: TrafficVehicle) { if (v.mode === 'parked') v.wantsOut = true; }

  private leaveEl(v: TrafficVehicle) { const o = this.occ[v.el.id]; const k = o.indexOf(v); if (k >= 0) o.splice(k, 1); }
  private release(v: TrafficVehicle) {
    for (const cl of this.claims) { const k = cl.findIndex((c) => c.v === v); if (k >= 0) cl.splice(k, 1); }
    v.claimed = false;
  }
  private outOfLane(v: TrafficVehicle) {
    return v.mode === 'parked' || (v.mode === 'drive' && this.atGoalLane(v) && v.goal!.s - v.s < 0.8);
  }
  private atGoalLane(v: TrafficVehicle) { return !!v.goal && v.goal.lane === v.el.id && v.s <= v.goal.s + 0.05; }

  private choose(v: TrafficVehicle, avoid?: number) {
    const lane = v.el as Lane;
    if (v.goal && avoid === undefined) { v.next = this.graph.nextHop(lane.id, v.goal.lane); return; }
    const opts = lane.out.filter((c) => c !== avoid);
    const pool = opts.length ? opts : lane.out;
    // Prefer going straight and quieter streets.
    let best = pool[0], score = -Infinity;
    for (const c of pool) {
      const conn = this.graph.conn(c);
      const sc = this.rng() * 2 + (conn.turn === 'straight' ? 0.5 : 0) - this.occ[conn.to].length * 0.7;
      if (sc > score) { score = sc; best = c; }
    }
    v.next = best;
  }

  private roomFor(v: TrafficVehicle, conn: Conn): boolean {
    let free = this.graph.lane(conn.to).len - 0.5;
    for (const u of this.occ[conn.to]) if (u !== v && !this.outOfLane(u)) free = Math.min(free, u.s - u.half);
    for (const c of this.claims[conn.node]) if (c.v !== v && c.conn.to === conn.to && c.v.el.id !== conn.to) free -= c.v.half * 2 + 1.5;
    return free >= v.half * 2 + 1;
  }

  private tryClaim(v: TrafficVehicle): boolean {
    const lane = v.el as Lane, conn = this.graph.conn(v.next!);
    if (this.light(lane.to, lane.axis) !== 'green') return false;
    if (!this.roomFor(v, conn)) return false;
    for (const c of this.claims[conn.node]) if (conn.conflicts.has(c.conn.id)) return false;
    // Let somebody who has waited much longer (usually a left turn) go first.
    for (const l of this.graph.nodes[conn.node].conns) {
      const o = this.graph.conn(l);
      if (!conn.conflicts.has(l) || o.from === lane.id) continue;
      for (const u of this.occ[o.from]) {
        const L = u.el as Lane;
        if (u.next === l && !u.claimed && u.mode === 'drive' && u.wait > 5 && u.wait > v.wait + 2 && L.len - u.s - u.half < 1.5
          && this.light(L.to, L.axis) === 'green' && this.roomFor(u, o)) return false;
      }
    }
    this.claims[conn.node].push({ v, conn });
    v.claimed = true;
    return true;
  }

  /** Free distance ahead of the front bumper, and the speed of whatever is there. */
  private ahead(v: TrafficVehicle): { gap: number; speed: number } {
    let gap = Infinity, speed = 0;
    const see = (g: number, sp: number) => {
      if (g + (sp * sp) / (2 * BRAKE) < gap + (speed * speed) / (2 * BRAKE)) { gap = g; speed = sp; }
    };
    let el: Lane | Conn = v.el, off = -v.s, first = true;
    for (let k = 0; k < 4 && off < 34; k++) {
      for (const u of this.occ[el.id]) {
        if (u === v || this.outOfLane(u)) continue;
        const d = off + u.s;
        if (first ? d < 0 || (d === 0 && u.id < v.id) : false) continue;
        see(d - u.half - v.half, u.v);
      }
      if (el.kind === 'lane') {
        for (const c of el.out) for (const u of this.occ[c]) {
          if (u !== v && u.s - u.half < 0.6) see(off + el.len + u.s - u.half - v.half, u.v);
        }
        if (!(k === 0 && v.claimed)) {
          if (k === 0) see(el.len - 0.3 - v.s - v.half + 0, 0);
          break;
        }
        off += el.len; el = this.graph.conn(v.next!);
      } else { off += el.len; el = this.graph.lane(el.to); }
      first = false;
    }
    if (this.obstacles.length) {
      const p = this.pose(v), fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      for (const o of this.obstacles) {
        const dx = o.x - p.x, dz = o.z - p.z, f = dx * fx + dz * fz;
        if (f > 0 && f < 24 && Math.abs(dx * fz - dz * fx) < o.r + 1) see(f - o.r - v.half - 0.6, 0);
      }
    }
    return { gap, speed };
  }

  step(dt: number) {
    const n = Math.max(1, Math.ceil(dt / 0.05));
    for (let k = 0; k < n; k++) this.sub(dt / n);
  }

  private sub(dt: number) {
    this.time += dt;
    for (const v of this.vehicles.values()) {
      v.moved = 0;
      if (v.hold) { v.v = 0; continue; }
      if (v.mode === 'parked') {
        v.v = 0;
        if (v.wantsOut && this.free(v.el as Lane, v.s, v.half, 4, 4, v)) { v.mode = 'leaving'; v.wantsOut = false; }
        else continue;
      }
      const lane = v.el.kind === 'lane' ? v.el : null;
      const parking = !!lane && v.mode === 'drive' && this.atGoalLane(v);
      if (lane && !v.claimed && !parking) {
        const rest = lane.len - v.s - v.half;
        if (rest < (v.v * v.v) / (2 * BRAKE) + 5) {
          const first = !this.occ[lane.id].some((u) => u !== v && u.s > v.s && !this.outOfLane(u));
          if (first) this.tryClaim(v);
        }
      }
      let { gap, speed } = this.ahead(v);
      let limit = v.maxSpeed;
      if (v.el.kind === 'conn') limit = Math.min(limit, v.el.turn === 'straight' ? limit : 4.6);
      else if (v.claimed && this.graph.conn(v.next!).turn !== 'straight') {
        limit = Math.min(limit, Math.sqrt(4.6 * 4.6 + 2 * BRAKE * Math.max(0, v.el.len - v.s)));
      }
      let target = Math.min(limit, Math.sqrt(2 * BRAKE * Math.max(0, gap - GAP) + speed * speed));
      if (parking) {
        const d = v.goal!.s - v.s;
        target = Math.min(target, Math.sqrt(2 * 2.2 * Math.max(0, d)) + 0.12);
      }
      if (v.mode === 'leaving') target = Math.min(target, 4);
      v.v = Math.max(0, v.v + Math.max(-HARD * dt, Math.min(ACC * dt, target - v.v)));
      let move = Math.min(v.v * dt, Math.max(0, gap - 0.25));
      if (parking) move = Math.min(move, v.goal!.s - v.s);
      if (move < v.v * dt - 1e-9) v.v = move / dt;
      v.s += move; v.moved = move;
      if (parking && v.goal!.s - v.s < 0.03) { v.mode = 'parked'; v.v = 0; v.wait = 0; v.wantsOut = false; continue; }
      if (v.mode === 'leaving' && v.s - v.goal!.s > BAY_OUT) {
        v.mode = 'drive'; const g = v.goal!; v.goal = null; if (g.reservedBy === v.id) g.reservedBy = null; if (!v.claimed) this.choose(v);
      }
      v.wait = v.v < 0.2 ? v.wait + dt : v.wait > 0 && v.v > 1 ? 0 : v.wait;
      if (v.s >= v.el.len) this.advance(v);
      else if (v.claimed && lane && v.prev?.kind === 'conn' && v.s - v.half > 0.3 && this.claimedNode(v) === lane.from) this.release(v);
      if (v.wait > REROUTE_AFTER && lane && !v.claimed && !parking && v.mode === 'drive' && Math.floor(v.wait) % 8 === 0) {
        const old = v.next!; this.choose(v, old);
        if (!this.roomFor(v, this.graph.conn(v.next!))) v.next = old;
      }
      if (v.wait > HOP_AFTER) this.hop(v);
    }
  }

  private claimedNode(v: TrafficVehicle) { for (let k = 0; k < this.claims.length; k++) if (this.claims[k].some((c) => c.v === v)) return k; return -1; }

  private advance(v: TrafficVehicle) {
    this.leaveEl(v);
    v.s -= v.el.len;
    v.prev = v.el;
    if (v.el.kind === 'lane') { v.el = this.graph.conn(v.next!); }
    else { v.el = this.graph.lane(v.el.to); }
    this.occ[v.el.id].push(v);
    if (v.el.kind === 'lane') this.choose(v);
  }

  /** Gridlock escape: a stuck vehicle leaps to the emptiest free street (it is a toy city). */
  private hop(v: TrafficVehicle) {
    v.wait = HOP_AFTER / 2;
    let best: Lane | null = null, score = Infinity;
    for (const l of this.graph.lanes) {
      const sc = this.occ[l.id].length * 10 + this.rng();
      if (l !== v.el && sc < score && this.free(l, l.len / 2, v.half, 3, 1.5, v)) { best = l; score = sc; }
    }
    if (!best) return;
    this.release(v); this.leaveEl(v);
    v.el = best; v.prev = null; v.s = best.len / 2; v.v = 0; v.wait = 0; v.hops++; v.mode = 'drive';
    this.occ[best.id].push(v);
    this.choose(v);
    this.onHop?.(v);
  }

  // ---- poses -------------------------------------------------------------
  private lateral(v: TrafficVehicle, s: number): number {
    if (!v.goal || v.goal.lane !== v.el.id) return 0;
    if (v.mode === 'leaving') return BAY_LAT * (1 - smooth((s - v.goal.s) / BAY_OUT));
    if (v.mode === 'parked') return BAY_LAT;
    return v.s <= v.goal.s + 0.05 ? BAY_LAT * smooth((s - v.goal.s + BAY_IN) / (BAY_IN - 1.5)) : 0;
  }
  private along(v: TrafficVehicle, s: number): { x: number; z: number } {
    let el = v.el, t = s;
    if (t < 0 && v.prev) { el = v.prev; t += el.len; }
    else if (t > el.len) {
      const nx = el.kind === 'conn' ? this.graph.lane(el.to) : v.claimed && v.next !== null ? this.graph.conn(v.next) : null;
      if (nx) { t -= el.len; el = nx; }
    }
    const p = this.graph.point(el, t);
    if (el === v.el && el.kind === 'lane') { const l = this.lateral(v, s); p.x += el.right.x * l; p.z += el.right.z * l; }
    return p;
  }
  pose(v: TrafficVehicle): { x: number; z: number; heading: number } {
    const w = v.half * 0.62, f = this.along(v, v.s + w), r = this.along(v, v.s - w);
    return { x: (f.x + r.x) / 2, z: (f.z + r.z) / 2, heading: Math.atan2(f.x - r.x, f.z - r.z) };
  }
}
