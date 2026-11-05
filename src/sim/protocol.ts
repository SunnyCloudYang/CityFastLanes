import type { FleetCounts } from './Fleet';
import type { MapDef } from '../map/types';
import type { PlayerPowers } from './World';

export const SNAPSHOT_STRIDE = 13;
export const PEDESTRIAN_SNAPSHOT_STRIDE = 5;

export type SimulationCommand =
  | { type: 'init'; def: MapDef; fleet: FleetCounts }
  | {
      type: 'step';
      dt: number;
      input?: { id: number; throttle: number; steer: number; handbrake: boolean };
    }
  | { type: 'take' | 'release' | 'protect'; id: number }
  | { type: 'counts'; fleet: FleetCounts }
  | { type: 'signals'; scale: number }
  | { type: 'powers'; powers: PlayerPowers };

export interface SimulationSnapshot {
  type: 'snapshot';
  /** Vehicle data; the original SNAPSHOT_STRIDE layout is unchanged. */
  data: ArrayBuffer;
  /** id, x, y, previous x, previous y for each pedestrian. */
  pedestrianData: ArrayBuffer;
  /** Current lane followed by planned lanes, for observation overlays. */
  routes: Record<number, number[]>;
  collisions: number;
  time: number;
}
