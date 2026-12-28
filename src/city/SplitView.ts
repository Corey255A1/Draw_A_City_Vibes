import { FreeCamera, Vector3, Viewport, type ArcRotateCamera, type Scene } from '@babylonjs/core';
import type { FollowTarget } from './CameraRig';
import type { Box } from './behaviors/drive';
import { angleDelta, damp } from './rng';

export const MAX_PANES = 4;
/** x, y, width, height from the bottom left, by number of drivers. */
const PANES: [number, number, number, number][][] = [
  [], [[0, 0, 1, 1]], [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]],
  [[0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5], [0, 0, 1, 0.5]],
  [[0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5], [0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5]],
];

/** One chase camera per driver while two or more people drive. */
export class SplitView {
  private views = new Map<string, { cam: FreeCamera; yaw: number; at: Vector3; tilt: number; r: number }>();
  constructor(private scene: Scene, private main: ArcRotateCamera, private solids: Box[]) {}
  get active() { return this.views.size > 1; }

  set(ids: string[]) {
    const want = ids.length > 1 ? ids.slice(0, MAX_PANES) : [];
    for (const [id, v] of this.views) if (!want.includes(id)) { v.cam.dispose(); this.views.delete(id); }
    want.forEach((id, k) => {
      let v = this.views.get(id);
      if (!v) {
        const cam = new FreeCamera(`drive-${id}`, Vector3.Zero(), this.scene, false);
        cam.minZ = 0.6; cam.maxZ = 1700; cam.fov = 0.85;
        this.views.set(id, (v = { cam, yaw: NaN, at: new Vector3(), tilt: 0.42, r: 12 }));
      }
      const [x, y, w, h] = PANES[want.length][k], g = 0.002;
      v.cam.viewport = new Viewport(x + (x > 0 ? g : 0), y + (y > 0 ? g : 0), w - (w < 1 ? g : 0), h - (h < 1 ? g : 0));
    });
    this.scene.activeCameras = want.length ? want.map((id) => this.views.get(id)!.cam) : [];
    if (!want.length) this.scene.activeCamera = this.main;
  }

  update(dt: number, target: (id: string) => FollowTarget | null) {
    for (const [id, v] of this.views) {
      const t = target(id); if (!t) continue;
      const goal = new Vector3(t.x, t.y + t.height * 0.6, t.z);
      if (Number.isNaN(v.yaw)) { v.yaw = t.yaw; v.at.copyFrom(goal); }
      v.yaw += angleDelta(v.yaw, t.yaw) * damp(3.5, dt);
      Vector3.LerpToRef(v.at, goal, damp(16, dt), v.at);
      let r = Math.max(10, t.radius * 3.8);
      const place = (tilt: number) => new Vector3(v.at.x - Math.sin(v.yaw) * Math.cos(tilt) * r, v.at.y + Math.sin(tilt) * r, v.at.z - Math.cos(v.yaw) * Math.cos(tilt) * r);
      // Look over buildings that are in the way.
      let tilt = 0.42;
      while (r > 7 && this.hidden(v.at, place(tilt))) r -= 0.5;
      v.r += (r - v.r) * damp(r < v.r ? 7 : 2, dt); r = v.r;
      while (tilt < 1.4 && this.hidden(v.at, place(tilt))) tilt += 0.08;
      v.tilt += (tilt - v.tilt) * damp(tilt > v.tilt ? 6 : 1.8, dt);
      v.cam.position.copyFrom(place(v.tilt)); v.cam.setTarget(v.at);
    }
  }
  private hidden(a: Vector3, b: Vector3): boolean {
    for (let k = 1; k <= 8; k++) {
      const u = k / 8, x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u, z = a.z + (b.z - a.z) * u;
      for (const s of this.solids) if (y < s.y1 + 0.6 && x > s.x0 - 0.6 && x < s.x1 + 0.6 && z > s.z0 - 0.6 && z < s.z1 + 0.6) return true;
    }
    return false;
  }
}
