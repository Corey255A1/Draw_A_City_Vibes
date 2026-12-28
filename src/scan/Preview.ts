import { ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HemisphericLight, Scene, Vector3 } from '@babylonjs/core';
import type { VehicleId } from '../shared/types';
import { VehicleFactory } from '../vehicles/VehicleFactory';

/** Small turntable showing the freshly colored model. */
export class Preview {
  private constructor(private engine: Engine, private scene: Scene, private onResize: () => void) {}

  static async create(canvas: HTMLCanvasElement, vehicle: VehicleId, texture: HTMLCanvasElement): Promise<Preview> {
    const engine = new Engine(canvas, true, { alpha: true, premultipliedAlpha: true }, true);
    const scene = new Scene(engine);
    const onResize = () => engine.resize();
    const preview = new Preview(engine, scene, onResize);
    try {
      scene.clearColor = new Color4(0, 0, 0, 0);
      const sky = new HemisphericLight('sky', new Vector3(0.2, 1, 0.1), scene);
      sky.intensity = 0.85; sky.groundColor = new Color3(0.55, 0.55, 0.6);
      new DirectionalLight('sun', new Vector3(-0.5, -1, 0.6), scene).intensity = 0.45;
      const factory = new VehicleFactory(scene);
      await factory.preload([vehicle]);
      const model = factory.create(vehicle, texture);
      const size = Math.max(model.radius, model.height * 0.62);
      const camera = new ArcRotateCamera('cam', 0.9, 1.2, size * 3.1, new Vector3(0, model.height * 0.48, 0), scene);
      camera.fov = 0.8;
      camera.minZ = 0.05;
      camera.lowerRadiusLimit = size * 1.8; camera.upperRadiusLimit = size * 5;
      camera.upperBetaLimit = 1.6;
      camera.attachControl(canvas, true);
      camera.useAutoRotationBehavior = true;
      camera.autoRotationBehavior!.idleRotationSpeed = 0.7;
      camera.autoRotationBehavior!.idleRotationWaitTime = 1200;
      // Portrait phones are limited by width, landscape by height.
      const fit = () => { camera.fovMode = engine.getAspectRatio(camera) < 1 ? 1 : 0; };
      scene.onBeforeRenderObservable.add(() => {
        fit();
        const dt = engine.getDeltaTime() / 1000;
        model.animate(dt, dt * 1.2, 0.5);
      });
      window.addEventListener('resize', onResize);
      engine.runRenderLoop(() => scene.render());
      return preview;
    } catch (e) {
      preview.dispose();
      throw e;
    }
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.scene.dispose();
    this.engine.dispose();
  }
}
