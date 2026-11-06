import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/map/maps';
import { Vehicle } from '../src/sim/Vehicle';
import { evadeTime, searchRadius, STAR_HEAT, starsFor, Wanted, type WantedContext, type WantedEvent } from '../src/sim/Wanted';
import { World } from '../src/sim/World';

const DT = 1 / 60;
const here = { x: 0, y: 0 };
const ctx = (patch: Partial<WantedContext> = {}): WantedContext => ({
  seen: false, position: here, heading: 0, speed: 10, nearestUnit: Infinity, units: 1, ...patch,
});

function run(w: Wanted, seconds: number, c: WantedContext): WantedEvent[] {
  const events: WantedEvent[] = [];
  for (let t = 0; t < seconds; t += 0.1) {
    w.step(0.1, c);
    events.push(...w.drainEvents());
  }
  return events;
}

describe('wanted level', () => {
  it('maps heat to stars', () => {
    expect(starsFor(0)).toBe(0);
    expect(starsFor(1)).toBe(1);
    expect(starsFor(STAR_HEAT[3])).toBe(3);
    expect(starsFor(999)).toBe(5);
  });

  it('any offence gives a star; witnessed offences give more heat', () => {
    const quiet = new Wanted();
    quiet.crime('redLight', false);
    const seen = new Wanted();
    seen.crime('redLight', true);
    expect(quiet.stars).toBe(1);
    expect(seen.heat).toBeGreaterThan(quiet.heat);
    expect(quiet.drainEvents().map((e) => e.kind)).toEqual(['crime', 'starUp']);
  });

  it('escalates while police keep visual contact', () => {
    const w = new Wanted();
    w.crime('crash', false);
    w.drainEvents();
    const events = run(w, 30, ctx({ seen: true }));
    expect(w.stars).toBe(2);
    expect(events.filter((e) => e.kind === 'starUp').map((e) => e.stars)).toEqual([2]);
    w.crime('hitPolice', true);
    expect(w.stars).toBeGreaterThanOrEqual(3);
  });

  it('sheds one star per evade window out of sight, then clears', () => {
    const w = new Wanted();
    w.crime('hitPolice', true);
    expect(w.stars).toBe(2);
    let events = run(w, evadeTime(2) - 0.5, ctx());
    expect(w.stars).toBe(2);
    expect(w.snapshot().evade).toBeGreaterThan(0.9);
    events = run(w, 1, ctx());
    expect(events.map((e) => e.kind)).toEqual(['starDown']);
    expect(w.stars).toBe(1);
    // Being spotted again resets the escape timer.
    run(w, evadeTime(1) - 2, ctx());
    run(w, 0.2, ctx({ seen: true }));
    expect(w.snapshot().evade).toBe(0);
    events = run(w, evadeTime(1) + 0.5, ctx({ position: { x: 500, y: 0 } }));
    expect(events.map((e) => e.kind)).toEqual(['cleared']);
    expect(w.stars).toBe(0);
    expect(w.lastSeen).toBeNull();
  });

  it('only counts the escape outside the search zone around the last sighting', () => {
    const w = new Wanted();
    w.crime('crash', false, 1, { pos: { x: 0, y: 0 }, heading: 0 });
    w.drainEvents();
    run(w, evadeTime(1) + 5, ctx({ position: { x: 20, y: 0 } }));
    expect(w.stars).toBe(1);
    expect(w.snapshot().search).toMatchObject({ x: 0, y: 0, r: searchRadius(1) });
    const events = run(w, evadeTime(1) + 0.5, ctx({ position: { x: searchRadius(1) + 5, y: 0 } }));
    expect(events.map((e) => e.kind)).toEqual(['cleared']);
  });

  it('arrests a player who stays stopped next to a unit', () => {
    const w = new Wanted();
    w.crime('crash', true);
    run(w, 2, ctx({ seen: true, speed: 0, nearestUnit: 3 }));
    expect(w.snapshot().bust).toBeGreaterThan(0.5);
    run(w, 1, ctx({ seen: true, speed: 12, nearestUnit: 3 }));
    expect(w.snapshot().bust).toBe(0);
    const events = run(w, 3.5, ctx({ seen: true, speed: 0.5, nearestUnit: 3 }));
    expect(events.map((e) => e.kind)).toContain('busted');
    expect(w.stars).toBe(0);
  });

  it('switching vehicles unseen drops a star, but not under observation', () => {
    const w = new Wanted();
    w.crime('hitPolice', true);
    w.drainEvents();
    w.swapVehicle(true);
    expect(w.stars).toBe(2);
    w.swapVehicle(false);
    expect(w.stars).toBe(1);
    expect(w.drainEvents().map((e) => e.kind)).toEqual(['swap']);
  });
});

function cityWithPlayer(seed = 11) {
  const world = new World(MAPS[0].build(), 80, 0, seed);
  const lane = world.net.roadLanes[Math.floor(world.net.roadLanes.length / 3)];
  const { p, t } = lane.pointAt(lane.length / 2);
  const player = new Vehicle('car', { ...p }, Math.atan2(t.y, t.x), 0, 1);
  world.vehicles.push(player);
  world.takeControl(player);
  return { world, player };
}

describe('police in the world', () => {
  it('keeps a patrol that does not count against the civilian fleet', () => {
    const world = new World(MAPS[0].build(), 80, 0);
    const police = world.policeUnits();
    expect(police.length).toBe(4);
    expect(police.every((u) => u.kind === 'car' && !u.pursuing)).toBe(true);
    expect(world.countKind('car')).toBe(world.targets.car);
    for (let i = 0; i < 600; i++) world.step(DT);
    expect(world.policeUnits().length).toBe(4);
  });

  it('buildings block line of sight', () => {
    const world = new World(MAPS[0].build(), 0, 0);
    const b = world.buildings.find((x) => x.r > 8 && x.r < 30)!;
    const far = { x: b.c.x + b.r + 3, y: b.c.y };
    const near = { x: b.c.x - b.r - 3, y: b.c.y };
    expect(world.lineOfSight(near, far)).toBe(false);
    const lane = world.net.roadLanes.find((l) => l.length > 60 && l.points.length === 2)!;
    expect(world.lineOfSight(lane.pointAt(5).p, lane.pointAt(50).p)).toBe(true);
  });

  it('ramming a car is a crime that dispatches pursuers who close in and arrest a stopped player', () => {
    const { world, player } = cityWithPlayer();
    world.reportCrime('crash', player);
    expect(world.wanted.stars).toBe(1);
    const events: string[] = [];
    let closest = Infinity;
    let pursued = 0;
    for (let i = 0; i < 60 * 90 && !events.includes('busted'); i++) {
      world.step(DT);
      events.push(...world.wanted.drainEvents().map((e) => e.kind));
      const units = world.policeUnits().filter((u) => u.pursuing);
      pursued = Math.max(pursued, units.length);
      for (const u of units) closest = Math.min(closest, Math.hypot(u.pos.x - player.pos.x, u.pos.y - player.pos.y));
    }
    expect(pursued).toBeGreaterThanOrEqual(1);
    expect(closest).toBeLessThan(10);
    expect(events).toContain('busted');
    expect(world.wanted.stars).toBe(0);
    for (let i = 0; i < 10; i++) world.step(DT);
    expect(world.policeUnits().some((u) => u.pursuing || u.controller === 'pursuit')).toBe(false);
  });

  it('crashing into traffic raises the wanted level', () => {
    const { world, player } = cityWithPlayer(4);
    const victim = world.vehicles.find((v) => v.controller === 'ai' && !v.police && !v.isBike)!;
    world.protectedIds.add(victim.id);
    player.pos.x = victim.pos.x - Math.cos(victim.heading) * 3;
    player.pos.y = victim.pos.y - Math.sin(victim.heading) * 3;
    player.heading = victim.heading;
    player.speed = 10;
    player.input.throttle = 1;
    for (let i = 0; i < 30 && world.wanted.stars === 0; i++) world.step(DT);
    expect(world.wanted.stars).toBeGreaterThanOrEqual(1);
  });

  it('can be switched off', () => {
    const { world, player } = cityWithPlayer();
    world.reportCrime('hitPolice', player);
    world.setPolice(false);
    expect(world.wanted.stars).toBe(0);
    expect(world.policeUnits()).toHaveLength(0);
    world.reportCrime('crash', player);
    for (let i = 0; i < 120; i++) world.step(DT);
    expect(world.wanted.stars).toBe(0);
    expect(world.policeUnits()).toHaveLength(0);
  });
});
