import { describe, expect, it } from 'vitest';
import { AIRPORT } from '../src/city/Layout';
import { RoadGraph } from '../src/city/RoadGraph';
import { TrafficSim } from '../src/city/Traffic';
import { makeRng } from '../src/city/rng';
import { BusBehavior, CarBehavior, TruckBehavior } from '../src/city/behaviors/ground';
import { Airspace, BalloonBehavior, HeliBehavior } from '../src/city/behaviors/hover';
import { Airport, PlaneBehavior } from '../src/city/behaviors/plane';
import type { Behavior, CityEvent, Env, Pad } from '../src/city/behaviors/types';

function world(seed = 7) {
  const rng = makeRng(seed), graph = new RoadGraph(), sim = new TrafficSim(graph, rng), events: CityEvent[] = [];
  const env: Env = { rng, graph, sim, emit: (e) => events.push(e) };
  const pads: Pad[] = [
    { id: 0, label: 'tower', by: null, x: 0, y: 20, z: -21 }, { id: 1, label: 'hospital', by: null, x: 0, y: 12, z: 63 },
    ...AIRPORT.pads.map((p, k) => ({ id: 2 + k, label: 'airport', by: null, y: 0, ...p })),
  ];
  return { env, sim, events, air: new Airspace(pads, Airspace.meadowSpots()), port: new Airport() };
}
function minPair<T extends Behavior>(bs: T[], idle: (b: T) => boolean) {
  let m = Infinity;
  for (let a = 0; a < bs.length; a++) for (let b = a + 1; b < bs.length; b++) {
    if (idle(bs[a]) && idle(bs[b])) continue;
    const p = bs[a].pose, q = bs[b].pose; m = Math.min(m, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
  }
  return m;
}

describe('behaviors', () => {
  it('24 buses all keep serving stops', () => {
    const w = world(), bs = Array.from({ length: 24 }, (_, k) => new BusBehavior(w.env, 'b' + k, 6));
    for (let t = 0; t < 900; t += 0.1) { w.sim.step(0.1); bs.forEach((b) => b.update(0.1)); }
    for (let k = 0; k < 24; k++) expect(w.events.filter((e) => e.type === 'busArrive' && e.id === 'b' + k).length, 'b' + k).toBeGreaterThan(3);
  });
  it('trucks alternate loading and delivering, cars visit shops', () => {
    const w = world(8), ts = Array.from({ length: 12 }, (_, k) => new TruckBehavior(w.env, 't' + k, 5)), cs = Array.from({ length: 12 }, (_, k) => new CarBehavior(w.env, 'c' + k, 3.2));
    const visited = new Set<string>();
    for (let t = 0; t < 900; t += 0.1) { w.sim.step(0.1); for (const b of [...ts, ...cs]) { b.update(0.1); if (b.status.startsWith('Visiting')) visited.add(b.id); } }
    expect(visited.size).toBe(12);
    for (const t of ts) {
      const e = w.events.filter((x): x is Extract<CityEvent, { type: 'crates' }> => x.type === 'crates' && x.id === t.id);
      expect(e.length, t.id).toBeGreaterThan(3);
      e.forEach((x, k) => { expect(x.load).toBe(k % 2 === 0); expect(w.env.graph.bays[x.bay].kind).toBe(x.load ? 'dock' : 'shop'); });
    }
  });
  it('one plane does the whole trip and moves smoothly', () => {
    const w = world(9), p = new PlaneBehavior(w.env, w.port, 'p');
    const states = new Set<string>(); let last = { ...p.pose };
    for (let t = 0; t < 400; t += 1 / 30) {
      w.port.time = t; p.update(1 / 30); states.add(p.state);
      expect(Math.hypot(p.pose.x - last.x, p.pose.y - last.y, p.pose.z - last.z), `${p.state} t=${t}`).toBeLessThan(1.3);
      expect(p.pose.y).toBeGreaterThan(-0.01);
      last = { ...p.pose };
    }
    for (const s of ['taxiOut', 'takeoff', 'climb', 'circuit', 'approach', 'land', 'taxiIn', 'parked']) expect([...states]).toContain(s);
  });
  it('24 planes share the runway without touching', () => {
    const w = world(10), ps = Array.from({ length: 24 }, (_, k) => new PlaneBehavior(w.env, w.port, 'p' + k));
    let min = Infinity, landings = 0; const took = new Set<string>(), was = new Map<string, string>();
    for (let t = 0; t < 2400; t += 0.05) {
      w.port.time = t;
      for (const p of ps) { p.update(0.05); if (p.state === 'takeoff') took.add(p.id); if (was.get(p.id) === 'land' && p.state === 'taxiIn') landings++; was.set(p.id, p.state); }
      expect(ps.filter((p) => ['taxiOut', 'takeoff', 'approach', 'land', 'taxiIn'].includes(p.state)).length).toBeLessThanOrEqual(1);
      min = Math.min(min, minPair(ps, () => false));
    }
    console.log('planes: min distance', min.toFixed(1), 'landings', landings, 'took off', took.size);
    expect(min).toBeGreaterThan(3); expect(landings).toBeGreaterThan(15);
  });
  it('a handful of planes never sit on the ground for long', () => {
    for (let seed = 20; seed < 26; seed++) {
      const w = world(seed), ps = Array.from({ length: 5 }, (_, k) => new PlaneBehavior(w.env, w.port, 'p' + k)), since = new Map<string, number>();
      let worst = 0;
      for (let t = 0; t < 1200; t += 0.05) { w.port.time = t; for (const p of ps) { p.update(0.05); if (p.state !== 'parked') since.set(p.id, t); worst = Math.max(worst, t - (since.get(p.id) ?? 0)); } }
      console.log('planes: worst wait', worst.toFixed(0)); expect(worst, `seed ${seed}`).toBeLessThan(130);
    }
  });
  it('24 helicopters and 24 balloons keep apart and keep landing', () => {
    const w = world(11), hs = Array.from({ length: 24 }, (_, k) => new HeliBehavior(w.env, w.air, 'h' + k)), bs = Array.from({ length: 24 }, (_, k) => new BalloonBehavior(w.env, w.air, 'b' + k));
    let mh = Infinity, mb = Infinity; const hl = new Set<string>(), bl = new Set<string>();
    for (let t = 0; t < 1500; t += 0.05) {
      for (const h of hs) { h.update(0.05); if (h.state === 'down') hl.add(h.id); }
      for (const b of bs) { b.update(0.05); if (b.state === 'down') bl.add(b.id); }
      if (t > 20) { mh = Math.min(mh, minPair(hs, (h) => h.landed)); mb = Math.min(mb, minPair(bs, (b) => b.landed)); }
    }
    console.log('heli min', mh.toFixed(1), 'landed', hl.size, '| balloon min', mb.toFixed(1), 'landed', bl.size);
    expect(mh).toBeGreaterThan(2.8); expect(mb).toBeGreaterThan(4.2);
    expect(hl.size).toBeGreaterThan(18); expect(bl.size).toBeGreaterThan(18);
  });
});
