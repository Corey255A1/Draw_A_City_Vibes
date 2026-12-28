import { describe, expect, it } from 'vitest';
import { AIRPORT, nodeX, nodeZ } from '../src/city/Layout';
import { RoadGraph } from '../src/city/RoadGraph';
import { TrafficSim } from '../src/city/Traffic';
import { makeRng } from '../src/city/rng';
import { CarBehavior } from '../src/city/behaviors/ground';
import { DriveBehavior, type Ball, type Box, type DriveInput } from '../src/city/behaviors/drive';
import { Airspace, BalloonBehavior, HeliBehavior } from '../src/city/behaviors/hover';
import { Airport, PlaneBehavior } from '../src/city/behaviors/plane';
import type { Env } from '../src/city/behaviors/types';
import { VEHICLE_IDS, type VehicleId } from '../src/shared/types';

const rng = makeRng(3), graph = new RoadGraph();
const makeEnv = (): Env => ({ rng, graph, sim: new TrafficSim(graph, rng), emit() {} });
const at = (x: number, y: number, z: number, yaw = 0) => ({ x, y, z, yaw, pitch: 0, roll: 0 });
const go = (p: Partial<DriveInput>): DriveInput => ({ x: 0, y: 0, lift: 0, boost: false, ...p });
const make = (v: VehicleId, from = at(nodeX(2), 0, 0), solids: Box[] = [], balls: Ball[] = []) => new DriveBehavior(makeEnv(), { solids, pond: null, others: () => balls }, 'me', v, from);
const run = (b: DriveBehavior, input: DriveInput, s: number) => { b.input = input; for (let t = 0; t < s; t += 1 / 60) b.update(1 / 60); };

describe('driving by hand', () => {
  it('pushes forward, turns right with the stick, reverses and stops', () => {
    const b = make('car');
    run(b, go({ y: 1 }), 2); expect(b.pose.z).toBeGreaterThan(15); expect(b.pose.x).toBeCloseTo(nodeX(2), 3);
    run(b, go({ x: 1, y: 1 }), 0.6); expect(b.pose.yaw).toBeGreaterThan(0.6);
    run(b, go({}), 3); expect(b.speed).toBeCloseTo(0, 3);
    const z = b.pose.z; b.pose.yaw = 0; run(b, go({ y: -1 }), 1); expect(b.pose.z).toBeLessThan(z);
  });
  it('never enters a building, at any angle, speed or frame rate', () => {
    const wall: Box = { x0: -6, x1: 6, z0: 20, z1: 32, y1: 9 };
    for (const v of ['car', 'truck', 'bus', 'heli'] as const) for (const yaw of [-0.6, -0.2, 0, 0.3, 0.7]) for (const dt of [1 / 60, 0.05]) {
      const b = make(v, at(yaw * -18, v === 'heli' ? 4 : 0, 0, yaw), [wall]); b.input = go({ y: 1, boost: true });
      for (let t = 0; t < 6; t += dt) {
        b.update(dt);
        expect(b.pose.x > wall.x0 && b.pose.x < wall.x1 && b.pose.z > wall.z0 && b.pose.z < wall.z1, `${v} ${yaw} ${dt}`).toBe(false);
      }
    }
  });
  it('does not drive through other vehicles and stays inside the world', () => {
    const o = { x: nodeX(2), y: 0, z: 15, r: 1.2 }, b = make('truck', undefined, [], [o]); b.input = go({ y: 1, boost: true });
    for (let k = 0; k < 300; k++) { b.update(1 / 60); expect(Math.hypot(b.pose.x - o.x, b.pose.z - o.z)).toBeGreaterThan(2); }
    for (const v of VEHICLE_IDS) for (const yaw of [0, 1.6, 3.1, 4.7]) { const w = make(v, at(0, 0, 0, yaw)); run(w, go({ y: 1, lift: 1, boost: true }), 40); expect(Math.abs(w.pose.x)).toBeLessThan(215); expect(Math.abs(w.pose.z)).toBeLessThan(200); expect(w.pose.y).toBeLessThan(81); }
  });
  it('helicopter lifts off, lands on a roof and stays there', () => {
    const roof: Box = { x0: -8, x1: 8, z0: -8, z1: 8, y1: 20 }, b = make('heli', at(0, 30, 0), [roof]);
    run(b, go({ lift: -1 }), 5); expect(b.pose.y).toBeCloseTo(20, 2);
    run(b, go({}), 1); expect(b.pose.y).toBeCloseTo(20, 2);
    run(b, go({ lift: 1 }), 1); expect(b.pose.y).toBeGreaterThan(24);
  });
  it('plane takes off from the runway, clears a tower and lands again', () => {
    const tower: Box = { x0: 60, x1: 72, z0: AIRPORT.runwayZ - 8, z1: AIRPORT.runwayZ + 8, y1: 30 }, b = make('plane', at(-80, 0, AIRPORT.runwayZ, Math.PI / 2), [tower]);
    b.input = go({ y: 0.6 });
    for (let k = 0; k < 60 * 12; k++) { b.update(1 / 60); const p = b.pose; expect(p.y < tower.y1 && p.x > tower.x0 && p.x < tower.x1).toBe(false); }
    expect(b.pose.x).toBeGreaterThan(75); expect(b.pose.y).toBeGreaterThan(20);
    b.pose.x = -100; run(b, go({ y: -1 }), 9); expect(b.pose.y).toBeLessThan(0.2);
    run(b, go({}), 4); expect(b.speed).toBeCloseTo(0, 2);
  });
});

describe('sharing the road', () => {
  it('traffic stops for a driven vehicle parked in the lane, then carries on', () => {
    const env = makeEnv(), c = new CarBehavior(env, 'ai', 3.3), v = c.v!, lane = v.el as { len: number }, p = graph.point(v.el, Math.min(lane.len, v.s + 10));
    env.sim.obstacles = [{ ...p, r: 1.2 }];
    for (let t = 0; t < 12; t += 0.05) { env.sim.step(0.05); c.update(0.05); expect(Math.hypot(c.pose.x - p.x, c.pose.z - p.z)).toBeGreaterThan(2.3); }
    expect(v.v).toBe(0);
    env.sim.obstacles = []; const from = { ...c.pose };
    for (let t = 0; t < 40; t += 0.05) { env.sim.step(0.05); c.update(0.05); }
    expect(Math.hypot(c.pose.x - from.x, c.pose.z - from.z)).toBeGreaterThan(5);
  });
  it('flyers resume from wherever they were left and keep their airport and pads tidy', () => {
    const env = makeEnv(), port = new Airport(), air = new Airspace(AIRPORT.pads.map((p, id) => ({ id, label: 'pad', by: null, y: 0, ...p })), Airspace.meadowSpots());
    const from = at(nodeX(1), 0, nodeZ(1), 2);
    const plane = new PlaneBehavior(env, port, 'p'), heli = new HeliBehavior(env, air, 'h'), balloon = new BalloonBehavior(env, air, 'b');
    plane.resume(from); heli.resume(from); balloon.resume(from);
    expect(port.stands.every((s) => s === null)).toBe(true); expect(air.pads.concat(air.meadow).every((p) => p.by === null)).toBe(true);
    let last = { ...plane.pose }, landed = false;
    for (let t = 0; t < 400; t += 0.05) {
      port.time += 0.05; for (const b of [plane, heli, balloon]) b.update(0.05);
      expect(Math.hypot(plane.pose.x - last.x, plane.pose.y - last.y, plane.pose.z - last.z)).toBeLessThan(2.5); last = { ...plane.pose };
      landed ||= plane.state === 'parked';
      if (t > 25 && t < 26) { expect(heli.pose.y).toBeGreaterThan(20); expect(balloon.pose.y).toBeGreaterThan(15); }
    }
    expect(landed).toBe(true);
  });
});
