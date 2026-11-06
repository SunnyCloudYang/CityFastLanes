import type { FleetCounts } from './Fleet';
import type { MapDef } from '../map/types';
import type { WantedEvent, WantedSnapshot } from './Wanted';
import type { PlayerPowers } from './World';

/** …, controller (0 ai / 1 player / 2 pursuit), police flags (bit 0 police, bit 1 pursuing). */
export const SNAPSHOT_STRIDE = 14;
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
  | { type: 'powers'; powers: PlayerPowers }
  | { type: 'police'; enabled: boolean };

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
  wanted: WantedSnapshot;
  /** Every wanted event since the previous snapshot; consumers must not drop them. */
  wantedEvents: WantedEvent[];
}
