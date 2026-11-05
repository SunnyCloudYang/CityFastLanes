import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/map/maps';
import { clearance, DoodleDash, POWER_DURATION, rankFor } from '../src/sim/DoodleDash';
import { Vehicle } from '../src/sim/Vehicle';
import { World } from '../src/sim/World';

const DT = 1 / 60;
const calm = { crashed: false, violations: 0 };

function setup() {
  const world = new World(MAPS[0].build(), 0, 0);
  const lane = world.net.roadLanes[Math.floor(world.net.roadLanes.length / 2)];
  const { p, t } = lane.pointAt(lane.length / 2);
  const player = new Vehicle('car', { ...p }, Math.atan2(t.y, t.x), 0, 1);
  world.vehicles.push(player);
  world.takeControl(player);
  const dash = new DoodleDash({ seed: 3, duration: 60 });
  dash.start(world, player);
  return { world, player, dash };
}

function moveTo(v: Vehicle, x: number, y: number): void {
  v.pos.x = x; v.pos.y = y;
}

describe('Doodle Dash', () => {
  it('scatters star trails and power-ups on nearby roads', () => {
    const { dash, player } = setup();
    const stars = dash.pickups.filter((p) => p.kind === 'star');
    expect(stars.length).toBe(50);
    expect(dash.pickups.length - stars.length).toBe(5);
    for (const p of dash.pickups) expect(Math.hypot(p.pos.x - player.pos.x, p.pos.y - player.pos.y)).toBeLessThan(330);
  });

  it('scores stars with a growing combo and pays a bonus for a whole trail', () => {
    const { world, player, dash } = setup();
    const trail = dash.pickups.find((p) => p.kind === 'star')!.trail;
    const kinds: string[] = [];
    for (const star of dash.pickups.filter((p) => p.trail === trail)) {
      moveTo(player, star.pos.x, star.pos.y);
      kinds.push(...dash.step(world, player, DT, calm).map((e) => e.kind));
    }
    expect(kinds.filter((k) => k === 'star').length).toBeGreaterThanOrEqual(5);
    expect(kinds).toContain('trail');
    expect(dash.chain).toBeGreaterThanOrEqual(7);
    expect(dash.multiplier).toBeGreaterThanOrEqual(2);
    expect(dash.score).toBeGreaterThanOrEqual(50 + 100);
    expect(dash.pickups.filter((p) => p.trail === trail)).toHaveLength(0);
  });

  it('drops the combo when its window runs out or the player crashes', () => {
    const { world, player, dash } = setup();
    const star = dash.pickups.find((p) => p.kind === 'star')!;
    moveTo(player, star.pos.x, star.pos.y);
    dash.step(world, player, DT, calm);
    expect(dash.chain).toBe(1);
    moveTo(player, player.pos.x + 500, player.pos.y + 500);
    dash.step(world, player, 4, calm);
    expect(dash.chain).toBe(0);
    const before = dash.score;
    const events = dash.step(world, player, DT, { crashed: true, violations: 1 });
    expect(events.map((e) => e.kind)).toEqual(['crash', 'violation']);
    expect(dash.score).toBeLessThan(before);
    expect(dash.score).toBeGreaterThanOrEqual(0);
  });

  it('turns power-up pickups into timed player powers', () => {
    const { world, player, dash } = setup();
    const power = dash.pickups.find((p) => p.kind === 'boost' || p.kind === 'ghost' || p.kind === 'siren')!;
    moveTo(player, power.pos.x, power.pos.y);
    const events = dash.step(world, player, DT, calm);
    expect(events.some((e) => e.kind === 'power')).toBe(true);
    const kind = power.kind as keyof typeof POWER_DURATION;
    expect(dash.powers[kind]).toBe(true);
    dash.step(world, player, POWER_DURATION[kind] + 0.1, calm);
    expect(dash.powers[kind]).toBe(false);
  });

  it('rewards a close, fast pass once and ignores contact', () => {
    const { world, player, dash } = setup();
    const h = player.heading;
    const side = { x: -Math.sin(h), y: Math.cos(h) };
    const gap = player.spec.width + 0.6;
    const other = new Vehicle('car', { x: player.pos.x + side.x * gap, y: player.pos.y + side.y * gap }, h + Math.PI, 0, 1);
    world.vehicles.push(other);
    player.speed = 12;
    other.speed = 8;
    expect(dash.step(world, player, DT, calm).map((e) => e.kind)).toContain('nearMiss');
    expect(dash.step(world, player, DT, calm).map((e) => e.kind)).not.toContain('nearMiss');

    const touching = new Vehicle('car', { x: player.pos.x - side.x * 1.2, y: player.pos.y - side.y * 1.2 }, h + Math.PI, 0, 1);
    world.vehicles.push(touching);
    touching.speed = 8;
    expect(dash.step(world, player, DT, calm).map((e) => e.kind)).not.toContain('nearMiss');
  });

  it('ends with a rank when time runs out and adds time for deliveries', () => {
    const { world, player, dash } = setup();
    dash.award(player.pos);
    expect(dash.timeLeft).toBe(72);
    const events = dash.step(world, player, 80, calm);
    expect(events.map((e) => e.kind)).toEqual(['delivery', 'end']);
    expect(dash.active).toBe(false);
    expect(dash.pickups).toHaveLength(0);
    expect(dash.result.deliveries).toBe(1);
    expect(rankFor(dash.result.score)).toBe(dash.result.rank);
    expect(rankFor(5000)).toBe('S');
    expect(rankFor(0)).toBe('D');
  });

  it('measures the gap between separated boxes', () => {
    const box = (x: number) => [{ x, y: 0 }, { x: x + 1, y: 0 }, { x: x + 1, y: 1 }, { x, y: 1 }];
    expect(clearance(box(0), box(1.5))).toBeCloseTo(0.5);
  });
});

describe('player powers in the world', () => {
  function drivingWorld() {
    const { world, player } = setup();
    player.input.throttle = 1;
    return { world, player };
  }

  it('boost raises the top speed', () => {
    const plain = drivingWorld();
    const boosted = drivingWorld();
    boosted.world.powers.boost = true;
    for (let i = 0; i < 60 * 20; i++) { plain.world.step(DT); boosted.world.step(DT); }
    expect(plain.player.speed).toBeLessThanOrEqual(plain.player.spec.maxSpeed + 1e-6);
    expect(boosted.player.speed).toBeGreaterThan(plain.player.spec.maxSpeed * 1.2);
  });

  it('ghost passes through traffic without collisions', () => {
    const world = new World(MAPS[0].build(), 30, 0);
    const blocker = world.vehicles.find((v) => !v.isBike)!;
    world.protectedIds.add(blocker.id);
    const player = new Vehicle('car', { ...blocker.pos }, blocker.heading, 0, 1);
    world.vehicles.push(player);
    world.takeControl(player);
    world.powers.ghost = true;
    world.step(DT);
    expect(world.collisionCount).toBe(0);
    world.powers.ghost = false;
    world.step(DT);
    expect(world.collisionCount).toBeGreaterThan(0);
  });

  it('siren makes AI traffic ahead slow down', () => {
    const run = (siren: boolean) => {
      const world = new World(MAPS[0].build(), 120, 0, 5);
      const ai = world.vehicles.find((v) => v.kind === 'car' && v.lane?.kind === 'road' && v.lane.length - v.s > 60)!;
      world.protectedIds.add(ai.id);
      for (let i = 0; i < 60 * 4; i++) world.step(DT);
      const lane = ai.lane!;
      const back = lane.pointAt(Math.max(0, ai.s - 15));
      const player = new Vehicle('car', { ...back.p }, Math.atan2(back.t.y, back.t.x), 0, 1);
      world.vehicles.push(player);
      world.takeControl(player);
      world.powers.siren = siren;
      for (let i = 0; i < 60 * 3; i++) world.step(DT);
      return ai.speed;
    };
    expect(run(true)).toBeLessThan(2);
    expect(run(false)).toBeGreaterThan(2);
  });
});
