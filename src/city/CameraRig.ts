import { ArcRotateCamera, type Scene, Vector3 } from '@babylonjs/core';
import { AIRPORT, CITY_X, CITY_Z, MEADOW } from './Layout';
import type { Aabb } from './World';
import { angleDelta, clamp, damp } from './rng';

export type CameraMode = 'orbit' | 'follow' | 'tour';
export interface FollowTarget { x: number; y: number; z: number; yaw: number; height: number; radius: number; /** Somebody is steering: stay right behind. */ chase?: boolean }

/** Scenic tour stops: target, direction, tilt and distance. */
const SCENES: { t: [number, number, number]; a: number; b: number; r: number }[] = [
  { t: [0, 4, 5], a: -2.15, b: 1.2, r: 155 }, { t: [-48, 3, 21], a: -0.9, b: 1.15, r: 42 }, { t: [-30, 2, AIRPORT.standZ], a: -0.9, b: 1.1, r: 62 },
  { t: [0, 8, 21], a: -2.4, b: 1.2, r: 55 }, { t: [MEADOW.x, 6, MEADOW.z], a: -2.2, b: 1.2, r: 58 }, { t: [0, 2, -63], a: -1.5, b: 1.08, r: 46 }, { t: [60, 3, -30], a: 0.6, b: 1.1, r: 60 },
];
const SHOT = 11;

export class CameraRig {
  readonly cam: ArcRotateCamera;
  mode: CameraMode = 'orbit';
  /** Current follow target; asked every frame. */
  target: () => FollowTarget | null = () => null;
  /** Picks the next creation for the tour, or null for a scenic shot. */
  nextCreation: () => (() => FollowTarget | null) | null = () => null;
  onUserMode: ((m: CameraMode) => void) | null = null;
  private yaw = 0;                      // smoothed heading being followed
  private want = { alpha: -2.15, beta: 1.2, radius: 150 }; private last = { alpha: 0, beta: 0, radius: 0 };
  private center = new Vector3(0, 2, 0); private shot = 0; private shotNo = 0; private shotTarget: (() => FollowTarget | null) | null = null; private lift = 0; private blend = 1;
  private pressed = 0;

  constructor(scene: Scene, canvas: HTMLCanvasElement, private solids: Aabb[]) {
    const c = (this.cam = new ArcRotateCamera('cam', this.want.alpha, this.want.beta, this.want.radius, this.center.clone(), scene));
    c.attachControl(canvas, true);
    c.minZ = 0.6; c.maxZ = 1700; c.fov = 0.8;
    c.lowerBetaLimit = 0.12; c.upperBetaLimit = 1.46; c.lowerRadiusLimit = 6; c.upperRadiusLimit = 280;
    c.wheelDeltaPercentage = 0.012; c.pinchDeltaPercentage = 0.01; c.mapPanning = true; c.panningInertia = 0.8; c.inertia = 0.85;
    c.angularSensibilityX = c.angularSensibilityY = 700;
    scene.onPointerObservable.add((p) => { if (p.type === 1) { this.pressed++; } if (p.type === 2) this.pressed = 0; });
    this.sync();
  }
  /** Arrow keys turn the camera, except while they steer a vehicle. */
  setKeys(on: boolean) { const c = this.cam; [c.keysUp, c.keysDown, c.keysLeft, c.keysRight] = on ? [[38], [40], [37], [39]] : [[], [], [], []]; }
  private sync() { this.last = { alpha: this.cam.alpha, beta: this.cam.beta, radius: this.cam.radius }; }

  setMode(m: CameraMode) {
    if (m === 'follow') {
      const t = this.target(); if (!t) return;
      if (this.mode !== 'follow') { this.want.alpha = -0.6; this.want.beta = 1.14; }   // from behind, over the open road rather than the tree side
      this.want.radius = clamp(t.radius * 4.2, 11, 34); this.yaw = t.yaw;
      this.jumpIfFar(t);
    } else if (m === 'tour') { this.shot = 0; this.shotNo = 0; }
    else if (this.mode !== 'orbit') { this.want = { alpha: this.cam.alpha, beta: this.cam.beta, radius: Math.max(this.cam.radius, 24) }; }
    this.mode = m; this.blend = 0;
  }
  /** A new vehicle while already following. */
  retarget() { if (this.mode === 'follow') { const t = this.target(); if (t) { this.yaw = t.yaw; this.want.radius = clamp(t.radius * 4.2, 11, 34); this.jumpIfFar(t); this.blend = 0; } } }
  private jumpIfFar(t: FollowTarget) {
    if (Math.hypot(t.x - this.center.x, t.z - this.center.z) > 160) { this.center.set(t.x, t.y + t.height / 2, t.z); this.cam.alpha = -Math.PI / 2 - t.yaw + this.want.alpha; this.cam.radius = this.want.radius * 2.2; this.sync(); }
  }

  private nextShot() {
    this.shot = SHOT;
    const c = this.shotNo % 2 ? null : this.nextCreation(), t = c?.();
    this.blend = 0;
    if (c && t) { this.shotTarget = c; this.yaw = t.yaw; this.want = { alpha: this.shotNo % 4 ? -0.6 : -2.4, beta: 1.15, radius: clamp(t.radius * 4.6, 13, 38) }; this.jumpIfFar(t); }
    else {
      const s = SCENES[Math.floor(this.shotNo / 2) % SCENES.length]; this.shotTarget = null;
      this.want = { alpha: s.a, beta: s.b, radius: s.r }; this.scene = new Vector3(...s.t);
      if (Vector3.Distance(this.scene, this.center) > 130) { this.center.copyFrom(this.scene); this.cam.alpha = s.a - 0.25; this.cam.beta = s.b; this.cam.radius = s.r * 1.15; this.sync(); }
    }
    this.shotNo++;
  }
  private scene = new Vector3();

  private blocked(from: Vector3, a: number, b: number, r: number): boolean {
    const sb = Math.sin(b), dx = Math.cos(a) * sb * r, dy = Math.cos(b) * r, dz = Math.sin(a) * sb * r, M = 0.8;
    for (const s of this.solids) {
      let t0 = 0, t1 = 1, ok = true;
      for (const [o, d, lo, hi] of [[from.x, dx, s.x0 - M, s.x1 + M], [from.y, dy, -1, s.y1 + M], [from.z, dz, s.z0 - M, s.z1 + M]] as const) {
        if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) { ok = false; break; } continue; }
        const u = (lo - o) / d, v = (hi - o) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
        if (t0 > t1) { ok = false; break; }
      }
      // A target standing on a roof starts inside the margin; that is not an obstruction.
      if (ok && !(t0 === 0 && from.y > s.y1 - 0.5)) return true;
    }
    return false;
  }

  update(dt: number) {
    const c = this.cam;
    // Whatever the user dragged, pinched or scrolled since last frame.
    const da = c.alpha - this.last.alpha, db = c.beta - this.last.beta, dr = c.radius / (this.last.radius || c.radius);
    const touched = Math.abs(da) > 1e-4 || Math.abs(db) > 1e-4 || Math.abs(dr - 1) > 1e-4 || Math.abs(c.inertialPanningX) + Math.abs(c.inertialPanningY) > 1e-4;
    if (this.mode === 'tour' && touched && this.pressed) { this.setMode('orbit'); this.onUserMode?.('orbit'); }
    this.blend = Math.min(1, this.blend + dt / 1.6);

    if (this.mode === 'orbit') {
      c.panningSensibility = clamp(9000 / c.radius, 28, 900) / 1.6;
      c.target.x = clamp(c.target.x, -CITY_X - 60, CITY_X + 25); c.target.z = clamp(c.target.z, -CITY_Z - 25, CITY_Z + 75); c.target.y += (2 - c.target.y) * damp(3, dt);
      this.center.copyFrom(c.target);
      // Never look from inside a building.
      const p = c.position;
      for (const s of this.solids) if (p.x > s.x0 - 1 && p.x < s.x1 + 1 && p.z > s.z0 - 1 && p.z < s.z1 + 1 && p.y < s.y1 + 1) { c.beta = Math.max(c.lowerBetaLimit!, c.beta - dt * 1.6); break; }
      this.sync();
      return;
    }
    c.panningSensibility = 0;
    this.want.alpha += da; this.want.beta = clamp(this.want.beta + db, 0.15, 1.44); this.want.radius = clamp(this.want.radius * dr, 7, 90);
    let getter = this.target;
    if (this.mode === 'tour') { this.shot -= dt; if (this.shot <= 0) this.nextShot(); if (this.shotTarget) getter = this.shotTarget; }
    const t = this.mode === 'tour' && !this.shotTarget ? null : getter();
    let goal: Vector3, alpha: number;
    if (t) {
      if (t.chase && !this.pressed) this.want.alpha += angleDelta(this.want.alpha, 0) * damp(1.5, dt);
      this.yaw += angleDelta(this.yaw, t.yaw) * damp(t.chase ? 3.5 : 1.7, dt);
      goal = new Vector3(t.x, t.y + t.height * 0.55, t.z);
      alpha = -Math.PI / 2 - this.yaw + this.want.alpha;
    } else if (this.mode === 'tour') { this.want.alpha += dt * 0.05; goal = this.scene; alpha = this.want.alpha; }
    else return this.sync();
    // Ease in after a switch, then stay glued to the vehicle.
    const k = t ? (this.blend < 1 ? damp(2 + 14 * this.blend * this.blend, dt) : damp(16, dt)) : damp(1.6, dt);
    Vector3.LerpToRef(this.center, goal, k, this.center);
    c.target.copyFrom(this.center);
    // Tilt over buildings instead of cutting through them.
    let beta = this.want.beta;
    let radius = this.want.radius;
    // Steering from straight above is confusing, so a driver's camera moves in close before it tilts up.
    if (t?.chase) while (radius > 7 && this.blocked(goal, alpha, beta, radius)) radius -= 0.5;
    if (t) while (beta > 0.14 && this.blocked(goal, alpha, beta, radius)) beta -= 0.06;
    const lift = this.want.beta - Math.max(0.13, beta);
    this.lift += (lift - this.lift) * damp(lift > this.lift ? 5 : 1.4, dt);
    const s = damp(touched ? 30 : 1.5 + 8 * this.blend, dt);
    c.alpha += angleDelta(c.alpha, alpha) * s; c.beta += (this.want.beta - this.lift - c.beta) * s; c.radius += (radius - c.radius) * damp(touched ? 30 : radius < c.radius && t?.chase ? 7 : 2.5, dt);
    this.sync();
  }
}
