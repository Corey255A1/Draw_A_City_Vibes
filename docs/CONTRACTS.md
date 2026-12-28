# Coloring City: interfaces between modules

Types and page geometry: `src/shared/types.ts`, `src/shared/template.ts` (source of truth, owned by the integrator).

## Coordinates and units
- Vehicle: 1 unit = 1 m, chunky toy proportions. Blender: forward **-Y**, up +Z, left +X. In Babylon after glTF import: forward **+Z**, up +Y.
- Origin: on the ground, centered under the vehicle (balloon: under the basket; heli: under skids).
- Approx sizes (L x W x H): car 3.2x1.9x1.7, truck 5x2.1x2.6, bus 6x2.2x2.6, plane 6.5 long x 6 span, heli 5 long, balloon 4 wide x 6 tall.
- City: +X east, +Z north, ground y=0, right-hand traffic, lane width 3.2.

## `public/assets/vehicles/<id>.glb`
- One material, `paint`; UV0 = position on the straightened sheet texture (2048x1531). No texture embedded.
- Static geometry in node `body`. Animated children, pivot at their center:
  `wheel_*` (spin about local X; any count), `prop` (spin about Z/forward), `rotor` (spin about Y/up), `tailrotor` (spin about X), `flame` (balloon, scale to animate).

## `public/assets/sheets/`
- `<id>.json`: `SheetTemplate`
- `<id>_lines.png`: 4096x3062 grayscale line art (white = 255) covering the texture rectangle, fixed regions pre-filled light gray
- `<id>_regions.png`: 2048x1531 8-bit gray region id map
- Swatches sit in the texture's header area (texture y < 200), where no artwork is.

## Texture ("cleaned sheet")
2048x1531 RGB image: rectified page, white-balanced, swatches painted (region average, `all` = average over panels, fixed = its color), pixels outside silhouettes filled from the nearest inside pixel. This is what `Creation.textureUrl` serves (WebP).

## `src/scan/index.ts`  (pure functions take `{data,width,height}` RGBA, no DOM, so vitest can run them)
- `renderSheet(canvas, template, lines: CanvasImageSource, pxPerMm)` in `src/print/renderSheet.ts`: draws the full printable page; used by print page and tests.
- `loadTemplate(id): Promise<LoadedTemplate>` `{ template, regionMap: Uint8Array }` in `src/shared/loadTemplate.ts`
- `scanImage(image): Promise<ScanResult>`: `{ok:true, vehicle, texture: ImageData-like}` or `{ok:false, reason, message, missing?: string[]}`
- `cleanTexture(rectified, loaded)`: the cleanup above, in place or returned
- `makeDemoTexture(loaded, palette?: Record<regionName, color>, lines?): HTMLCanvasElement` in `src/shared/demoTexture.ts`: colors the region map; for ambient traffic and tests
- `openScanner(opts: { host: HTMLElement; onSend(result: { vehicle; name; blob: Blob }): Promise<void>; onClose?(): void }): { close(): void }` in `src/scan/ScanUI.ts`: full-screen flow camera/photo -> preview 3D -> send/retake. Used by both `scan.html` and the city overlay.

## `src/vehicles/VehicleFactory.ts`
```ts
class VehicleFactory {
  constructor(scene: Scene);
  preload(ids?: VehicleId[]): Promise<void>;
  /** root TransformNode, forward +Z, origin on the ground. */
  create(id: VehicleId, texture: string | HTMLCanvasElement): VehicleModel;
}
interface VehicleModel {
  id: VehicleId; root: TransformNode; meshes: AbstractMesh[]; radius: number; height: number;
  /** distance = metres driven this frame (wheels); power 0..1 = prop/rotor/flame */
  animate(dt: number, distance: number, power: number): void;
  dispose(): void;   // also disposes its texture unless shared
}
```

## `src/store/CreationStore.ts`
```ts
interface CreationStore {
  readonly mode: 'server' | 'standalone';
  list(): Promise<Creation[]>;                       // oldest first
  add(v: VehicleId, name: string, image: Blob): Promise<Creation>;
  remove(id: string): Promise<void>;
  /** Fires for changes from any device, including this one, exactly once per change. */
  subscribe(cb: (e: { type: 'added'; creation: Creation } | { type: 'removed'; id: string }) => void): () => void;
  scanUrl(): string | null;                          // LAN https URL of scan.html, null in standalone
}
openStore(): Promise<CreationStore>;                 // probes /api/info with a short timeout
```
HTTP: `GET /api/info` `{app:'coloring-city', scanUrl}`; `GET /api/creations`; `POST /api/creations?vehicle=car&name=..` with raw image body; `GET /api/creations/:id/texture`; `DELETE /api/creations/:id`; `GET /api/events` SSE with the subscribe payloads as JSON.

## `src/city/City.ts`
```ts
class City {
  static create(canvas: HTMLCanvasElement): Promise<City>;
  addCreation(c: Creation, opts?: { arrive?: boolean }): Promise<void>;  // arrive = drop-in, confetti, banner, follow
  removeCreation(id: string): void;     // animated exit
  has(id: string): boolean;
  follow(id: string | null): void;
  setCameraMode(m: 'orbit' | 'follow' | 'tour'): void;
  setMuted(m: boolean): void;
  readonly activeIds: string[];         // oldest first; the caller enforces the 24 cap
  on(ev: 'select' | 'camera' | 'status', cb): () => void;  // status: {id, text} e.g. "Delivering crates"
  stats(): { fps: number; drawCalls: number; tilt: number };
}
```
Every random choice in the city goes through a seedable RNG; `?seed=` in the URL sets it.

## AR (`ar.html`, `src/arPage.ts`, `src/ar/`)
- The city never moves. `ArSession` offsets the XR reference space and sets Babylon's `worldScalingFactor`; `placement.ts` converts between room metres and city units.
- `City.enterAr()` (before the session starts) clips the world to `City.board`; `City.tapRay(origin, direction)`; `City.emergeFrom(creationId, origin)` before `addCreation(.., {arrive: true})` makes it rise from a sheet.
- `sheetPose()` finds a sheet in the room from its corner circles and the AR camera's matrices (needs `camera-access`, so Android only).
- Do not call `SplitView.set` in AR: it replaces the scene's active camera.

## Driving
- `POST /api/drive/:id` `{driver, x, y, lift, boost, honk}` (axes -1..1) or `{driver, stop: true}`; answers `{screens}`. `driver` is a random hex token made by the phone. One driver per vehicle (409), four in all (429), released after 4 s of silence.
- The server relays it on `/api/events` as `{type:'drive', id, input, honk}`; `input: null` means the driver let go. `/api/info` also has `driveUrl` (plain HTTP).
- `City.drive(id, input | null)`, `City.honk(id)`, `City.drivers`, event `drivers`. `DriveBehavior` replaces the vehicle's own behavior; afterwards a new one continues through `resume(pose)`.
- With two or more drivers `SplitView` shows one chase camera each.
