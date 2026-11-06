import type { Vec2 } from '../core/math';

export type CrimeKind = 'redLight' | 'wrongWay' | 'crash' | 'hitPolice' | 'speeding';

export const CRIME_NAMES: Readonly<Record<CrimeKind, string>> = {
  redLight: '闯红灯',
  wrongWay: '逆行',
  crash: '撞车',
  hitPolice: '袭警',
  speeding: '超速',
};

/** Heat per offence; `speeding` is per second while a patrol watches. */
export const CRIME_HEAT: Readonly<Record<CrimeKind, number>> = { redLight: 12, wrongWay: 9, crash: 14, hitPolice: 45, speeding: 5 };
/** Minimum heat for each star level (index = stars). */
export const STAR_HEAT: readonly number[] = [0, 1, 35, 80, 140, 220];
/** Pursuit units dispatched per star level. */
export const UNITS_PER_STAR: readonly number[] = [0, 1, 2, 4, 6, 8];
export const MAX_STARS = 5;
const MAX_HEAT = 300;
const WITNESS_FACTOR = 1.5;
/** Heat gained per second while police keep visual contact: long chases escalate. */
const CHASE_HEAT_RATE = 1.2;
const BUST_RADIUS = 7.5;
const BUST_SPEED = 1.5;
const BUST_TIME = 3;

/** Seconds out of sight needed to shed one star; higher levels take longer. */
export function evadeTime(stars: number): number {
  return 6 + 4 * stars;
}

/** Police comb this radius around the last sighting; escaping only counts outside it. */
export function searchRadius(stars: number): number {
  return 45 + 15 * stars;
}

export function starsFor(heat: number): number {
  let stars = 0;
  for (let i = 1; i < STAR_HEAT.length; i++) if (heat >= STAR_HEAT[i]) stars = i;
  return stars;
}

export type WantedEventKind = 'crime' | 'starUp' | 'starDown' | 'cleared' | 'busted' | 'swap';

export interface WantedEvent {
  kind: WantedEventKind;
  stars: number;
  crime?: CrimeKind;
}

export interface WantedSnapshot {
  stars: number;
  heat: number;
  /** Some pursuing unit currently has line of sight. */
  seen: boolean;
  /** 0..1 progress towards shedding the next star. */
  evade: number;
  /** 0..1 progress towards being arrested. */
  bust: number;
  units: number;
  /** Unseen but still inside the search circle, so the escape timer is paused. */
  inZone: boolean;
  /** Search circle around the last sighting while police have lost contact. */
  search: { x: number; y: number; r: number } | null;
}

export interface WantedContext {
  seen: boolean;
  position: Vec2;
  heading: number;
  speed: number;
  /** Distance to the closest pursuing unit. */
  nearestUnit: number;
  units: number;
}

export const CALM_WANTED: Readonly<WantedSnapshot> = { stars: 0, heat: 0, seen: false, evade: 0, bust: 0, units: 0, inZone: false, search: null };

/** GTA-style wanted level: crimes raise heat and stars, staying out of sight sheds them one by one. */
export class Wanted {
  private heatValue = 0;
  private level = 0;
  private seenNow = false;
  private unseen = 0;
  private bustTimer = 0;
  private unitCount = 0;
  private zoneHold = false;
  private events: WantedEvent[] = [];
  /** Where police last saw the player; pursuers search here once contact is lost. */
  lastSeen: { pos: Vec2; heading: number } | null = null;

  get stars(): number { return this.level; }
  get heat(): number { return this.heatValue; }
  get seen(): boolean { return this.seenNow; }

  /** `at` is the crime scene: dispatch sends units there even when nobody saw it. */
  crime(kind: CrimeKind, witnessed: boolean, scale = 1, at?: { pos: Vec2; heading: number }): void {
    const before = this.level;
    if (at && (witnessed || kind !== 'speeding')) this.lastSeen = { pos: { ...at.pos }, heading: at.heading };
    this.heatValue = Math.min(MAX_HEAT, this.heatValue + CRIME_HEAT[kind] * scale * (witnessed ? WITNESS_FACTOR : 1));
    if (kind !== 'speeding') this.events.push({ kind: 'crime', crime: kind, stars: this.level });
    this.raise(before);
  }

  step(dt: number, ctx: WantedContext): void {
    this.unitCount = ctx.units;
    if (this.level === 0) {
      this.seenNow = false;
      this.bustTimer = 0;
      return;
    }
    this.seenNow = ctx.seen;
    if (ctx.seen) {
      this.lastSeen = { pos: { ...ctx.position }, heading: ctx.heading };
      this.unseen = 0;
      const before = this.level;
      this.heatValue = Math.min(MAX_HEAT, this.heatValue + CHASE_HEAT_RATE * dt);
      this.raise(before);
    } else {
      this.zoneHold = this.inSearchZone(ctx.position);
      if (!this.zoneHold) {
        this.unseen += dt;
        if (this.unseen >= evadeTime(this.level)) this.drop();
      }
    }
    if (ctx.seen) this.zoneHold = false;
    if (ctx.nearestUnit < BUST_RADIUS && Math.abs(ctx.speed) < BUST_SPEED) this.bustTimer += dt;
    else this.bustTimer = Math.max(0, this.bustTimer - dt * 2);
    if (this.bustTimer >= BUST_TIME) {
      this.clear();
      this.events.push({ kind: 'busted', stars: 0 });
    }
  }

  /** Switching vehicles while unseen throws the police off by one star. */
  swapVehicle(seen: boolean): void {
    if (this.level === 0 || seen) return;
    this.drop('swap');
  }

  clear(): void {
    this.heatValue = 0;
    this.level = 0;
    this.unseen = 0;
    this.bustTimer = 0;
    this.seenNow = false;
    this.lastSeen = null;
  }

  drainEvents(): WantedEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  snapshot(): WantedSnapshot {
    return {
      stars: this.level,
      heat: this.heatValue,
      seen: this.seenNow,
      evade: this.level ? Math.min(1, this.unseen / evadeTime(this.level)) : 0,
      bust: Math.min(1, this.bustTimer / BUST_TIME),
      units: this.unitCount,
      inZone: this.level > 0 && this.zoneHold,
      search: this.level > 0 && this.lastSeen && !this.seenNow ? { ...this.lastSeen.pos, r: searchRadius(this.level) } : null,
    };
  }

  inSearchZone(position: Vec2): boolean {
    if (!this.lastSeen || this.level === 0) return false;
    return Math.hypot(position.x - this.lastSeen.pos.x, position.y - this.lastSeen.pos.y) < searchRadius(this.level);
  }

  private raise(before: number): void {
    const next = Math.max(this.level, starsFor(this.heatValue));
    if (next === this.level) return;
    this.level = Math.min(MAX_STARS, next);
    this.unseen = 0;
    if (this.level > before) this.events.push({ kind: 'starUp', stars: this.level });
  }

  private drop(reason?: 'swap'): void {
    this.level = Math.max(0, this.level - 1);
    this.heatValue = STAR_HEAT[this.level];
    this.unseen = 0;
    if (this.level === 0) this.clear();
    this.events.push({ kind: reason ?? (this.level === 0 ? 'cleared' : 'starDown'), stars: this.level });
  }
}
