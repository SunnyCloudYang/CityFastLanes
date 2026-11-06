import type { SketchStyle } from '../render/sketch/SketchRenderer';
import { clampFleet, DEFAULT_FLEET, fleetFromTotals, type FleetCounts } from '../sim/Fleet';
import { VEHICLE_KINDS } from '../sim/Vehicle';

export interface Settings {
  mapId: string;
  fleet: FleetCounts;
  style: SketchStyle;
  night: number;
  sketch: boolean;
  police: boolean;
}

const KEY = 'city-fast-lanes.settings.v1';
const STYLES: SketchStyle[] = ['pencil', 'pen', 'blueprint', 'charcoal'];

export function loadSettings(storage?: Storage): Settings {
  const fallback: Settings = { mapId: 'downtown', fleet: { ...DEFAULT_FLEET }, style: 'pencil', night: 0, sketch: true, police: true };
  try {
    const target = storage ?? (typeof localStorage === 'undefined' ? null : localStorage);
    const value: unknown = target ? JSON.parse(target.getItem(KEY) ?? '{}') : {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
    const data = value as Record<string, unknown>;
    const urlMap = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('map');
    return {
      mapId: urlMap || stringValue(data.mapId, fallback.mapId),
      fleet: fleetFromSaved(data),
      style: STYLES.includes(data.style as SketchStyle) ? (data.style as SketchStyle) : fallback.style,
      night: numberValue(data.night, 0, 1, fallback.night),
      sketch: typeof data.sketch === 'boolean' ? data.sketch : fallback.sketch,
      police: typeof data.police === 'boolean' ? data.police : fallback.police,
    };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: Settings, storage?: Storage): void {
  try {
    (storage ?? localStorage).setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private browsing/quota errors must never interrupt the simulation.
  }
}

/** Prefer an explicit per-kind fleet. Older saves only stored motor and bike totals. */
function fleetFromSaved(data: Record<string, unknown>): FleetCounts {
  const saved = data.fleet;
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    const record = saved as Record<string, unknown>;
    if (VEHICLE_KINDS.every((kind) => typeof record[kind] === 'number')) {
      return clampFleet(record as unknown as FleetCounts);
    }
  }
  const cars = numberValue(data.cars, 0, 800, 400);
  const bikes = numberValue(data.bikes, 0, 240, 120);
  if ((cars === 400 && bikes === 120) || (cars === 70 && bikes === 20)) return { ...DEFAULT_FLEET };
  return clampFleet(fleetFromTotals(cars, bikes));
}

function numberValue(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' && value ? value : fallback;
}
