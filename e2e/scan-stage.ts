import { Camera, Color4, Engine, FreeCamera, HemisphericLight, Scene, Vector3 } from '@babylonjs/core';
import type { VehicleFactory as Factory } from '../src/vehicles/VehicleFactory';
import type { VehicleId } from '../src/shared/types';

/** Test page helper: a texture next to straight-on renders of the model from each panel's direction. */
export const TestStage = {
  async show(id: VehicleId, tex: HTMLCanvasElement, VehicleFactory: typeof Factory): Promise<void> {
    const row = document.createElement('div');
    row.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:4px';
    const add = (c: HTMLCanvasElement) => { c.style.width = '100%'; row.append(c); };
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
    const engine = new Engine(canvas, true, { preserveDrawingBuffer: true }), scene = new Scene(engine);
    scene.clearColor = new Color4(0.75, 0.9, 1, 1);
    new HemisphericLight('l', new Vector3(0.3, 1, -0.2), scene);
    const f = new VehicleFactory(scene);
    await f.preload([id]);
    const model = f.create(id, tex), r = Math.max(model.radius, model.height / 2) * 1.05, mid = new Vector3(0, model.height / 2, 0);
    model.animate(0.016, 0, 1);
    await scene.whenReadyAsync();
    add(tex);
    // Babylon: forward +Z, the vehicle's left is -X.
    const views: [Vector3, Vector3?][] = [[new Vector3(-1, 0, 0)], [new Vector3(1, 0, 0)], [new Vector3(0, 0, 1)], [new Vector3(0, 0, -1)], [new Vector3(0, 1, 0), new Vector3(1, 0, 0)], [new Vector3(-0.8, 0.5, 1)], [new Vector3(0.8, 0.5, -1)]];
    for (const [dir, up] of views) {
      const cam = new FreeCamera('c', mid.add(dir.normalize().scale(20)), scene);
      cam.upVector = up ?? Vector3.Up();
      cam.setTarget(mid);
      cam.mode = Camera.ORTHOGRAPHIC_CAMERA;
      cam.orthoTop = r; cam.orthoBottom = -r; cam.orthoLeft = (-r * 4) / 3; cam.orthoRight = (r * 4) / 3;
      scene.activeCamera = cam;
      scene.render();
      const shot = document.createElement('canvas'); shot.width = 640; shot.height = 480;
      shot.getContext('2d')!.drawImage(canvas, 0, 0);
      add(shot);
      cam.dispose();
    }
    engine.dispose();
    document.body.append(row);
  },
};
