/**
 * The WebXR side of AR mode: places the city in the room, turns taps, pinches and controllers into city
 * actions, and hands out camera frames. Positions here are in the session's base space (real metres); the
 * city itself never moves. Instead the XR camera is offset and scaled.
 */
import { Color3, DynamicTexture, Mesh, MeshBuilder, Ray, StandardMaterial, Vector3, WebXRExperienceHelper } from '@babylonjs/core';
import type { City } from '../city/City';
import type { DriveInput } from '../city/behaviors/drive';
import type { RGBA } from '../scan/image';
import { CameraReader } from './CameraReader';
import { centreAt, dirToCity, drag, onPlane, pinch, resize, toCity, type Placement, type V3 } from './placement';
import type { SheetSpot } from './sheetPose';

export interface Frame { image: RGBA; proj: Float32Array; view: Float32Array }
export interface PanelButton { id: string; label: string }
export interface ArEvents {
  /** The city was set down, or picked up again. */
  phase(phase: Phase): void;
  /** Someone pointed at a real spot while asked to. */
  spot(spot: SheetSpot): void;
  button(id: string): void;
  end(): void;
}
/** placing: the city follows where you point. spot: the next tap marks where sheets lie. */
export type Phase = 'placing' | 'placed' | 'spot';

interface Held { source: XRInputSource; at: V3 | null; start: V3 | null; dragged: boolean; since: number }
const DRAG_AFTER = 0.035; // metres

export class ArSession {
  phase: Phase = 'placing';
  private session!: XRSession;
  private base!: XRReferenceSpace;
  private helper!: WebXRExperienceHelper;
  private placement: Placement = { x: 0, y: -1, z: -1.5, yaw: 0, scale: 150 };
  private held: Held[] = [];
  private hits = new Map<XRInputSource | 'viewer', XRHitTestSource>();
  private hit = new Map<XRInputSource | 'viewer', V3>();
  private waiting: { maxSide: number; done(f: Frame): void; fail(e: Error): void }[] = [];
  private reader: CameraReader | null = null;
  private binding: { getCameraImage(camera: unknown): WebGLTexture } | null = null;
  private panel: Mesh[] = [];
  private note: Mesh | null = null;
  private marker: Mesh | null = null;
  private spot: SheetSpot | null = null;
  /** Width of the city when first set down, metres. */
  private size = 1.2;
  private ended = false;

  constructor(private city: City, private events: ArEvents) {}

  static async supported(): Promise<boolean> {
    try { return !!(await navigator.xr?.isSessionSupported('immersive-ar')); } catch { return false; }
  }

  /** Call before the button press, so that the press can open the session directly. */
  async prepare() { this.helper = await WebXRExperienceHelper.CreateAsync(this.city.scene); }

  /** Must be called straight from a tap or click. */
  async start(overlay: HTMLElement) {
    const options = { optionalFeatures: ['hit-test', 'camera-access', 'dom-overlay', 'hand-tracking'], domOverlay: { root: overlay } };
    // First, because it may switch cameras, and the session's camera must win.
    this.city.enterAr();
    const manager = await this.helper.enterXRAsync('immersive-ar', 'local-floor', undefined, options as XRSessionInit);
    this.session = manager.session;
    this.base = manager.referenceSpace as XRReferenceSpace;
    if (!this.hasScreen) this.size = 1.8;
    // Taps on the page's own buttons must not also act on the room behind them.
    overlay.addEventListener('beforexrselect', (e) => { if ((e.target as Element).closest('button, .pad')) e.preventDefault(); });
    this.session.addEventListener('end', () => { this.ended = true; this.waiting.splice(0).forEach((w) => w.fail(new Error('AR ended'))); this.events.end(); });
    this.session.addEventListener('selectstart', (e) => {
      const ray = this.ray(e.frame, e.inputSource);
      const at = ray && onPlane(ray.origin, ray.dir, this.placement.y);
      this.held.push({ source: e.inputSource, at, start: at, dragged: false, since: performance.now() });
    });
    this.session.addEventListener('selectend', (e) => this.release(e));
    void this.session.requestReferenceSpace('viewer').then((space) => this.hitTest('viewer', space));
    this.apply(centreAt(this.city.board, { x: 0, y: 0.7, z: -1.3 }, { x: 0, y: 0, z: -1 }, this.widthScale()));
    this.session.requestAnimationFrame(this.frame);
  }

  end() { if (!this.ended) void this.session.end().catch(() => {}); }

  /** False in a headset, where there is no page to draw buttons on. */
  get hasScreen(): boolean { return !!(this.session as XRSession & { domOverlayState?: unknown }).domOverlayState; }
  get canSeeCamera(): boolean {
    const on = (this.session as XRSession & { enabledFeatures?: string[] }).enabledFeatures;
    return !!on?.includes('camera-access');
  }

  private widthScale() { const b = this.city.board; return (b.x1 - b.x0) / this.size; }

  private apply(p: Placement) {
    this.placement = p;
    const half = p.yaw / 2;
    const offset = new XRRigidTransform({ x: p.x, y: p.y, z: p.z }, { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
    const manager = this.helper.sessionManager;
    manager.referenceSpace = this.base.getOffsetReferenceSpace(offset);
    manager.worldScalingFactor = p.scale;
    // Near and far planes are in city units, so they follow the scale: 5 cm to 40 m.
    this.helper.camera.minZ = 0.05 * p.scale;
    this.helper.camera.maxZ = 40;
    this.placeMarker();
  }

  private setPhase(phase: Phase) { this.phase = phase; this.events.phase(phase); }
  move() { this.setPhase('placing'); }
  pickSpot() { this.setPhase('spot'); }
  grow(k: number) { this.apply(resize(this.placement, this.city.board, k)); }

  /** A real spot in city terms, for a vehicle to rise out of. */
  cityOrigin(spot: SheetSpot) {
    const p = this.placement, c = toCity(p, spot.centre), r = dirToCity(p, spot.right);
    return { x: c.x, y: c.y, z: c.z, yaw: Math.atan2(r.x, r.z), width: spot.width * p.scale };
  }

  /** The next camera image, with the matrices that go with it. */
  grab(maxSide: number): Promise<Frame> {
    return new Promise((done, fail) => this.waiting.push({ maxSide, done, fail }));
  }

  /** Thumbsticks: the first moves, the other one goes up and down. Null without any. */
  sticks(): (DriveInput & { honk: boolean }) | null {
    const pads = [...(this.session?.inputSources ?? [])].filter((s) => s.gamepad && s.gamepad.axes.length >= 4).sort((a, b) => a.handedness.localeCompare(b.handedness));
    if (!pads.length) return null;
    const axis = (s: XRInputSource | undefined, i: number) => { const v = s?.gamepad?.axes[i] ?? 0; return Math.abs(v) < 0.15 ? 0 : v; };
    const pressed = (i: number) => pads.some((s) => s.gamepad!.buttons[i]?.pressed);
    const [move, other] = pads;
    return { x: axis(move, 2), y: -axis(move, 3), lift: -axis(other, 3), boost: pressed(4), honk: pressed(5) };
  }

  private ray(frame: XRFrame, source: XRInputSource): { origin: V3; dir: V3 } | null {
    const pose = frame.getPose(source.targetRaySpace, this.base);
    if (!pose) return null;
    const m = pose.transform.matrix, o = pose.transform.position;
    return { origin: { x: o.x, y: o.y, z: o.z }, dir: { x: -m[8], y: -m[9], z: -m[10] } };
  }

  private hitTest(key: XRInputSource | 'viewer', space: XRSpace) {
    void this.session.requestHitTestSource?.({ space })?.then((s) => this.hits.set(key, s), () => {});
  }

  private frame = (_time: number, frame: XRFrame) => {
    if (this.ended) return;
    this.session.requestAnimationFrame(this.frame);
    // Controllers and hands get their own hit test, so you can point instead of look.
    for (const source of this.session.inputSources) {
      if (source.targetRayMode === 'tracked-pointer' && !this.hits.has(source)) { this.hits.set(source, null as unknown as XRHitTestSource); this.hitTest(source, source.targetRaySpace); }
    }
    for (const [key, source] of this.hits) {
      if (key !== 'viewer' && ![...this.session.inputSources].includes(key)) { source?.cancel(); this.hits.delete(key); this.hit.delete(key); continue; }
      const found = source && frame.getHitTestResults(source)[0]?.getPose(this.base);
      if (found) { const p = found.transform.position; this.hit.set(key, { x: p.x, y: p.y, z: p.z }); } else this.hit.delete(key);
    }
    if (this.phase === 'placing') this.follow(frame);
    else if (this.phase === 'placed') this.gesture(frame);
    if (this.waiting.length) this.capture(frame);
  };

  private pointer(): XRInputSource | 'viewer' {
    const list = [...this.session.inputSources].filter((s) => s.targetRayMode === 'tracked-pointer');
    return list.find((s) => s.handedness === 'right') ?? list[0] ?? 'viewer';
  }

  private follow(frame: XRFrame) {
    const source = this.pointer(), viewer = frame.getViewerPose(this.base);
    if (!viewer) return;
    // Without a detected surface under the pointer, use the floor.
    const ray = source === 'viewer' ? null : this.ray(frame, source);
    const v = viewer.transform.matrix, eye = viewer.transform.position;
    const at = this.hit.get(source) ?? onPlane(ray?.origin ?? eye, ray?.dir ?? { x: -v[8], y: -v[9], z: -v[10] }, 0);
    if (!at) return;
    const m = viewer.transform.matrix, forward = { x: -m[8], y: 0, z: -m[10] };
    // Looking straight down: the top of the screen is "ahead".
    if (Math.hypot(forward.x, forward.z) < 0.3) { forward.x = m[4]; forward.z = m[6]; }
    this.apply(centreAt(this.city.board, at, forward, this.placement.scale));
  }

  private gesture(frame: XRFrame) {
    const moves: { from: V3; to: V3 }[] = [];
    for (const h of this.held) {
      const ray = this.ray(frame, h.source), at = ray && onPlane(ray.origin, ray.dir, this.placement.y);
      if (!at || !h.at || !h.start) continue;
      if (!h.dragged && Math.hypot(at.x - h.start.x, at.z - h.start.z) > DRAG_AFTER) h.dragged = true;
      moves.push({ from: h.at, to: at });
      h.at = at;
    }
    if (!this.held.some((h) => h.dragged)) return;
    if (this.held.length > 1) this.held.forEach((h) => (h.dragged = true));
    if (moves.length > 1) this.apply(pinch(this.placement, moves[0].from, moves[1].from, moves[0].to, moves[1].to));
    else if (moves.length) this.apply(drag(this.placement, moves[0].from, moves[0].to));
  }

  private release(e: XRInputSourceEvent) {
    const i = this.held.findIndex((h) => h.source === e.inputSource);
    if (i < 0) return;
    const [h] = this.held.splice(i, 1);
    const ray = this.ray(e.frame, e.inputSource);
    if (!ray || h.dragged || performance.now() - h.since > 800) return;
    const source = e.inputSource.targetRayMode === 'tracked-pointer' ? e.inputSource : 'viewer';
    if (this.phase === 'placing') { this.setPhase('placed'); return; }
    const origin = toCity(this.placement, ray.origin), d = dirToCity(this.placement, ray.dir);
    const cityRay = new Ray(new Vector3(origin.x, origin.y, origin.z), new Vector3(d.x, d.y, d.z), 1e5);
    const button = this.panel.find((m) => cityRay.intersectsMesh(m).hit);
    if (button) { this.events.button(button.name); return; }
    if (this.phase === 'spot') {
      const at = (source !== 'viewer' && this.hit.get(source)) || onPlane(ray.origin, ray.dir, this.placement.y);
      if (!at) return;
      // Lay the sheet facing the person, long side across.
      const len = Math.hypot(ray.dir.x, ray.dir.z) || 1;
      this.spot = { centre: at, right: { x: -ray.dir.z / len, y: 0, z: ray.dir.x / len }, normal: { x: 0, y: 1, z: 0 }, width: 0.28 };
      this.events.spot(this.spot);
      this.placeMarker();
      this.setPhase('placed');
      return;
    }
    this.city.tapRay(cityRay.origin, cityRay.direction);
  }

  private capture(frame: XRFrame) {
    const viewer = frame.getViewerPose(this.base), view = viewer?.views[0] as (XRView & { camera?: { width: number; height: number } }) | undefined;
    if (!viewer || !view?.camera) return;
    const engine = this.city.engine, gl = engine._gl;
    const waiting = this.waiting.splice(0);
    try {
      this.reader ??= new CameraReader(gl);
      const Binding = (globalThis as unknown as { XRWebGLBinding: new (s: XRSession, gl: WebGL2RenderingContext) => NonNullable<ArSession['binding']> }).XRWebGLBinding;
      this.binding ??= new Binding(this.session, gl);
      const texture = this.binding.getCameraImage(view.camera);
      for (const w of waiting) {
        w.done({ image: this.reader.read(texture, view.camera.width, view.camera.height, w.maxSide), proj: Float32Array.from(view.projectionMatrix), view: Float32Array.from(view.transform.matrix) });
      }
    } catch (e) {
      waiting.forEach((w) => w.fail(e as Error));
    } finally {
      engine.wipeCaches(true);
    }
  }

  // ---- things drawn in the room, mostly for headsets ------------------------
  private placeMarker() {
    if (!this.spot) return;
    if (!this.marker) {
      const m = new StandardMaterial('spot', this.city.scene);
      m.disableLighting = true; m.emissiveColor = new Color3(1, 0.8, 0.2);
      this.marker = MeshBuilder.CreateTorus('spot', { diameter: 1, thickness: 0.05, tessellation: 40 }, this.city.scene);
      this.marker.material = m; this.marker.isPickable = false;
    }
    const o = this.cityOrigin(this.spot);
    this.marker.position.set(o.x, o.y, o.z);
    this.marker.scaling.setAll(o.width);
  }

  private label(name: string, text: string, width: number, height: number, fill: string): Mesh {
    const scene = this.city.scene, px = 4;
    const t = new DynamicTexture(name, { width: width * px * 4, height: height * px * 4 }, scene, true);
    const c = t.getContext() as CanvasRenderingContext2D, w = width * px * 4, h = height * px * 4;
    c.fillStyle = fill; c.beginPath(); c.roundRect(0, 0, w, h, h * 0.3); c.fill();
    c.fillStyle = '#2b2752'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 ${h * 0.42}px system-ui, sans-serif`;
    c.fillText(text, w / 2, h / 2, w * 0.92);
    t.update(); t.hasAlpha = true;
    const m = new StandardMaterial(name, scene);
    m.disableLighting = true; m.diffuseTexture = t; m.emissiveColor = Color3.White(); m.useAlphaFromDiffuseTexture = true; m.backFaceCulling = false; m.fogEnabled = false;
    const mesh = MeshBuilder.CreatePlane(name, { width, height }, scene);
    mesh.material = m; mesh.billboardMode = Mesh.BILLBOARDMODE_Y;
    return mesh;
  }

  /** A row of buttons along the near edge of the city. */
  setPanel(buttons: PanelButton[]) {
    this.panel.forEach((m) => m.dispose(false, true));
    const b = this.city.board, step = 30, mid = (b.x0 + b.x1) / 2;
    this.panel = buttons.map((btn, i) => {
      const mesh = this.label(btn.id, btn.label, 27, 10, '#ffd86b');
      mesh.position.set(mid + (i - (buttons.length - 1) / 2) * step, 9, b.z0 - 8);
      return mesh;
    });
  }

  /** A line of text floating above the far edge of the city. */
  say(text: string) {
    this.note?.dispose(false, true); this.note = null;
    if (!text) return;
    const b = this.city.board;
    this.note = this.label('note', text, 150, 14, '#ffffff');
    this.note.position.set((b.x0 + b.x1) / 2, 55, b.z1);
    this.note.isPickable = false;
  }
}
