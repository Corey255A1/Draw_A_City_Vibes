import { describe, expect, it } from 'vitest';
import { RoadGraph } from '../src/city/RoadGraph';
import { CYCLE, TrafficSim, type TrafficVehicle } from '../src/city/Traffic';
import { makeRng, pick } from '../src/city/rng';

/** Deepest overlap between vehicle rectangles (0.9 m half width), by circles along the body. */
function overlaps(sim: TrafficSim): string[] {
  const vs = [...sim.vehicles.values()].map((v) => {
    const p = sim.pose(v), c: [number, number][] = [];
    const r = 0.9, n = Math.max(2, Math.ceil(v.half / r));
    for (let k = 0; k < n; k++) { const t = -(v.half - r) + (2 * (v.half - r) * k) / (n - 1); c.push([p.x + Math.sin(p.heading) * t, p.z + Math.cos(p.heading) * t]); }
    return { v, c, p };
  });
  const bad: string[] = [];
  for (let a = 0; a < vs.length; a++) for (let b = a + 1; b < vs.length; b++) {
    if (Math.hypot(vs[a].p.x - vs[b].p.x, vs[a].p.z - vs[b].p.z) > 8) continue;
    for (const p of vs[a].c) for (const q of vs[b].c) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.55) {
      const d = (v: TrafficVehicle) => `${v.id}[${v.el.kind}${v.el.id} s=${v.s.toFixed(1)} ${v.mode} goal=${v.goal?.lane}]`;
      bad.push(`t=${sim.time.toFixed(1)} ${d(vs[a].v)} ${d(vs[b].v)}`); break;
    }
  }
  return bad;
}

describe('RoadGraph', () => {
  const g = new RoadGraph();
  it('drives on the right and every lane reaches every other', () => {
    for (const l of g.lanes) {
      const n = g.nodes[l.from];
      expect((l.a.x - n.x) * l.right.x + (l.a.z - n.z) * l.right.z).toBeGreaterThan(0);
      for (const m of g.lanes) {
        const r = g.route(l.id, m.id);
        expect(r[r.length - 1]).toBe(m.id);
        expect(r.length).toBeLessThan(18);
        for (let k = 1; k < r.length; k++) expect(g.lane(r[k - 1]).out.some((c) => g.conn(c).to === r[k])).toBe(true);
      }
    }
  });
  it('turn curves are smooth and meet their lanes', () => {
    for (const c of g.conns) {
      const a = g.lane(c.from), b = g.lane(c.to);
      expect(Math.hypot(c.pts[0].x - a.b.x, c.pts[0].z - a.b.z)).toBeLessThan(1e-6);
      expect(Math.hypot(c.pts[24].x - b.a.x, c.pts[24].z - b.a.z)).toBeLessThan(1e-6);
      for (let k = 2; k < c.pts.length; k++) {
        const u = [c.pts[k - 1].x - c.pts[k - 2].x, c.pts[k - 1].z - c.pts[k - 2].z], w = [c.pts[k].x - c.pts[k - 1].x, c.pts[k].z - c.pts[k - 1].z];
        const cos = (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u as [number, number]) * Math.hypot(...w as [number, number]));
        expect(cos).toBeGreaterThan(0.98);
      }
    }
  });
  it('has bays of every kind, on the block side', () => {
    for (const k of ['shop', 'bus', 'dock']) expect(g.bays.filter((b) => b.kind === k).length).toBeGreaterThanOrEqual(6);
    expect(new Set(g.bays.map((b) => b.lane)).size).toBe(g.bays.length);
  });
});

describe('TrafficSim', () => {
  it('never enters an intersection unless its light was green on claiming', () => {
    const sim = new TrafficSim(new RoadGraph(), makeRng(1));
    for (let k = 0; k < 20; k++) sim.add('v' + k, 3.2, 7);
    const was = new Map<string, boolean>();
    let entered = 0, waited = 0;
    for (let t = 0; t < 20 * 180; t++) {
      sim.step(0.05);
      for (const v of sim.vehicles.values()) {
        if (v.claimed && !was.get(v.id) && v.el.kind === 'lane') { expect(sim.light(v.el.to, v.el.axis)).toBe('green'); entered++; }
        if (v.el.kind === 'lane' && !v.claimed) { expect(v.s + v.half).toBeLessThanOrEqual(v.el.len + 1e-6); if (v.v === 0) waited++; }
        was.set(v.id, v.claimed);
      }
    }
    expect(entered).toBeGreaterThan(100);
    expect(waited).toBeGreaterThan(100);
  });
  it('keeps a following distance behind a slow leader', () => {
    const sim = new TrafficSim(new RoadGraph(), makeRng(2));
    for (let k = 0; k < 30; k++) sim.add('v' + k, 4, k % 2 ? 3 : 8);
    let min = Infinity;
    for (let t = 0; t < 20 * 120; t++) {
      sim.step(0.05);
      const vs = [...sim.vehicles.values()];
      for (const a of vs) for (const b of vs) if (a !== b && a.el === b.el && a.s > b.s) min = Math.min(min, a.s - b.s - a.half - b.half);
    }
    expect(min).toBeGreaterThan(0.2);
  });
  it('shows walkers a clear intersection once per cycle', () => {
    const sim = new TrafficSim(new RoadGraph(), makeRng(3));
    for (let k = 0; k < 36; k++) sim.add('v' + k, 3.2, 7);
    const seen = new Set<number>();
    for (let t = 0; t < (CYCLE * 4) / 0.1; t++) { sim.step(0.1); sim.graph.nodes.forEach((n) => { if (sim.canWalk(n.id)) seen.add(n.id); }); }
    expect(seen.size).toBe(sim.graph.nodes.length);
  });
  it('24 creations plus ambient run for 15 minutes with no overlaps and nobody stuck', () => {
    const rng = makeRng(4), g = new RoadGraph(), sim = new TrafficSim(g, rng);
    const lens = [3.2, 5, 6];
    for (let k = 0; k < 36; k++) expect(sim.add('v' + k, lens[k % 3], 6 + rng() * 2)).toBeTruthy();
    const parkedAt = new Map<string, number>(), last = new Map<string, { t: number; x: number; z: number }>();
    let visits = 0;
    const bad: string[] = [];
    for (let t = 0; t < 900; t += 0.1) {
      sim.step(0.1);
      for (const v of sim.vehicles.values()) {
        if (!v.goal && rng() < 0.02) sim.setGoal(v, pick(rng, g.bays));
        if (v.mode === 'parked') {
          if (!parkedAt.has(v.id)) { parkedAt.set(v.id, t); visits++; }
          if (t - parkedAt.get(v.id)! > 5) sim.depart(v);
        } else parkedAt.delete(v.id);
        const p = sim.pose(v), l = last.get(v.id);
        if (!l || Math.hypot(p.x - l.x, p.z - l.z) > 3) last.set(v.id, { t, x: p.x, z: p.z });
      }
      if (bad.length < 10) bad.push(...overlaps(sim));
    }
    expect(bad).toEqual([]);
    expect(visits).toBeGreaterThan(150);
    for (const [id, l] of last) expect(900 - l.t, id).toBeLessThan(75);
    expect([...sim.vehicles.values()].reduce((a, v) => a + v.hops, 0)).toBeLessThan(3);
  });
  it('escapes gridlock when a tiny town is stuffed full', () => {
    const g = new RoadGraph({ nx: 3, nz: 3, x: (i) => i * 34, z: (j) => j * 34, bays: false });
    const sim = new TrafficSim(g, makeRng(5));
    let n = 0;
    while (sim.add('v' + n, 5, 7)) n++;
    expect(n).toBeGreaterThanOrEqual(g.lanes.length);
    const dist = new Map<string, number>();
    for (let t = 0; t < 600; t += 0.1) { sim.step(0.1); if (t > 300) for (const v of sim.vehicles.values()) dist.set(v.id, (dist.get(v.id) ?? 0) + v.v * 0.1); }
    for (const [, d] of dist) expect(d).toBeGreaterThan(20);
  });
});
