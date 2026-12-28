import {
  type AbstractMesh, type AssetContainer, Color3, DynamicTexture, LoadAssetContainerAsync, Material, Quaternion,
  type Scene, StandardMaterial, Texture, TransformNode, Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { assetUrl } from '../shared/loadTemplate';
import { VEHICLE_IDS, type VehicleId } from '../shared/types';

export interface VehicleModel {
  id: VehicleId;
  root: TransformNode;
  meshes: AbstractMesh[];
  radius: number;
  height: number;
  animate(dt: number, distance: number, power: number): void;
  dispose(): void;
}

interface Shared { material: StandardMaterial; users: number }

const X = Vector3.Right(), Y = Vector3.Up(), Z = Vector3.Forward();

export class VehicleFactory {
  private containers = new Map<VehicleId, Promise<AssetContainer>>();
  private loaded = new Map<VehicleId, AssetContainer>();
  private materials = new Map<string | HTMLCanvasElement, Shared>();

  constructor(private scene: Scene) {}

  async preload(ids: VehicleId[] = [...VEHICLE_IDS]): Promise<void> {
    await Promise.all(ids.map((id) => {
      let p = this.containers.get(id);
      if (!p) {
        p = LoadAssetContainerAsync(assetUrl(`assets/vehicles/${id}.glb`), this.scene)
          .then((c) => { this.loaded.set(id, c); return c; });
        p.catch(() => this.containers.delete(id));
        this.containers.set(id, p);
      }
      return p;
    }));
  }

  /** Models with the same texture source share one material. */
  private acquire(source: string | HTMLCanvasElement): Shared {
    let s = this.materials.get(source);
    if (!s) {
      const material = new StandardMaterial('vehicle-paint', this.scene);
      // glTF UVs have v pointing down, so the image must not be flipped on upload.
      let texture: Texture;
      if (typeof source === 'string') texture = new Texture(source, this.scene, false, false);
      else {
        const t = new DynamicTexture('vehicle-canvas', source, this.scene, true);
        t.update(false);
        texture = t;
      }
      texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
      texture.anisotropicFilteringLevel = 8;
      material.diffuseTexture = texture;
      material.specularColor = new Color3(0.12, 0.12, 0.12);
      material.specularPower = 48;
      material.transparencyMode = Material.MATERIAL_OPAQUE;
      s = { material, users: 0 };
      this.materials.set(source, s);
    }
    s.users++;
    return s;
  }

  create(id: VehicleId, source: string | HTMLCanvasElement): VehicleModel {
    const container = this.loaded.get(id);
    if (!container) throw new Error(`Vehicle ${id} is not preloaded`);
    const shared = this.acquire(source);
    const root = new TransformNode(`vehicle-${id}`, this.scene);
    const inst = container.instantiateModelsToScene((n) => n, false, { doNotInstantiate: true });
    for (const n of inst.rootNodes) n.parent = root;
    const meshes = root.getChildMeshes(false);
    for (const m of meshes) m.material = shared.material;

    root.computeWorldMatrix(true);
    const { min, max } = root.getHierarchyBoundingVectors(true);
    const spinners: { node: TransformNode; rest: Quaternion; axis: Vector3; perMetre: number; perSecond: number; angle: number }[] = [];
    const flames: { node: TransformNode; scale: Vector3 }[] = [];
    for (const node of root.getChildTransformNodes(false)) {
      const add = (axis: Vector3, perMetre: number, perSecond: number) =>
        spinners.push({ node, rest: node.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(node.rotation), axis, perMetre, perSecond, angle: 0 });
      if (/^wheel_/.test(node.name)) {
        const b = node.getHierarchyBoundingVectors(true);
        add(X, 2 / Math.max(0.1, b.max.y - b.min.y), 0);
      } else if (node.name === 'prop') add(Z, 0, 38);
      else if (node.name === 'rotor') add(Y, 0, 26);
      else if (node.name === 'tailrotor') add(X, 0, 40);
      else if (node.name === 'flame') { flames.push({ node, scale: node.scaling.clone() }); node.setEnabled(false); }
    }
    let time = 0, disposed = false;
    return {
      id, root, meshes,
      radius: Math.hypot(max.x - min.x, max.z - min.z) / 2,
      height: max.y - min.y,
      animate(dt, distance, power) {
        time += dt;
        for (const s of spinners) {
          const step = distance * s.perMetre + dt * power * s.perSecond;
          if (!step) continue;
          s.angle = (s.angle + step) % (Math.PI * 2);
          s.node.rotationQuaternion = s.rest.multiply(Quaternion.RotationAxis(s.axis, s.angle));
        }
        for (const f of flames) {
          f.node.setEnabled(power > 0.02);
          const flicker = 1 + 0.18 * Math.sin(time * 41) + 0.1 * Math.sin(time * 67);
          f.node.scaling.copyFrom(f.scale).scaleInPlace(Math.max(0.05, power) * flicker);
        }
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        root.dispose(false, false);
        if (--shared.users === 0) {
          this.materials.delete(source);
          shared.material.dispose(false, true);
        }
      },
    };
  }
}
