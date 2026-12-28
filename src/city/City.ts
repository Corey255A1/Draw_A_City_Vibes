import {
  Color3, Color4, DirectionalLight, Engine, HemisphericLight, Plane, PointerEventTypes, Scene, SceneInstrumentation, ShadowGenerator, Vector3,
  type AbstractMesh,
} from '@babylonjs/core';
import { loadTemplate } from '../shared/loadTemplate';
import { makeDemoTexture } from '../shared/demoTexture';
import { VEHICLE_IDS, type Creation, type VehicleId } from '../shared/types';
import { VehicleFactory, type VehicleModel } from '../vehicles/VehicleFactory';
import { Ambient } from './Ambient';
import { CityAudio } from './Audio';
import { AIRPORT, CITY_X, CITY_Z, MEADOW } from './Layout';
import { CameraRig, type CameraMode, type FollowTarget } from './CameraRig';
import { Fx } from './Fx';
import { Kit, cityMaterials } from './Kit';
import { People } from './People';
import { RoadGraph } from './RoadGraph';
import { patchShadowShader } from './shaderPatch';
import { TrafficSim } from './Traffic';
import { HORIZON, buildWorld, type WorldInfo } from './World';
import { BusBehavior, CarBehavior, TruckBehavior } from './behaviors/ground';
import { Airspace, BalloonBehavior, HeliBehavior } from './behaviors/hover';
import { Airport, PlaneBehavior } from './behaviors/plane';
import { DriveBehavior, type Ball, type DriveInput, type DriveWorld } from './behaviors/drive';
import type { Behavior, CityEvent, Env, Pose } from './behaviors/types';
import { SplitView } from './SplitView';
import { angleDelta, clamp, makeRng, smooth, type Rng } from './rng';

export interface CityOptions { onProgress?: (fraction: number) => void; seed?: number; quality?: 'high' | 'low'; ambientVehicles?: number }
type Events = { select: (id: string | null) => void; camera: (mode: CameraMode) => void; status: (s: { id: string; text: string }) => void; drivers: (ids: string[]) => void };

interface Actor {
  id: string; vehicle: VehicleId; name: string; ambient: boolean; model: VehicleModel; beh: Behavior;
  drop: number; landed: boolean; status: string; banner: { mesh: AbstractMesh; dispose(): void } | null; bannerT: number; seed: number;
  /** Hop from where a driver let go to where it carries on. */
  glide: { from: Pose; t: number; T: number; up: number } | null;
  /** Rising out of a real sheet of paper (AR), then flying into the city. */
  emerge: (Origin & { t: number; size: number }) | null;
}

/** A sheet lying in the room, in city units. */
export interface Origin { x: number; y: number; z: number; yaw: number; width: number }
const RISE = 1.8, FLY = 2.4;

const LENGTH: Record<VehicleId, number> = { car: 3.3, truck: 5.2, bus: 6.2, plane: 6.5, heli: 5, balloon: 4 };
const PALETTES = [
  ['#ff6b6b', '#ffd166', '#4ecdc4', '#ffffff'], ['#4cc9f0', '#f72585', '#ffe45c', '#ffffff'], ['#7bd88f', '#ff9f1c', '#5f6cff', '#ffffff'], ['#ffb3d1', '#7c5cff', '#8ee3ef', '#ffffff'], ['#ffd166', '#3d8bff', '#ff5d8f', '#ffffff'],
];

/** Height above the ground, and squash, of a toy dropped at t = 0. */
function bounce(t: number): { y: number; hit: boolean } {
  const T = 0.85, H = 26;
  if (t < T) return { y: H * (1 - (t / T) ** 2), hit: false };
  let u = t - T;
  for (const [h, d] of [[2.6, 0.62], [0.7, 0.34]] as const) { if (u < d) { const k = u / d; return { y: 4 * h * k * (1 - k), hit: true }; } u -= d; }
  return { y: 0, hit: true };
}
const DROP_END = 0.85 + 0.62 + 0.34;
/** Without news from the controls for this long, the vehicle drives itself again. */
const DRIVE_TIMEOUT = 2.5;

export class City {
  readonly scene: Scene;
  /** Simulation speed, for tests and demos. */
  timeScale = 1;
  private actors = new Map<string, Actor>(); private leaving: { model: VehicleModel; t: number; y: number }[] = []; private order: string[] = []; private pending = new Set<string>();
  private listeners: { [K in keyof Events]: Set<Events[K]> } = { select: new Set(), camera: new Set(), status: new Set(), drivers: new Set() };
  private driving = new Map<string, { beh: DriveBehavior; quiet: number }>(); private split!: SplitView; private driveWorld!: DriveWorld;
  private rig!: CameraRig; private world!: WorldInfo; private people!: People; private ambient!: Ambient; private fx!: Fx; private audio = new CityAudio();
  private env!: Env; private air!: Airspace; private port = new Airport(); private shadows: ShadowGenerator | null = null; private factory!: VehicleFactory;
  private origins = new Map<string, Origin>();
  private ar = false;
  /** The part of the world that AR mode shows: the town, its airport, the meadow and a bit of beach. */
  readonly board = { x0: MEADOW.x - MEADOW.r - 4, x1: CITY_X + 12, z0: -CITY_Z - 34, z1: AIRPORT.runwayZ + 14 };
  private followId: string | null = null; private tourIx = 0; private instr: SceneInstrumentation; private sun: DirectionalLight | null = null; private slow = 0; private uptime = 0; private sharp = 1; private onResize = () => this.engine.resize();

  private constructor(readonly engine: Engine, private rng: Rng, private quality: 'high' | 'low') {
    this.scene = new Scene(engine); this.instr = new SceneInstrumentation(this.scene);
    this.scene.skipPointerMovePicking = true; this.scene.clearColor = HORIZON;
  }

  static async create(canvas: HTMLCanvasElement, opts: CityOptions = {}): Promise<City> {
    const q = new URLSearchParams(location.search), seed = opts.seed ?? (Number(q.get('seed')) || Math.floor(Math.random() * 1e9) + 1);
    const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
    const quality = opts.quality ?? (q.get('quality') as 'high' | 'low' | null) ?? (phone ? 'low' : 'high');
    const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false, powerPreference: 'high-performance' }, false);
    const city = new City(engine, makeRng(seed), quality);
    await city.load(canvas, opts);
    return city;
  }

  private async load(canvas: HTMLCanvasElement, opts: CityOptions) {
    const { scene, engine, rng } = this, prog = (f: number) => opts.onProgress?.(Math.min(1, f));
    this.sharp = this.quality === 'low' ? 1.25 : 1; engine.setHardwareScalingLevel(this.sharp / Math.min(devicePixelRatio || 1, this.quality === 'low' ? 1.6 : 1.5));
    const kit = await Kit.load(scene, (f) => prog(f * 0.5));
    this.factory = new VehicleFactory(scene);
    for (const [k, id] of VEHICLE_IDS.entries()) { try { await this.factory.preload([id]); } catch (e) { console.warn(`[city] vehicle ${id} unavailable`, e); } prog(0.5 + (0.2 * (k + 1)) / 6); }

    const hemi = new HemisphericLight('sky', new Vector3(0, 1, 0), scene); hemi.intensity = 0.74; hemi.groundColor = new Color3(0.72, 0.7, 0.76); hemi.specular = Color3.Black();
    const sun = new DirectionalLight('sun', new Vector3(0.42, -0.78, 0.5).normalize(), scene); sun.intensity = 0.58; sun.diffuse = new Color3(1, 0.96, 0.86); sun.position = new Vector3(-120, 220, -140);
    scene.fogMode = Scene.FOGMODE_LINEAR; scene.fogColor = new Color3(HORIZON.r, HORIZON.g, HORIZON.b); scene.fogStart = 260; scene.fogEnd = 820;

    const graph = new RoadGraph(), sim = new TrafficSim(graph, rng), mats = cityMaterials(scene);
    this.world = buildWorld(scene, kit, mats, graph, rng);
    this.fx = new Fx(scene, kit, mats);
    this.env = { rng, graph, sim, emit: (e) => this.handle(e) };
    this.air = new Airspace(this.world.pads, Airspace.meadowSpots());
    this.people = new People(scene, kit, mats, graph, sim, rng, this.quality === 'low' ? 44 : 84, this.quality === 'low' ? 1 : 2);
    this.ambient = new Ambient(scene, kit, mats, graph, sim, this.world, rng, this.fx);
    this.rig = new CameraRig(scene, canvas, this.world.solids);
    this.split = new SplitView(scene, this.rig.cam, this.world.solids);
    this.driveWorld = { solids: this.world.solids, pond: this.world.ducks, others: (id) => this.others(id) };
    this.rig.onUserMode = (m) => this.emit('camera', m);
    this.rig.target = () => this.targetOf(this.followId);
    this.rig.nextCreation = () => { const ids = this.order.length ? this.order : [...this.actors.keys()]; if (!ids.length) return null; const id = ids[this.tourIx++ % ids.length]; return () => this.targetOf(id); };

    if (q('shadows') !== '0') {
      // One map that follows the view: a third of the draw calls of cascades.
      patchShadowShader();
      const low = this.quality === 'low', sg = new ShadowGenerator(low ? 2048 : 4096, sun);
      sun.autoUpdateExtends = false; sun.autoCalcShadowZBounds = false; sun.shadowMinZ = 1; sun.shadowMaxZ = 700;
      sg.usePercentageCloserFiltering = true; sg.filteringQuality = low ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_MEDIUM; sg.bias = 0.0012; sg.normalBias = 0.02; sg.darkness = 0.12;
      for (const m of [...this.world.casters, ...this.people.meshes, ...this.fx.casters, ...this.ambient.casters.map((c) => c.mesh)]) sg.addShadowCaster(m, false);
      this.shadows = sg; this.sun = sun;
    }
    prog(0.75);
    await this.spawnAmbient(opts.ambientVehicles ?? (this.quality === 'low' ? 7 : 12), (f) => prog(0.75 + 0.25 * f));

    scene.onPointerObservable.add((p) => { if (p.type === PointerEventTypes.POINTERTAP) this.tap(); });
    addEventListener('resize', this.onResize);
    engine.runRenderLoop(() => this.frame());
    await scene.whenReadyAsync();
    prog(1);
    function q(k: string) { return new URLSearchParams(location.search).get(k); }
  }

  /** Neighbours, delivery vans and so on, in flat paint so drawings stand out. */
  private async spawnAmbient(n: number, prog: (f: number) => void) {
    const kinds: VehicleId[] = ['car', 'car', 'truck', 'car', 'bus', 'car'], tex = new Map<string, HTMLCanvasElement>();
    const list: VehicleId[] = Array.from({ length: n }, (_, k) => kinds[k % kinds.length]);
    list.push('plane', 'heli', 'balloon');
    for (const [k, id] of list.entries()) {
      const variant = id === 'car' ? k % 4 : k % 2, key = id + variant;
      try {
        let c = tex.get(key);
        if (!c) {
          const t = await loadTemplate(id), pal = PALETTES[(variant * 2 + VEHICLE_IDS.indexOf(id)) % PALETTES.length], names = [...new Set(t.template.regions.filter((r) => !r.fixed).map((r) => r.name))];
          const colors: Record<string, string> = {};
          names.forEach((nm, i) => { colors[nm] = /window|glass|wind/.test(nm) ? '#cdeeff' : /light/.test(nm) ? '#fff3b0' : pal[i % pal.length]; });
          tex.set(key, (c = shrink(makeDemoTexture(t, colors), 1024)));
          await new Promise((r) => setTimeout(r));
        }
        this.spawn({ id: `ambient-${k}`, vehicle: id, name: '', ambient: true }, c, false);
      } catch (e) { console.warn(`[city] no ambient ${id}`, e); }
      prog((k + 1) / list.length);
    }
  }

  private behavior(id: string, v: VehicleId, near?: { x: number; z: number }): Behavior {
    const L = LENGTH[v];
    switch (v) {
      case 'car': return new CarBehavior(this.env, id, L, near);
      case 'truck': return new TruckBehavior(this.env, id, L, near);
      case 'bus': return new BusBehavior(this.env, id, L, near);
      case 'plane': return new PlaneBehavior(this.env, this.port, id);
      case 'heli': return new HeliBehavior(this.env, this.air, id);
      case 'balloon': return new BalloonBehavior(this.env, this.air, id);
    }
  }
  private spawn(a: { id: string; vehicle: VehicleId; name: string; ambient: boolean }, texture: string | HTMLCanvasElement, arrive: boolean): Actor {
    const model = this.factory.create(a.vehicle, texture);
    for (const m of model.meshes) { m.isPickable = false; m.receiveShadows = true; this.shadows?.addShadowCaster(m, false); }
    const beh = this.behavior(a.id, a.vehicle, arrive ? { x: 0, z: -21 } : undefined);
    let seed = 0; for (const c of a.id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
    const actor: Actor = { ...a, model, beh, drop: arrive ? 0 : DROP_END, landed: !arrive, status: '', banner: null, bannerT: 0, seed, glide: null, emerge: null };
    if (arrive) beh.hold = true;
    this.actors.set(a.id, actor);
    this.pose(actor, 0);
    return actor;
  }

  // ---- public API ---------------------------------------------------------
  async addCreation(c: Creation, opts: { arrive?: boolean } = {}): Promise<void> {
    if (this.actors.has(c.id) || this.pending.has(c.id)) return;
    this.pending.add(c.id);
    try {
      await this.factory.preload([c.vehicle]);
      const texture = await this.texture(c.textureUrl);
      if (!this.pending.has(c.id)) return;            // removed while loading
      const origin = opts.arrive ? this.origins.get(c.id) : undefined;
      this.origins.delete(c.id);
      const a = this.spawn({ id: c.id, vehicle: c.vehicle, name: c.name, ambient: false }, texture, !!opts.arrive);
      this.order.push(c.id);
      if (origin) this.startEmerging(a, origin);
      if (opts.arrive) { a.bannerT = 9; this.follow(c.id); }
    } finally { this.pending.delete(c.id); }
  }
  /** When this creation arrives, have it rise out of a sheet in the room instead of dropping in. */
  emergeFrom(id: string, origin: Origin): void { this.origins.set(id, origin); }
  private startEmerging(a: Actor, o: Origin) {
    a.drop = DROP_END; a.landed = true; a.beh.hold = true;
    a.emerge = { ...o, t: 0, size: clamp((o.width * 0.75) / LENGTH[a.vehicle], 0.2, 80) };
    this.pose(a, 0);
  }
  /** Decode first so vehicles never appear unpainted; phones get a smaller copy. */
  private async texture(url: string): Promise<string | HTMLCanvasElement> {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url; await img.decode();
    return this.quality === 'low' ? shrink(img, 1024) : url;
  }
  removeCreation(id: string): void {
    this.pending.delete(id);
    const a = this.actors.get(id); if (!a || a.ambient) return;
    this.actors.delete(id); this.order = this.order.filter((o) => o !== id);
    if (this.driving.delete(id)) this.driversChanged();
    a.beh.dispose(); a.banner?.dispose();
    const p = a.model.root.position; this.fx.ring(p.x, p.y, p.z, a.model.radius * 0.7);
    this.leaving.push({ model: a.model, t: 0, y: p.y });
    if (this.followId === id) { this.followId = null; this.emit('select', null); if (this.rig.mode === 'follow') this.setCameraMode('orbit'); }
  }
  has(id: string) { return this.pending.has(id) || (this.actors.has(id) && !this.actors.get(id)!.ambient); }
  follow(id: string | null): void {
    if (id !== null && !this.actors.has(id)) return;
    const changed = id !== this.followId;
    this.followId = id;
    if (id === null) { if (changed) this.emit('select', null); if (this.rig.mode === 'follow') this.setCameraMode('orbit'); return; }
    const a = this.actors.get(id)!; a.bannerT = Math.max(a.bannerT, 5);
    if (changed) this.emit('select', id);
    this.emit('status', { id, text: a.status || a.beh.status });
    if (this.rig.mode === 'follow') this.rig.retarget(); else this.setCameraMode('follow');
  }
  /** Steer a creation. Call at least twice a second; it drives itself again after `null` or silence. */
  drive(id: string, input: DriveInput | null): boolean {
    const a = this.actors.get(id), d = this.driving.get(id);
    if (!input) { if (d) this.letGo(id); return true; }
    if (!a || a.ambient) return false;
    if (d) { d.beh.input = input; d.quiet = 0; return true; }
    const from = { ...a.beh.pose };
    a.beh.dispose(); a.drop = DROP_END; a.landed = true; a.glide = null; a.emerge = null;
    const beh = new DriveBehavior(this.env, this.driveWorld, id, a.vehicle, from); beh.input = input;
    a.beh = beh; this.driving.set(id, { beh, quiet: 0 });
    this.follow(id); this.driversChanged();
    return true;
  }
  honk(id: string): void { this.actors.get(id)?.beh.poke(); }
  get drivers(): string[] { return [...this.driving.keys()]; }
  private letGo(id: string) {
    const a = this.actors.get(id); if (!this.driving.delete(id) || !a) return;
    const from = { ...a.beh.pose }; a.beh.dispose();
    a.beh = this.behavior(id, a.vehicle, from); a.beh.resume?.(from);
    const to = a.beh.pose, d = to.y < -10 ? 0 : Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z), ground = a.vehicle === 'car' || a.vehicle === 'truck' || a.vehicle === 'bus';
    if (d > 0.3) a.glide = { from, t: 0, T: clamp(d / 22, 0.6, 2.5), up: ground ? Math.min(18, d * 0.5) : 0 };
    this.driversChanged();
  }
  private driversChanged() {
    const ids = this.drivers; if (!this.ar) this.split.set(ids); this.rig.setKeys(!ids.length);
    if (ids.length && !ids.includes(this.followId ?? '')) this.follow(ids[0]);
    this.emit('drivers', ids);
  }
  /** Everything a driven vehicle can bump into, as balls. */
  private others(id: string): Ball[] {
    const out: Ball[] = [];
    for (const a of this.actors.values()) {
      if (a.id === id || a.drop < DROP_END || a.glide || a.emerge) continue;
      const p = a.beh.pose, long = LENGTH[a.vehicle] / 2 - 1, r = a.vehicle === 'balloon' ? 2 : 1.15;
      if (long < 0.5 || a.vehicle === 'balloon') { out.push({ x: p.x, y: p.y, z: p.z, r }); continue; }
      for (const k of long > 1.4 ? [-long, 0, long] : [-long, long]) out.push({ x: p.x + Math.sin(p.yaw) * k, y: p.y, z: p.z + Math.cos(p.yaw) * k, r });
    }
    return out;
  }
  setCameraMode(m: CameraMode): void {
    if (m === 'follow' && !this.followId) { const id = this.order[this.order.length - 1]; if (id) this.follow(id); return; }
    if (m === this.rig.mode && m !== 'tour') return;
    this.rig.setMode(m); this.emit('camera', m);
  }
  get cameraMode(): CameraMode { return this.rig.mode; }
  setMuted(m: boolean): void { this.audio.setMuted(m); }
  get activeIds(): string[] { return [...this.order]; }
  statusOf(id: string): string { return this.actors.get(id)?.beh.status ?? ''; }
  on<K extends keyof Events>(ev: K, cb: Events[K]): () => void { this.listeners[ev].add(cb); return () => this.listeners[ev].delete(cb); }
  private emit<K extends keyof Events>(ev: K, ...args: Parameters<Events[K]>) { for (const cb of this.listeners[ev]) (cb as (...a: unknown[]) => void)(...args); }
  stats() { return { fps: Math.round(this.engine.getFps()), drawCalls: this.instr.drawCallsCounter.current, tilt: this.rig.cam.beta }; }
  dispose() { removeEventListener('resize', this.onResize); this.audio.stop(); this.engine.stopRenderLoop(); this.scene.dispose(); this.engine.dispose(); }

  // ---- events from behaviors ------------------------------------------------
  private handle(e: CityEvent) {
    if (e.type === 'puff') { this.fx.puff(e.x, e.y, e.z, e.color, e.size); return; }
    const a = this.actors.get(e.id); if (!a) return;
    const p = a.model.root.position;
    if (e.type === 'honk') {
      const d = Vector3.Distance(p, this.eye());
      this.audio.honk(a.vehicle, a.seed, clamp(1.15 - d / 130, 0, 1));
      if (a.vehicle !== 'balloon') this.fx.beep(p.x, p.y + a.model.height + 1.1, p.z);
    } else if (e.type === 'busArrive') this.people.busAt(this.env.graph.bays[e.bay]);
    else if (e.type === 'crates') {
      const b = this.env.graph.bays[e.bay], along = { x: -b.right.z, z: b.right.x };
      for (let k = 0; k < 4; k++) {
        const pile = { x: b.pos.x + b.right.x * 4.1 - along.x * (k - 1.5) * 0.6, y: 0.4, z: b.pos.z + b.right.z * 4.1 - along.z * (k - 1.5) * 0.6 };
        const truck = () => { const q = a.model.root.position, y = a.beh.pose.yaw; return { x: q.x - Math.sin(y) * 0.9, y: 1.3, z: q.z - Math.cos(y) * 0.9 }; };
        if (e.load) this.fx.crate(pile, truck, 0.8 + k * 1.05); else this.fx.crate(truck(), () => pile, 0.8 + k * 1.05);
      }
    }
  }

  // ---- per frame --------------------------------------------------------------
  private targetOf(id: string | null): FollowTarget | null {
    const a = id === null ? null : this.actors.get(id); if (!a) return null;
    const p = a.model.root.position; return { x: p.x, y: Math.max(0, a.landed ? p.y : a.beh.pose.y), z: p.z, yaw: a.beh.pose.yaw, height: a.model.height, radius: a.model.radius, chase: this.driving.has(a.id) };
  }
  private pose(a: Actor, dt: number) {
    if (a.emerge) return this.poseEmerging(a, dt);
    let q: Pose = a.beh.pose; const r = a.model.root;
    if (a.glide) {
      const g = a.glide; g.t += dt; const u = smooth(g.t / g.T), f = g.from;
      if (g.t >= g.T) a.glide = null;
      else q = { x: f.x + (q.x - f.x) * u, y: f.y + (q.y - f.y) * u + 4 * g.up * u * (1 - u), z: f.z + (q.z - f.z) * u, yaw: f.yaw + angleDelta(f.yaw, q.yaw) * u, pitch: q.pitch, roll: q.roll };
    }
    let y = q.y;
    if (a.drop < DROP_END) {
      a.drop += dt; const b = bounce(a.drop); y += b.y;
      if (b.hit && !a.landed) { a.landed = true; this.fx.burst(q.x, q.y + 1.5, q.z); this.fx.ring(q.x, q.y, q.z, a.model.radius); this.audio.pop(); }
      if (a.drop >= DROP_END) a.beh.hold = false;
    }
    r.position.set(q.x, y, q.z);
    r.rotation.set(-q.pitch, q.yaw, -(q.roll + (a.beh.spin ?? 0)));
    const sq = a.landed && a.drop < DROP_END ? 1 - 0.22 * Math.max(0, 1 - Math.abs(a.drop - 0.9) / 0.12) : 1;
    r.scaling.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
  }
  private poseEmerging(a: Actor, dt: number) {
    const e = a.emerge!, r = a.model.root, q = a.beh.pose;
    if (e.t === 0 && dt > 0) { this.fx.burst(e.x, e.y + 1, e.z, 60); this.audio.pop(); }
    e.t += dt;
    if (e.t < RISE) {
      // Stands up out of the paper with a little overshoot, turning to show off.
      const u = e.t / RISE, v = u - 1, up = Math.max(0.02, 1 + 2.7 * v * v * v + 1.7 * v * v);
      r.position.set(e.x, e.y, e.z); r.rotation.set(0, e.yaw + smooth(u) * Math.PI * 2, 0);
      r.scaling.set(e.size, e.size * up, e.size);
      return;
    }
    const u = smooth(Math.min(1, (e.t - RISE) / FLY)), y = Math.max(0, q.y);
    const hop = Math.min(45, Math.hypot(q.x - e.x, q.z - e.z) * 0.3);
    r.position.set(e.x + (q.x - e.x) * u, e.y + (y - e.y) * u + 4 * hop * u * (1 - u), e.z + (q.z - e.z) * u);
    r.rotation.set(0, e.yaw + angleDelta(e.yaw, q.yaw) * u, 0);
    r.scaling.setAll(e.size + (1 - e.size) * u);
    if (e.t >= RISE + FLY) { a.emerge = null; a.beh.hold = false; this.fx.ring(q.x, y, q.z, a.model.radius); this.audio.pop(); }
  }
  private tap() {
    const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, null, this.rig.cam);
    this.tapRay(ray.origin, ray.direction);
  }
  /** Poke whatever vehicle is along this ray, and follow it if it is one of ours. */
  tapRay(origin: Vector3, direction: Vector3): void {
    let best: Actor | null = null, near = Infinity;
    const v = new Vector3(), slack = this.ar ? 0.035 : 0.022;
    for (const a of this.actors.values()) {
      const p = a.model.root.position; v.set(p.x, p.y + a.model.height / 2, p.z).subtractInPlace(origin);
      const t = Vector3.Dot(v, direction); if (t < 0 || t > near) continue;
      const miss = Math.sqrt(Math.max(0, v.lengthSquared() - t * t));
      if (miss < Math.max(a.model.radius * 0.8, t * slack)) { best = a; near = t; }
    }
    if (!best) return;
    best.beh.poke();
    if (!best.ambient) this.follow(best.id);
  }

  // ---- augmented reality ----------------------------------------------------
  private eye(): Vector3 { return this.ar && this.scene.activeCamera ? this.scene.activeCamera.globalPosition : this.rig.cam.position; }
  /** Show only the town, on top of the real world. Call before the XR session takes over the camera.
   *  There is no way back: reload the page. */
  enterAr(): void {
    this.ar = true;
    const scene = this.scene, b = this.board;
    scene.fogMode = Scene.FOGMODE_NONE;
    scene.clearColor = new Color4(0, 0, 0, 0);
    scene.getMeshByName('sky')?.setEnabled(false);
    this.split.set([]);
    // Cut the world off at the edges of the board. Vehicles and effects stay whole, wherever they are.
    const whole = new Set([...this.actors.values()].flatMap((a) => a.model.meshes.map((m) => m.material)));
    for (const m of scene.materials) {
      if (whole.has(m) || ['puff', 'confetti', 'banner', 'beep'].includes(m.name)) continue;
      m.clipPlane = new Plane(1, 0, 0, -b.x1); m.clipPlane2 = new Plane(-1, 0, 0, b.x0);
      m.clipPlane3 = new Plane(0, 0, 1, -b.z1); m.clipPlane4 = new Plane(0, 0, -1, b.z0);
    }
    if (this.sun && this.shadows) {
      // The viewer walks around, so one shadow map covers the whole board.
      const sun = this.sun, half = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2;
      sun.orthoLeft = sun.orthoBottom = -half; sun.orthoRight = sun.orthoTop = half;
      sun.position = new Vector3((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2).subtract(sun.direction.scale(350));
    }
  }

  /** One simulation step; `advance` can run many without drawing. */
  private step(dt: number) {
    this.port.time += dt;
    for (const [id, d] of this.driving) if ((d.quiet += dt) > DRIVE_TIMEOUT) this.letGo(id);
    const near: { x: number; z: number; r: number }[] = [];
    for (const [id, d] of this.driving) {
      const p = d.beh.pose, L = LENGTH[this.actors.get(id)!.vehicle] / 2 - 1; if (p.y > 2) continue;
      for (const k of [-L, 0, L]) near.push({ x: p.x + Math.sin(p.yaw) * k, z: p.z + Math.cos(p.yaw) * k, r: 1.2 });
    }
    this.env.sim.obstacles = near;
    this.env.sim.step(dt);
    this.fx.hanging.length = 0;
    for (const a of this.actors.values()) {
      a.beh.update(dt); this.pose(a, dt);
      a.model.animate(dt, a.beh.distance, a.beh.power);
      if (a.beh.carrying) this.fx.hanging.push({ x: a.beh.pose.x, y: a.beh.pose.y, z: a.beh.pose.z, yaw: a.beh.pose.yaw });
      if (a.beh.status !== a.status) { a.status = a.beh.status; if (!a.ambient) this.emit('status', { id: a.id, text: a.status }); }
      if (this.split.active && this.driving.has(a.id)) a.bannerT = 2;
      if (a.bannerT > 0 && a.id !== this.followId) a.bannerT -= dt;
      else if (a.bannerT > 0 && this.rig.mode === 'follow') a.bannerT = Math.max(1, a.bannerT - dt);
      else if (a.bannerT > 0) a.bannerT -= dt;
    }
    this.leaving = this.leaving.filter((l) => {
      l.t += dt; const u = l.t / 0.8;
      if (u >= 1) { l.model.dispose(); return false; }
      const r = l.model.root; r.position.y = l.y + u * u * 7; r.rotation.y += dt * 14; r.scaling.setAll(1 - u * u); return true;
    });
    this.people.update(dt, near); this.ambient.update(dt); this.fx.update(dt);
  }
  advance(seconds: number, dt = 1 / 20) { for (let t = 0; t < seconds; t += dt) this.step(dt); }

  private frame() {
    const real = Math.min(0.1, this.engine.getDeltaTime() / 1000);
    let left = real * this.timeScale; while (left > 1e-6) { const d = Math.min(0.05, left); this.step(d); left -= d; }
    if (!this.ar) { this.rig.update(real); this.split.update(real, (id) => this.targetOf(id)); this.aimShadows(); }
    this.banners();
    const f = this.rig.mode === 'follow' && this.followId ? this.actors.get(this.followId) : null;
    this.audio.update(real, f ? { id: f.vehicle, power: f.beh.power } : null);
    if (!this.ar) this.adapt(real);
    this.scene.render();
  }
  /** Keep the shadow map around what the camera looks at, moving in whole texels so edges do not crawl. */
  private aimShadows() {
    const sun = this.sun; if (!sun || !this.shadows) return;
    const c = this.rig.cam, max = this.quality === 'low' ? 90 : 240;
    let r = c.radius, mid: { x: number; z: number } | null = null;
    if (this.split.active) {
      // One map has to serve every pane, so cover all the drivers.
      const ps = [...this.driving.values()].map((d) => d.beh.pose), xs = ps.map((p) => p.x), zs = ps.map((p) => p.z);
      mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
      r = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 40;
    }
    const half = [32, 50, 80, 125, 180, 240].find((h) => h >= r * 1.15 || h >= max) ?? max;
    sun.orthoLeft = sun.orthoBottom = -half; sun.orthoRight = sun.orthoTop = half;
    // Look a little past the target: that is where most of the screen is.
    const k = Math.min(r * 0.45, half * 0.4), x = mid ? mid.x : c.target.x - Math.cos(c.alpha) * k, z = mid ? mid.z : c.target.z - Math.sin(c.alpha) * k;
    const step = (2 * half) / this.shadows.mapSize, d = sun.direction, right = Vector3.Cross(Vector3.Up(), d).normalize(), up = Vector3.Cross(d, right);
    const p = new Vector3(x, 0, z), u = Math.round(Vector3.Dot(p, right) / step) * step, v = Math.round(Vector3.Dot(p, up) / step) * step;
    sun.position = right.scale(u).addInPlace(up.scale(v)).addInPlace(d.scale(Vector3.Dot(p, d) - 350));
  }
  private banners() {
    const cam = this.eye();
    for (const a of this.actors.values()) {
      if (a.ambient || !a.name.trim()) continue;
      if (a.bannerT <= 0) { if (a.banner) { a.banner.dispose(); a.banner = null; } continue; }
      a.banner ??= this.fx.banner(a.name.trim());
      const p = a.model.root.position, m = a.banner.mesh, d = Vector3.Distance(cam, p), s = (this.split.active ? 1.1 : clamp(d * 0.075, 0.9, 9)) * Math.min(1, a.bannerT * 3);
      m.position.set(p.x, p.y + a.model.height + 0.5 + s * 0.55, p.z); m.scaling.setAll(Math.max(0.01, s));
    }
  }
  /** Trade sharpness, then shadows, for speed on weak devices. */
  private adapt(dt: number) {
    if ((this.uptime += dt) < 6 || document.hidden) return;
    const fps = this.engine.getFps(); this.slow = fps < 27 ? this.slow + dt : Math.max(0, this.slow - dt * 0.5);
    if (this.slow < 4) return;
    this.slow = 0;
    if (this.sharp < 2.2) { this.sharp *= 1.3; this.engine.setHardwareScalingLevel(this.engine.getHardwareScalingLevel() * 1.3); }
    else if (this.shadows) { this.shadows.dispose(); this.shadows = null; }
  }
}

function shrink(src: HTMLCanvasElement | HTMLImageElement, w: number): HTMLCanvasElement {
  const c = document.createElement('canvas'), sw = src instanceof HTMLImageElement ? src.naturalWidth : src.width, sh = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  c.width = w; c.height = Math.round((w * sh) / sw);
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
