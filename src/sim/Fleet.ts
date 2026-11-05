import { VEHICLE_KINDS, type VehicleKind } from './Vehicle';

export type FleetCounts = Record<VehicleKind, number>;

export const FLEET_LABELS: Record<VehicleKind, string> = {
  car: '轿车',
  van: '厢式车',
  bus: '公交',
  taxi: '出租车',
  motorcycle: '摩托',
  bike: '自行车',
};

/** Buses stay scarce; the other kinds carry the city traffic. */
export const DEFAULT_FLEET: FleetCounts = {
  car: 260,
  van: 40,
  bus: 8,
  taxi: 48,
  motorcycle: 32,
  bike: 120,
};

export const FLEET_LIMITS: FleetCounts = {
  car: 600,
  van: 150,
  bus: 40,
  taxi: 150,
  motorcycle: 120,
  bike: 300,
};

const MOTOR_KINDS = ['car', 'van', 'bus', 'taxi', 'motorcycle'] as const;
/** Shares used when only a motor total is known. Buses are a small slice. */
const MOTOR_WEIGHTS: Record<(typeof MOTOR_KINDS)[number], number> = {
  car: 0.68,
  van: 0.11,
  bus: 0.02,
  taxi: 0.12,
  motorcycle: 0.07,
};

export function motorTotal(fleet: FleetCounts): number {
  let n = 0;
  for (const kind of MOTOR_KINDS) n += fleet[kind];
  return n;
}

export function clampFleet(fleet: FleetCounts): FleetCounts {
  const next = {} as FleetCounts;
  for (const kind of VEHICLE_KINDS) next[kind] = clampCount(fleet[kind], FLEET_LIMITS[kind]);
  return next;
}

/** Split a motor total into kinds. The counts add up to `motor`. */
export function fleetFromTotals(motor: number, bikes: number): FleetCounts {
  const motorCount = clampCount(motor, 2_000);
  const parts = MOTOR_KINDS.map((kind) => {
    const exact = motorCount * MOTOR_WEIGHTS[kind];
    return { kind, floor: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  const counts = Object.fromEntries(parts.map((part) => [part.kind, part.floor])) as Omit<FleetCounts, 'bike'>;
  let left = motorCount - parts.reduce((sum, part) => sum + part.floor, 0);
  for (const part of parts.sort((a, b) => b.frac - a.frac)) {
    if (left <= 0) break;
    counts[part.kind] += 1;
    left -= 1;
  }
  return { ...counts, bike: clampCount(bikes, 2_000) };
}

function clampCount(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.round(value)));
}
