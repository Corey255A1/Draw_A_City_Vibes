import { Color3, DynamicTexture, Mesh, MeshBuilder, type Scene, StandardMaterial, Texture } from '@babylonjs/core';
import { sphere, tint, type CityMaterials, type Kit } from './Kit';
import { Crowd } from './thin';

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number; size: number; kind: 0 | 1 }
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; a: number; va: number; t: number; life: number }
interface Fly { x0: number; y0: number; z0: number; to: () => { x: number; y: number; z: number }; t: number; dur: number; h: number }

const CONFETTI = ['#ff5d8f', '#ffd166', '#06d6a0', '#4cc9f0', '#b388ff', '#ff9f1c'];

/** Smoke puffs, confetti, water drops, flying crates and name tags. */
export class Fx {
  private puffs: (Puff | null)[] = Array(700).fill(null); private bits: (Bit | null)[] = Array(420).fill(null);
  private puffC: Crowd; private bitC: Crowd; private crateC: Crowd; private ropeC: Crowd;
  private ip = 0; private ib = 0; private flights: Fly[] = [];
  /** Crates hanging under helicopters; filled by the city every frame. */
  hanging: { x: number; y: number; z: number; yaw: number }[] = [];
  private beeps: { m: Mesh; t: number }[] = []; private ibeep = 0;

  constructor(private scene: Scene, kit: Kit, mats: CityMaterials) {
    const soft = new StandardMaterial('puff', scene); soft.specularColor = Color3.Black(); soft.emissiveColor = new Color3(0.35, 0.35, 0.35);
    this.puffC = new Crowd(scene, 'puffs', sphere(0.5, 4, Color3.White()), soft, this.puffs.length, true);
    const quad = { pos: Float32Array.from([-0.5, 0, -0.35, 0.5, 0, -0.35, 0.5, 0, 0.35, -0.5, 0, 0.35]), nrm: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), idx: Uint32Array.from([0, 1, 2, 0, 2, 3]), col: tint(4, Color3.White()) };
    const paper = new StandardMaterial('confetti', scene); paper.disableLighting = true; paper.emissiveColor = Color3.White(); paper.backFaceCulling = false;
    this.bitC = new Crowd(scene, 'confetti', quad, paper, this.bits.length, true);
    for (let i = 0; i < this.bits.length; i++) { const c = Color3.FromHexString(CONFETTI[i % 6]); this.bitC.color.set([c.r, c.g, c.b, 1], i * 4); }
    this.bitC.flushColors();
    this.crateC = new Crowd(scene, 'crates', kit.get('crate').parts[0].geo, mats.city, 48); this.crateC.count = 0;
    const rope = sphere(0.5, 3, Color3.FromHexString('#5b4a3a')); this.ropeC = new Crowd(scene, 'ropes', rope, mats.city, 48); this.ropeC.count = 0;
    const t = new DynamicTexture('beep', { width: 256, height: 128 }, scene, true), c = t.getContext() as CanvasRenderingContext2D;
    bubble(c, 256, 128, 'Beep!', 58, '#ffe45c'); t.update(); t.hasAlpha = true;
    const bm = new StandardMaterial('beep', scene); bm.diffuseTexture = t; bm.useAlphaFromDiffuseTexture = true; bm.disableLighting = true; bm.emissiveColor = Color3.White(); bm.backFaceCulling = false; bm.fogEnabled = false;
    for (let k = 0; k < 6; k++) { const m = MeshBuilder.CreatePlane('beep', { width: 2.4, height: 1.2 }, scene); m.material = bm; m.billboardMode = Mesh.BILLBOARDMODE_ALL; m.isPickable = false; m.setEnabled(false); this.beeps.push({ m, t: 0 }); }
  }
  get casters() { return [this.crateC.mesh]; }

  puff(x: number, y: number, z: number, color = '#ffffff', size = 1, up = 0.4) {
    const i = this.ip++ % this.puffs.length, r = () => Math.random() - 0.5, c = Color3.FromHexString(color);
    this.puffs[i] = { x, y, z, vx: r() * 0.7, vy: up + r() * 0.3, vz: r() * 0.7, t: 0, life: 2.6 * size, size: size * (0.9 + Math.random() * 0.4), kind: 0 };
    this.puffC.color.set([c.r, c.g, c.b, 1], i * 4); this.puffC.flushColors();
  }
  drop(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const i = this.ip++ % this.puffs.length;
    this.puffs[i] = { x, y, z, vx, vy, vz, t: 0, life: 1.25, size: 0.28, kind: 1 };
    this.puffC.color.set([0.82, 0.95, 1, 1], i * 4); this.puffC.flushColors();
  }
  burst(x: number, y: number, z: number, n = 130) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.28, s = 2 + Math.random() * 7;
      this.bits[this.ib++ % this.bits.length] = { x, y, z, vx: Math.cos(a) * s, vy: 7 + Math.random() * 9, vz: Math.sin(a) * s, a: Math.random() * 6, va: 4 + Math.random() * 9, t: 0, life: 3.4 + Math.random() };
    }
  }
  ring(x: number, y: number, z: number, r: number) { for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.28; this.puff(x + Math.cos(a) * r, y + 0.3, z + Math.sin(a) * r, '#fff6e6', 0.6, 0.6); } }
  /** Toss a crate along an arc; `to` is evaluated live so the target may move. */
  crate(from: { x: number; y: number; z: number }, to: Fly['to'], delay: number) { this.flights.push({ x0: from.x, y0: from.y, z0: from.z, to, t: -delay, dur: 0.95, h: 2.6 }); }
  beep(x: number, y: number, z: number) { const b = this.beeps[this.ibeep++ % 6]; b.t = 1.1; b.m.position.set(x, y, z); b.m.setEnabled(true); }

  update(dt: number) {
    let n = 0;
    this.puffs.forEach((p, i) => {
      if (p && (p.t += dt) >= p.life) this.puffs[i] = p = null;
      if (!p) { this.puffC.set(i, 0, -90, 0, 0, 0); return; }
      n = i + 1;
      if (p.kind) p.vy -= 9 * dt; else { p.vx *= 1 - dt; p.vz *= 1 - dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const u = p.t / p.life;
      this.puffC.set(i, p.x, p.y, p.z, 0, p.kind ? p.size : p.size * (0.5 + 1.5 * Math.min(1, u * 5)) * (1 - u * u));
    });
    this.puffC.count = n; if (n) this.puffC.flush();
    n = 0;
    this.bits.forEach((b, i) => {
      if (b && (b.t += dt) >= b.life) this.bits[i] = b = null;
      if (!b) { this.bitC.set(i, 0, -90, 0, 0, 0); return; }
      n = i + 1;
      b.vy = Math.max(-2.4, b.vy - 13 * dt); b.vx *= 1 - 1.4 * dt; b.vz *= 1 - 1.4 * dt; b.a += b.va * dt;
      b.x += b.vx * dt; b.y = Math.max(0.25, b.y + b.vy * dt); b.z += b.vz * dt;
      this.bitC.set(i, b.x, b.y, b.z, b.a * 0.4, 0.42 * Math.min(1, (b.life - b.t) * 2), b.a, b.a * 0.7);
    });
    this.bitC.count = n; if (n) this.bitC.flush();
    n = 0;
    this.flights = this.flights.filter((f) => (f.t += dt) < f.dur);
    for (const f of this.flights) {
      if (n >= 48) break;
      const u = Math.max(0, f.t / f.dur), q = f.to();
      this.crateC.set(n++, f.x0 + (q.x - f.x0) * u, f.y0 + (q.y - f.y0) * u + 4 * f.h * u * (1 - u), f.z0 + (q.z - f.z0) * u, u * 5, 0.85 * Math.min(1, (1 - u) * 6 + 0.3));
    }
    let r = 0;
    for (const h of this.hanging) {
      if (n >= 48) break;
      this.crateC.set(n++, h.x, h.y - 2.7, h.z, h.yaw, 1);
      this.ropeC.set(r++, h.x, h.y - 0.7, h.z, 0, 0.08, 0, 0, 0, 0, 0, 2.2);
    }
    this.crateC.count = n; this.crateC.flush(); this.ropeC.count = r; this.ropeC.flush();
    for (const b of this.beeps) if (b.t > 0) { b.t -= dt; b.m.position.y += dt * 0.9; const s = Math.min(1, (1.1 - b.t) * 8, b.t * 5); b.m.scaling.setAll(Math.max(0.01, s) * 1.2); if (b.t <= 0) b.m.setEnabled(false); }
  }

  /** Name tag that keeps a readable size at any distance. */
  banner(text: string): { mesh: Mesh; dispose(): void } {
    const t = new DynamicTexture('banner', { width: 640, height: 160 }, this.scene, true), c = t.getContext() as CanvasRenderingContext2D;
    bubble(c, 640, 160, text, 74, '#ffffff'); t.update(); t.hasAlpha = true; t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    const m = new StandardMaterial('banner', this.scene); m.diffuseTexture = t; m.useAlphaFromDiffuseTexture = true; m.disableLighting = true; m.emissiveColor = Color3.White(); m.backFaceCulling = false; m.fogEnabled = false;
    const mesh = MeshBuilder.CreatePlane('banner', { width: 4, height: 1 }, this.scene); mesh.material = m; mesh.billboardMode = Mesh.BILLBOARDMODE_ALL; mesh.isPickable = false; mesh.renderingGroupId = 1;
    return { mesh, dispose: () => mesh.dispose(false, true) };
  }
}

function bubble(c: CanvasRenderingContext2D, W: number, H: number, text: string, px: number, fill: string) {
  c.clearRect(0, 0, W, H);
  const font = (s: number) => `800 ${s}px "Baloo 2", "Comic Sans MS", system-ui, sans-serif`;
  c.font = font(px); while (c.measureText(text).width > W - 70 && px > 18) c.font = font((px -= 3));
  const w = c.measureText(text).width + 56, h = H * 0.68, x = (W - w) / 2, y = 6;
  c.beginPath(); c.roundRect(x, y, w, h, h / 2); c.moveTo(W / 2 - 16, y + h - 2); c.lineTo(W / 2, H - 6); c.lineTo(W / 2 + 16, y + h - 2);
  c.lineWidth = 9; c.strokeStyle = '#3b3560'; c.lineJoin = 'round'; c.stroke(); c.fillStyle = fill; c.fill();
  c.fillStyle = '#3b3560'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, W / 2, y + h / 2 + px * 0.05);
}
