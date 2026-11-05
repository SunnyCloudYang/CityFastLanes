import { distance, type Vec2 } from '../core/math';
import { Random } from '../core/Random';
import { satMTV } from './Collision';
import type { Vehicle } from './Vehicle';
import { NO_POWERS, type PlayerPowers, type World } from './World';

export type PowerKind = keyof PlayerPowers;
export type PickupKind = 'star' | PowerKind | 'clock';

export interface Pickup {
  id: number;
  kind: PickupKind;
  pos: Vec2;
  /** Stars come in short ink trails along a lane; collecting a whole trail pays a bonus. */
  trail: number;
}

export type DashEventKind = 'star' | 'trail' | 'nearMiss' | 'power' | 'time' | 'delivery' | 'crash' | 'violation' | 'combo' | 'end';

export interface DashEvent {
  kind: DashEventKind;
  text: string;
  points: number;
  pos: Vec2;
}

export type DashRank = 'S' | 'A' | 'B' | 'C' | 'D';

export interface DashResult {
  score: number;
  rank: DashRank;
  stars: number;
  trails: number;
  nearMisses: number;
  deliveries: number;
  crashes: number;
  maxMultiplier: number;
}

export interface DashStepInput {
  /** The player hit something this step. */
  crashed: boolean;
  /** Traffic violations recorded this step. */
  violations: number;
}

export interface DashOptions {
  seed?: number;
  duration?: number;
}

export const POWER_DURATION: Readonly<Record<PowerKind, number>> = { boost: 6, ghost: 7, siren: 8 };
export const POWER_NAMES: Readonly<Record<PickupKind, string>> = { star: '墨水星', boost: '火箭铅笔', ghost: '橡皮幽灵', siren: '警笛', clock: '沙漏' };
const RANKS: readonly [DashRank, number][] = [['S', 4000], ['A', 2500], ['B', 1300], ['C', 500]];
const TRAIL_LENGTH = 5;
const TRAIL_SPACING = 7;
const TRAIL_TARGET = 10;
const POWER_TARGET = 5;
const NEAR_RADIUS = 55;
const FAR_RADIUS = 280;
const DESPAWN_RADIUS = 420;
const COLLECT_RADIUS = 3.6;
export const COMBO_WINDOW = 3.5;
const CHAIN_PER_LEVEL = 6;
const MAX_MULTIPLIER = 5;
const NEAR_MISS_CLEARANCE = 1.1;
const NEAR_MISS_SPEED = 7;
const NEAR_MISS_COOLDOWN = 3;
const CRASH_COOLDOWN = 1.2;
const DELIVERY_TIME_BONUS = 12;
const CLOCK_TIME_BONUS = 8;

/** A timed arcade run: collect ink stars, scrape past traffic and chain combos. */
export class DoodleDash {
  readonly duration: number;
  private readonly rng: Random;
  private readonly list: Pickup[] = [];
  private readonly trailLeft = new Map<number, number>();
  private readonly nearMissAt = new Map<number, number>();
  private readonly timers: Record<PowerKind, number> = { boost: 0, ghost: 0, siren: 0 };
  private running = false;
  private remaining = 0;
  private elapsed = 0;
  private points = 0;
  private chainCount = 0;
  private comboRemaining = 0;
  private lastCrash = -Infinity;
  private nextId = 1;
  private nextTrail = 1;
  private pending: DashEvent[] = [];
  private stats = { stars: 0, trails: 0, nearMisses: 0, deliveries: 0, crashes: 0, maxMultiplier: 1 };

  constructor(options: DashOptions = {}) {
    this.rng = new Random(options.seed ?? 7);
    this.duration = options.duration ?? 120;
  }

  get active(): boolean { return this.running; }
  get timeLeft(): number { return this.remaining; }
  get score(): number { return this.points; }
  get chain(): number { return this.chainCount; }
  get comboLeft(): number { return this.comboRemaining; }
  get multiplier(): number { return Math.min(MAX_MULTIPLIER, 1 + Math.floor(this.chainCount / CHAIN_PER_LEVEL)); }
  get pickups(): readonly Pickup[] { return this.list; }
  get powerTimers(): Readonly<Record<PowerKind, number>> { return this.timers; }

  get powers(): PlayerPowers {
    if (!this.running) return { ...NO_POWERS };
    return { boost: this.timers.boost > 0, ghost: this.timers.ghost > 0, siren: this.timers.siren > 0 };
  }

  get result(): DashResult {
    return { score: this.points, rank: rankFor(this.points), ...this.stats };
  }

  start(world: World, player: Vehicle): void {
    this.running = true;
    this.remaining = this.duration;
    this.elapsed = 0;
    this.points = 0;
    this.chainCount = 0;
    this.comboRemaining = 0;
    this.lastCrash = -Infinity;
    this.pending = [];
    this.list.length = 0;
    this.trailLeft.clear();
    this.nearMissAt.clear();
    for (const kind of Object.keys(this.timers) as PowerKind[]) this.timers[kind] = 0;
    this.stats = { stars: 0, trails: 0, nearMisses: 0, deliveries: 0, crashes: 0, maxMultiplier: 1 };
    this.refill(world, player.pos);
  }

  /** Ends the run early, e.g. when the player gives control back. */
  stop(): DashResult {
    this.running = false;
    this.list.length = 0;
    return this.result;
  }

  /** Rewards a completed delivery objective. */
  award(pos: Vec2): void {
    if (!this.running) return;
    this.stats.deliveries++;
    this.remaining += DELIVERY_TIME_BONUS;
    this.gainChain(3);
    this.pending.push(this.earn('delivery', `送达！+${DELIVERY_TIME_BONUS}s`, 250, pos));
  }

  step(world: World, player: Vehicle, dt: number, input: DashStepInput): DashEvent[] {
    const events = this.pending;
    this.pending = [];
    if (!this.running) return events;
    this.elapsed += dt;
    this.remaining = Math.max(0, this.remaining - dt);
    for (const kind of Object.keys(this.timers) as PowerKind[]) this.timers[kind] = Math.max(0, this.timers[kind] - dt);
    if (this.comboRemaining > 0) {
      this.comboRemaining = Math.max(0, this.comboRemaining - dt);
      if (this.comboRemaining === 0) this.chainCount = 0;
    }

    this.collect(player, events);
    this.detectNearMisses(world, player, events);

    if (input.crashed && this.timers.ghost <= 0 && this.elapsed - this.lastCrash > CRASH_COOLDOWN) {
      this.lastCrash = this.elapsed;
      this.stats.crashes++;
      this.chainCount = 0;
      this.comboRemaining = 0;
      events.push(this.lose('crash', '砰！', 60, player.pos));
    }
    for (let i = 0; i < input.violations; i++) {
      this.chainCount = 0;
      this.comboRemaining = 0;
      events.push(this.lose('violation', '违章！', 40, player.pos));
    }

    this.despawnFar(player.pos);
    this.refill(world, player.pos);

    if (this.remaining <= 0) {
      this.running = false;
      this.list.length = 0;
      events.push({ kind: 'end', text: `时间到！评级 ${rankFor(this.points)}`, points: 0, pos: { ...player.pos } });
    }
    return events;
  }

  private collect(player: Vehicle, events: DashEvent[]): void {
    const reach = COLLECT_RADIUS + player.spec.length / 2 - 1;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const pickup = this.list[i];
      if (distance(pickup.pos, player.pos) > reach) continue;
      this.removeAt(i);
      if (pickup.kind === 'star') {
        this.stats.stars++;
        this.gainChain(1);
        events.push(this.earn('star', '叮', 10, pickup.pos));
        const left = (this.trailLeft.get(pickup.trail) ?? 1) - 1;
        if (left > 0) this.trailLeft.set(pickup.trail, left);
        else {
          this.trailLeft.delete(pickup.trail);
          this.stats.trails++;
          this.gainChain(2);
          events.push(this.earn('trail', '一笔画！', 100, pickup.pos));
        }
      } else if (pickup.kind === 'clock') {
        this.remaining += CLOCK_TIME_BONUS;
        events.push(this.earn('time', `+${CLOCK_TIME_BONUS}s`, 20, pickup.pos));
      } else {
        this.timers[pickup.kind] = POWER_DURATION[pickup.kind];
        events.push(this.earn('power', `${POWER_NAMES[pickup.kind]}！`, 20, pickup.pos));
      }
    }
  }

  private detectNearMisses(world: World, player: Vehicle, events: DashEvent[]): void {
    if (Math.abs(player.speed) < NEAR_MISS_SPEED || this.timers.ghost > 0) return;
    const mine = player.corners();
    for (const other of world.vehicles) {
      if (other === player || Math.abs(other.pos.x - player.pos.x) > 9 || Math.abs(other.pos.y - player.pos.y) > 9) continue;
      const last = this.nearMissAt.get(other.id);
      if (last !== undefined && this.elapsed - last < NEAR_MISS_COOLDOWN) continue;
      const theirs = other.corners();
      if (satMTV(mine, theirs)) {
        // Touching never counts as skilful.
        this.nearMissAt.set(other.id, this.elapsed);
        continue;
      }
      if (clearance(mine, theirs) > NEAR_MISS_CLEARANCE) continue;
      const relative = Math.hypot(
        Math.cos(player.heading) * player.speed - Math.cos(other.heading) * other.speed,
        Math.sin(player.heading) * player.speed - Math.sin(other.heading) * other.speed,
      );
      if (relative < 4) continue;
      this.nearMissAt.set(other.id, this.elapsed);
      this.stats.nearMisses++;
      this.gainChain(2);
      events.push(this.earn('nearMiss', '擦肩而过！', 40, { x: (player.pos.x + other.pos.x) / 2, y: (player.pos.y + other.pos.y) / 2 }));
    }
  }

  private gainChain(amount: number): void {
    const before = this.multiplier;
    this.chainCount += amount;
    this.comboRemaining = COMBO_WINDOW;
    const after = this.multiplier;
    this.stats.maxMultiplier = Math.max(this.stats.maxMultiplier, after);
    if (after > before) this.pending.push({ kind: 'combo', text: `连击 ×${after}`, points: 0, pos: { x: 0, y: 0 } });
  }

  private earn(kind: DashEventKind, text: string, base: number, pos: Vec2): DashEvent {
    const points = base * this.multiplier;
    this.points += points;
    return { kind, text, points, pos: { ...pos } };
  }

  private lose(kind: DashEventKind, text: string, penalty: number, pos: Vec2): DashEvent {
    const points = -Math.min(penalty, this.points);
    this.points += points;
    return { kind, text, points, pos: { ...pos } };
  }

  private removeAt(i: number): void {
    this.list.splice(i, 1);
  }

  /** Drops pickups left far behind; a star trail goes as a whole so it stays completable. */
  private despawnFar(centre: Vec2): void {
    const stale = new Set<number>();
    for (const p of this.list) if (p.kind === 'star' && distance(p.pos, centre) > DESPAWN_RADIUS) stale.add(p.trail);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (p.kind === 'star' ? stale.has(p.trail) : distance(p.pos, centre) > DESPAWN_RADIUS) this.removeAt(i);
    }
    for (const trail of stale) this.trailLeft.delete(trail);
  }

  private refill(world: World, centre: Vec2): void {
    const powerCount = this.list.reduce((n, p) => n + (p.kind === 'star' ? 0 : 1), 0);
    if (this.trailLeft.size >= TRAIL_TARGET && powerCount >= POWER_TARGET) return;
    const lanes = world.net.roadLanes.filter((lane) => {
      const mid = lane.pointAt(lane.length / 2).p;
      const d = distance(mid, centre);
      return d > NEAR_RADIUS && d < FAR_RADIUS && lane.length > TRAIL_LENGTH * TRAIL_SPACING + 10;
    });
    if (!lanes.length) return;
    let trails = this.trailLeft.size;
    for (let attempt = 0; trails < TRAIL_TARGET && attempt < TRAIL_TARGET * 3; attempt++) {
      const lane = this.rng.pick(lanes);
      const start = this.rng.range(5, lane.length - TRAIL_LENGTH * TRAIL_SPACING - 5);
      const trail = this.nextTrail++;
      for (let k = 0; k < TRAIL_LENGTH; k++) {
        this.list.push({ id: this.nextId++, kind: 'star', pos: { ...lane.pointAt(start + k * TRAIL_SPACING).p }, trail });
      }
      this.trailLeft.set(trail, TRAIL_LENGTH);
      trails++;
    }
    let powers = powerCount;
    for (let attempt = 0; powers < POWER_TARGET && attempt < POWER_TARGET * 3; attempt++) {
      const lane = this.rng.pick(lanes);
      const kind = this.rng.pick<PickupKind>(['boost', 'boost', 'ghost', 'siren', 'siren', 'clock']);
      this.list.push({ id: this.nextId++, kind, pos: { ...lane.pointAt(this.rng.range(0.3, 0.7) * lane.length).p }, trail: 0 });
      powers++;
    }
  }
}

export function rankFor(score: number): DashRank {
  for (const [rank, min] of RANKS) if (score >= min) return rank;
  return 'D';
}

/** Smallest distance between two non-overlapping convex polygons. */
export function clearance(a: readonly Vec2[], b: readonly Vec2[]): number {
  let best = Infinity;
  for (const [points, poly] of [[a, b], [b, a]] as const) {
    for (const p of points) {
      for (let i = 0; i < poly.length; i++) best = Math.min(best, segmentDistance(p, poly[i], poly[(i + 1) % poly.length]));
    }
  }
  return best;
}

function segmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2)) : 0;
  return Math.hypot(p.x - a.x - abx * t, p.y - a.y - aby * t);
}
