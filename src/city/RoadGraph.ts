import {
  BAY_LAT, BLOCKS, LANE, NX, NZ, STOP, nodeX, nodeZ, type BayKind, type Side,
} from './Layout';

export interface Pt { x: number; z: number }
export interface Element { id: number; kind: 'lane' | 'conn'; len: number }
export interface Lane extends Element {
  kind: 'lane'; from: number; to: number; a: Pt; b: Pt; dir: Pt; right: Pt; axis: 'EW' | 'NS'; out: number[]; bay?: Bay;
}
export interface Conn extends Element {
  kind: 'conn'; node: number; from: number; to: number; turn: 'straight' | 'left' | 'right'; pts: Pt[]; conflicts: Set<number>;
}
export interface Bay { id: number; kind: BayKind; label: string; lane: number; s: number; pos: Pt; right: Pt; reservedBy: string | null }
export interface GNode { id: number; i: number; j: number; x: number; z: number; conns: number[]; offset: number }

export interface GraphSpec { nx: number; nz: number; x: (i: number) => number; z: (j: number) => number; bays: boolean }
const CITY: GraphSpec = { nx: NX, nz: NZ, x: nodeX, z: nodeZ, bays: true };

/** Directed lanes (right-hand traffic) joined by turn curves. No U-turns. */
export class RoadGraph {
  readonly nodes: GNode[] = [];
  readonly elements: (Lane | Conn)[] = [];
  readonly lanes: Lane[] = [];
  readonly conns: Conn[] = [];
  readonly bays: Bay[] = [];
  private hop: Int16Array;          // [lane * n + target] -> connector id
  private laneIx = new Map<number, number>();

  constructor(spec: GraphSpec = CITY) {
    const { nx, nz } = spec;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      this.nodes.push({ id: j * nx + i, i, j, x: spec.x(i), z: spec.z(j), conns: [], offset: ((i * 7 + j * 11) % 12) * 2.75 });
    }
    const addLane = (A: GNode, B: GNode) => {
      const L = Math.hypot(B.x - A.x, B.z - A.z);
      const dir = { x: (B.x - A.x) / L, z: (B.z - A.z) / L };
      const right = { x: dir.z, z: -dir.x };
      const at = (n: GNode, d: number) => ({ x: n.x + dir.x * d + right.x * LANE, z: n.z + dir.z * d + right.z * LANE });
      const lane: Lane = {
        id: this.elements.length, kind: 'lane', from: A.id, to: B.id, a: at(A, STOP), b: at(B, -STOP), dir, right,
        axis: Math.abs(dir.x) > 0.5 ? 'EW' : 'NS', len: L - 2 * STOP, out: [],
      };
      this.elements.push(lane); this.lanes.push(lane);
    };
    for (const n of this.nodes) {
      if (n.i + 1 < nx) { const m = this.nodes[n.id + 1]; addLane(n, m); addLane(m, n); }
      if (n.j + 1 < nz) { const m = this.nodes[n.id + nx]; addLane(n, m); addLane(m, n); }
    }
    for (const l of this.lanes) for (const m of this.lanes) {
      if (m.from !== l.to || m.to === l.from) continue;
      const cross = l.dir.x * m.dir.z - l.dir.z * m.dir.x;
      const pts = curve(l.b, l.dir, m.a, m.dir);
      let len = 0;
      for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
      const c: Conn = {
        id: this.elements.length, kind: 'conn', node: l.to, from: l.id, to: m.id, len, pts, conflicts: new Set(),
        turn: Math.abs(cross) < 0.1 ? 'straight' : cross > 0 ? 'left' : 'right',
      };
      this.elements.push(c); this.conns.push(c); l.out.push(c.id); this.nodes[l.to].conns.push(c.id);
    }
    for (const n of this.nodes) for (const a of n.conns) for (const b of n.conns) {
      if (a >= b) continue;
      const A = this.elements[a] as Conn, B = this.elements[b] as Conn;
      let min = Infinity;
      for (const p of A.pts) for (const q of B.pts) min = Math.min(min, Math.hypot(p.x - q.x, p.z - q.z));
      if (min < 2.9) { A.conflicts.add(b); B.conflicts.add(a); }
    }
    if (spec.bays) this.addBays();
    this.lanes.forEach((l, k) => this.laneIx.set(l.id, k));
    this.hop = this.buildHops();
  }

  lane(id: number): Lane { return this.elements[id] as Lane; }
  conn(id: number): Conn { return this.elements[id] as Conn; }

  private addBays() {
    const node = (i: number, j: number) => j * NX + i;
    BLOCKS.forEach((row, bj) => row.forEach((block, bi) => {
      // The lane that has the block on its right runs clockwise seen from outside: S side goes west.
      const ends: Record<Side, [number, number]> = {
        S: [node(bi, bj), node(bi + 1, bj)], N: [node(bi + 1, bj + 1), node(bi, bj + 1)],
        W: [node(bi, bj + 1), node(bi, bj)], E: [node(bi + 1, bj), node(bi + 1, bj + 1)],
      };
      const cx = (nodeX(bi) + nodeX(bi + 1)) / 2, cz = (nodeZ(bj) + nodeZ(bj + 1)) / 2;
      for (const side of Object.keys(block.bays) as Side[]) {
        const [kind, label] = block.bays[side]!;
        const [p, q] = ends[side];
        const lane = this.lanes.find((l) => {
          const ok = (l.from === p && l.to === q) || (l.from === q && l.to === p);
          return ok && (cx - l.a.x) * l.right.x + (cz - l.a.z) * l.right.z > 0;
        })!;
        const s = lane.len / 2;
        const bay: Bay = {
          id: this.bays.length, kind, label, lane: lane.id, s, right: lane.right, reservedBy: null,
          pos: { x: lane.a.x + lane.dir.x * s + lane.right.x * BAY_LAT, z: lane.a.z + lane.dir.z * s + lane.right.z * BAY_LAT },
        };
        lane.bay = bay; this.bays.push(bay);
      }
    }));
  }

  /** Shortest next connector for every (lane, target lane), by reverse Dijkstra. */
  private buildHops(): Int16Array {
    const n = this.lanes.length, hop = new Int16Array(n * n).fill(-1);
    for (let t = 0; t < n; t++) {
      const dist = new Float64Array(n).fill(Infinity), done = new Uint8Array(n);
      dist[t] = 0;
      for (;;) {
        let u = -1;
        for (let k = 0; k < n; k++) if (!done[k] && dist[k] < Infinity && (u < 0 || dist[k] < dist[u])) u = k;
        if (u < 0) break;
        done[u] = 1;
        const target = this.lanes[u].id;
        for (const c of this.nodes[this.lanes[u].from].conns) {
          const cc = this.conn(c);
          if (cc.to !== target) continue;
          const p = this.laneIx.get(cc.from)!;
          const d = dist[u] + this.lanes[u].len + cc.len + (cc.turn === 'left' ? 8 : cc.turn === 'right' ? 3 : 0);
          if (d < dist[p]) { dist[p] = d; hop[p * n + t] = c; }
        }
      }
      // From the target lane itself: once round the block and back.
      let best = Infinity;
      for (const c of this.lanes[t].out) {
        const k = this.laneIx.get(this.conn(c).to)!;
        if (dist[k] < best) { best = dist[k]; hop[t * n + t] = c; }
      }
    }
    return hop;
  }

  nextHop(lane: number, target: number): number {
    return this.hop[this.laneIx.get(lane)! * this.lanes.length + this.laneIx.get(target)!];
  }

  /** Lanes to drive from `lane` to `target`, both included. */
  route(lane: number, target: number): number[] {
    const out = [lane];
    let cur = lane;
    do { cur = this.conn(this.nextHop(cur, target)).to; out.push(cur); } while (cur !== target && out.length < 200);
    return out;
  }

  point(el: Lane | Conn, s: number): Pt {
    if (el.kind === 'lane') return { x: el.a.x + el.dir.x * s, z: el.a.z + el.dir.z * s };
    const f = Math.max(0, Math.min(1, s / el.len)) * (el.pts.length - 1);
    const k = Math.min(el.pts.length - 2, Math.floor(f)), t = f - k, p = el.pts[k], q = el.pts[k + 1];
    return { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t };
  }
}

/** Cubic Bezier close to a circular arc, resampled to equal steps. */
function curve(a: Pt, da: Pt, b: Pt, db: Pt): Pt[] {
  const cross = Math.abs(da.x * db.z - da.z * db.x);
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const k = cross < 0.1 ? d / 3 : (d / Math.SQRT2) * 0.5523;
  const c1 = { x: a.x + da.x * k, z: a.z + da.z * k }, c2 = { x: b.x - db.x * k, z: b.z - db.z * k };
  const fine: Pt[] = [], acc = [0], N = 96, M = 24;
  for (let i = 0; i <= N; i++) {
    const t = i / N, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    fine.push({ x: w[0] * a.x + w[1] * c1.x + w[2] * c2.x + w[3] * b.x, z: w[0] * a.z + w[1] * c1.z + w[2] * c2.z + w[3] * b.z });
    if (i) acc.push(acc[i - 1] + Math.hypot(fine[i].x - fine[i - 1].x, fine[i].z - fine[i - 1].z));
  }
  const out: Pt[] = [];
  let k0 = 0;
  for (let i = 0; i <= M; i++) {
    const s = (acc[N] * i) / M;
    while (k0 < N - 1 && acc[k0 + 1] < s) k0++;
    const t = (s - acc[k0]) / (acc[k0 + 1] - acc[k0] || 1);
    out.push({ x: fine[k0].x + (fine[k0 + 1].x - fine[k0].x) * t, z: fine[k0].z + (fine[k0 + 1].z - fine[k0].z) * t });
  }
  return out;
}
