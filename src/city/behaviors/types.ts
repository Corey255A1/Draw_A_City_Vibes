import type { RoadGraph } from '../RoadGraph';
import type { TrafficSim } from '../Traffic';
import type { Rng } from '../rng';

/** pitch > 0 = nose up, roll > 0 = banking right. */
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }
export interface Spot { x: number; y: number; z: number }
export interface Pad extends Spot { id: number; label: string; by: string | null }

/** One-off things the scene should show or play. */
export type CityEvent =
  | { type: 'honk'; id: string }
  | { type: 'crates'; id: string; load: boolean; bay: number }
  | { type: 'busArrive'; id: string; bay: number }
  | { type: 'puff'; x: number; y: number; z: number; color?: string; size?: number };

export interface Env {
  rng: Rng;
  graph: RoadGraph;
  sim: TrafficSim;
  emit(e: CityEvent): void;
}

export interface Behavior {
  readonly pose: Pose;
  status: string;
  /** Metres rolled and engine power 0..1 during the last update. */
  distance: number; power: number;
  /** Paused while the arrival animation plays. */
  hold: boolean;
  /** Extra visual roll (barrel roll). */
  spin?: number;
  /** Crate hanging below (helicopter). */
  carrying?: boolean;
  /** Carry on by itself from here, after somebody drove it. */
  resume?(from: Pose): void;
  update(dt: number): void;
  /** Somebody clicked it. */
  poke(): void;
  dispose(): void;
}
