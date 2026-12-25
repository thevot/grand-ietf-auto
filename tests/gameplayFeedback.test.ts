import { describe, expect, it } from 'vitest';
import { getVehicleSpecById } from '../src/core/ContentLoader';
import { GAME_CONFIG } from '../src/core/Config';
import {
  aimAlongRoute,
  chaseControls,
  isInView,
  isPlayerAtFault,
  PATROL_PROFILES,
  patrolProfile,
  pickHiddenPoint,
  stepStuck,
} from '../src/systems/PatrolTactics';
import { computeShorelineSegments, isPointInWater, RFC_CITY_LAYOUT } from '../src/world/CityMap';
import { computeDrivingStep, SAND_SPEED_FACTOR } from '../src/world/DrivingPhysics';
import {
  createInitialStaminaState,
  FOOT_SPRINT_MULTIPLIER,
  stepStamina,
  stepSwimFatigue,
  SWIM_GRACE_MS,
} from '../src/world/FootPhysics';
import { hornFleeDirection } from '../src/world/hornReaction';

describe('a wedged chaser', () => {
  it('backs all the way out instead of creeping backwards', () => {
    let state = { stuckMs: 0, backingMs: 0, backingUp: false };
    const run = (ms: number, wedged: boolean) => {
      const backing: boolean[] = [];
      for (let t = 0; t < ms; t += 100) {
        state = stepStuck(state, 100, wedged);
        backing.push(state.backingUp);
      }
      return backing;
    };

    expect(run(1100, true)).not.toContain(true);
    // It starts to move as soon as it backs up, which must not cut the manoeuvre short.
    expect(run(700, false)).toEqual(Array(7).fill(true));
    expect(run(100, false)).toEqual([false]);
  });
});

describe('a chaser following the streets', () => {
  // West along a road, then south at the corner
  const route = [
    { x: 600, y: 300 },
    { x: 200, y: 300 },
    { x: 200, y: 900 },
  ];

  it('steers a little way ahead on the route, around the corner when it is near', () => {
    expect(aimAlongRoute(route, { x: 600, y: 300 }, 110).target).toEqual({ x: 490, y: 300 });
    expect(aimAlongRoute(route, { x: 260, y: 310 }, 110).target).toEqual({ x: 200, y: 350 });
  });

  it('knows how far is left and where the corner is', () => {
    const start = aimAlongRoute(route, { x: 600, y: 300 }, 110);
    expect(start.remaining).toBe(1000);
    expect(start.toCorner).toBe(400);
    const past = aimAlongRoute(route, { x: 200, y: 500 }, 110);
    expect(past.remaining).toBeCloseTo(400);
    expect(past.toCorner).toBe(Infinity);
  });

  it('does not take the step from a lane onto the road for a corner', () => {
    const fromLane = [{ x: 600, y: 334 }, { x: 600, y: 300 }, { x: 200, y: 300 }];
    expect(aimAlongRoute(fromLane, fromLane[0]!, 110).toCorner).toBe(Infinity);
  });

  it('heads for the end of a route shorter than its reach', () => {
    const short = [{ x: 0, y: 0 }, { x: 40, y: 0 }];
    expect(aimAlongRoute(short, { x: 0, y: 0 }, 110).target).toEqual({ x: 40, y: 0 });
    expect(aimAlongRoute([], { x: 5, y: 5 }, 110).target).toEqual({ x: 5, y: 5 });
  });
});

describe('police pressure scales with the Wanted stars', () => {
  it('never gets gentler as the stars go up', () => {
    for (let stars = 2; stars <= 5; stars++) {
      const lower = patrolProfile(stars - 1);
      const higher = patrolProfile(stars);
      expect(higher.chasers).toBeGreaterThanOrEqual(lower.chasers);
      expect(higher.speedCap).toBeGreaterThan(lower.speedCap);
      expect(higher.sightPx).toBeGreaterThan(lower.sightPx);
      expect(higher.standoffPx).toBeLessThanOrEqual(lower.standoffPx);
    }
    expect(PATROL_PROFILES).toHaveLength(6);
    expect(patrolProfile(0).chasers).toBe(0);
  });

  it('keeps 1★ a warning: one unit, outrun by sprinting, no ramming, backup or roadblocks', () => {
    const warning = patrolProfile(1);
    expect(warning.chasers).toBe(1);
    expect(warning.speedCap).toBeLessThan(GAME_CONFIG.FOOT_SPEED * FOOT_SPRINT_MULTIPLIER);
    expect(warning.standoffPx).toBeGreaterThan(100);
    expect(warning.reinforceCooldownMs).toBeNull();
    expect(warning.roadblocks).toBe(false);
  });

  it('holds at its standoff distance without braking into reverse', () => {
    const profile = patrolProfile(1);
    const arriving = chaseControls({ distance: 140, profile, forwardSpeed: 4, playerSpeed: 0 });
    expect(arriving.throttle).toBe(0);
    expect(arriving.brake).toBeGreaterThan(0);

    const stopped = chaseControls({ distance: 140, profile, forwardSpeed: 0.2, playerSpeed: 0 });
    expect(stopped).toEqual({ desiredSpeed: 0, throttle: 0, brake: 0 });

    const far = chaseControls({ distance: 600, profile, forwardSpeed: 1, playerSpeed: 0 });
    expect(far.throttle).toBeGreaterThan(0);
    expect(far.desiredSpeed).toBe(profile.speedCap);
  });

  it('slows for a limit set by the road', () => {
    const profile = patrolProfile(5);
    const braking = chaseControls({ distance: 600, profile, forwardSpeed: 9, playerSpeed: 0, speedLimit: 5 });
    expect(braking).toMatchObject({ desiredSpeed: 5, throttle: 0 });
    expect(braking.brake).toBeGreaterThan(0);
  });

  it('really stays at its speed cap while chasing flat out', () => {
    // Same top speed and pick-up as the patrol cruiser
    const spec = { ...getVehicleSpecById('tcp-classic'), maxSpeed: 10.4, acceleration: 0.34 };
    for (let stars = 1; stars <= 5; stars++) {
      const profile = patrolProfile(stars);
      let speed = 0;
      let top = 0;
      for (let step = 0; step < 400; step++) {
        const { throttle, brake } = chaseControls({
          distance: 2000,
          profile,
          forwardSpeed: speed,
          playerSpeed: 8,
        });
        const input = { throttle, brake, steer: 0, handbrake: false };
        speed = computeDrivingStep({ vx: speed, vy: 0, angle: 0, spec, input, airborne: false }).vx;
        top = Math.max(top, speed);
      }
      expect(top).toBeGreaterThan(profile.speedCap - 0.2);
      expect(top).toBeLessThan(profile.speedCap + 0.35);
    }
  });

  it('only brings in reinforcements from off screen, preferably not ahead of you', () => {
    const view = { left: 0, top: 0, right: 1000, bottom: 600 };
    const player = { x: 500, y: 300 };
    const onScreen = { x: 900, y: 300 };
    const ahead = { x: 1300, y: 300 };
    const behind = { x: -350, y: 300 };
    const options = { margin: 90, idealDistance: 800, maxDistance: 1700 };

    expect(isInView(onScreen, view, 90)).toBe(true);
    expect(pickHiddenPoint([onScreen], player, { x: 5, y: 0 }, view, options)).toBeNull();
    // Driving east: the point behind wins even though the one ahead is equally far
    expect(pickHiddenPoint([onScreen, ahead, behind], player, { x: 5, y: 0 }, view, options)).toBe(behind);
    expect(pickHiddenPoint([onScreen, ahead, behind], player, { x: -5, y: 0 }, view, options)).toBe(ahead);
  });

  it('blames the player only when the player drove into the cruiser', () => {
    const still = { x: 100, y: 0, vx: 0, vy: 0 };
    expect(isPlayerAtFault({ x: 0, y: 0, vx: 5, vy: 0 }, still)).toBe(true);
    expect(isPlayerAtFault({ x: 0, y: 0, vx: 0, vy: 0 }, { x: 100, y: 0, vx: -5, vy: 0 })).toBe(false);
    // Fleeing while the cruiser catches up from behind is not the player's fault
    expect(isPlayerAtFault({ x: 100, y: 0, vx: 3, vy: 0 }, { x: 0, y: 0, vx: 7, vy: 0 })).toBe(false);
  });
});

describe('beach sand slows cars down', () => {
  const spec = getVehicleSpecById('tcp-classic');
  const drive = (vx: number, surfaceSpeedFactor: number, steps: number): number => {
    let speed = vx;
    for (let i = 0; i < steps; i++) {
      speed = computeDrivingStep({
        vx: speed,
        vy: 0,
        angle: 0,
        spec,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
        airborne: false,
        surfaceSpeedFactor,
      }).vx;
    }
    return speed;
  };

  it('has a slightly lower top speed', () => {
    expect(drive(0, 1, 200)).toBeCloseTo(spec.maxSpeed, 2);
    expect(drive(0, SAND_SPEED_FACTOR, 200)).toBeCloseTo(spec.maxSpeed * SAND_SPEED_FACTOR, 2);
  });

  it('bleeds speed gradually when rolling onto it fast, without snapping', () => {
    const first = drive(spec.maxSpeed, SAND_SPEED_FACTOR, 1);
    expect(first).toBeLessThan(spec.maxSpeed);
    expect(first).toBeGreaterThan(spec.maxSpeed - 0.2);
    expect(drive(spec.maxSpeed, SAND_SPEED_FACTOR, 60)).toBeCloseTo(spec.maxSpeed * SAND_SPEED_FACTOR, 2);
  });
});

describe('the sea has foam only where it meets land', () => {
  const world = { width: GAME_CONFIG.WORLD_WIDTH, height: GAME_CONFIG.WORLD_HEIGHT };
  const shore = computeShorelineSegments(RFC_CITY_LAYOUT.waterAreas, world);
  const wet = (x: number, y: number): boolean =>
    RFC_CITY_LAYOUT.waterAreas.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);

  it('never draws a line with water on both sides', () => {
    expect(shore.length).toBeGreaterThan(0);
    for (const s of shore) {
      const horizontal = s.y1 === s.y2;
      const length = horizontal ? s.x2 - s.x1 : s.y2 - s.y1;
      expect(length).toBeGreaterThan(0);
      for (let along = 1; along < length; along += 5) {
        const x = horizontal ? s.x1 + along : s.x1;
        const y = horizontal ? s.y1 : s.y1 + along;
        const before = horizontal ? wet(x, y - 1) : wet(x - 1, y);
        const after = horizontal ? wet(x, y + 1) : wet(x + 1, y);
        expect(before && after).toBe(false);
      }
    }
  });

  it('keeps the coast where the bay steps out from the cove, but not the seam below it', () => {
    // SYN-ACK bay (x 2600) starts higher than the Loopback cove next to it
    expect(shore).toContainEqual({ x1: 2600, y1: 3240, x2: 2600, y2: 3480 });
    expect(isPointInWater(2601, 3400)).toBe(true);
    expect(shore.some((s) => s.x1 === 2600 && s.x2 === 2600 && s.y2 > 3480)).toBe(false);
    // East ocean meets that bay at x 4390
    expect(shore).toContainEqual({ x1: 4390, y1: 0, x2: 4390, y2: 3240 });
  });
});

describe('a horn clears the way', () => {
  const car = { x: 0, y: 0 };

  it('pushes someone beside or behind the car straight away from it', () => {
    expect(hornFleeDirection({ x: -100, y: 0 }, car, 0)).toEqual({ x: -1, y: 0 });
  });

  it('makes someone ahead step aside, toward the side they are already on', () => {
    const right = hornFleeDirection({ x: 100, y: 10 }, car, 0);
    const left = hornFleeDirection({ x: 100, y: -10 }, car, 0);
    expect(right.y).toBeGreaterThan(0.8);
    expect(left.y).toBeLessThan(-0.8);
    expect(Math.hypot(right.x, right.y)).toBeCloseTo(1, 6);
  });
});

describe('staying in the water wears the swimmer out', () => {
  const dt = GAME_CONFIG.FIXED_DT_MS;

  /** Runs the same two updates PlayerEntity does each step, returning HP lost and final stamina. */
  const soak = (ms: number, inWater = true) => {
    let swimMs = 0;
    let stamina = createInitialStaminaState();
    let hpLost = 0;
    for (let t = 0; t < ms; t += dt) {
      stamina = stepStamina(stamina, false, true, inWater, dt).next;
      const res = stepSwimFatigue(swimMs, stamina, inWater, dt);
      swimMs = res.swimMs;
      stamina = res.stamina;
      hpLost += res.hpLoss;
    }
    return { stamina, hpLost, swimMs };
  };

  it('costs nothing during the first few seconds', () => {
    const early = soak(SWIM_GRACE_MS - 100);
    expect(early.stamina.value).toBe(100);
    expect(early.hpLost).toBe(0);
  });

  it('drains stamina first, then health, and stamina does not creep back', () => {
    const tired = soak(SWIM_GRACE_MS + 4000);
    expect(tired.stamina.value).toBeCloseTo(60, 0);
    expect(tired.hpLost).toBe(0);

    const drowning = soak(SWIM_GRACE_MS + 10_000 + 4000);
    expect(drowning.stamina.value).toBe(0);
    expect(drowning.stamina.exhausted).toBe(true);
    expect(drowning.hpLost).toBeGreaterThan(18);
    expect(drowning.hpLost).toBeLessThan(22);
  });

  it('resets on dry land', () => {
    expect(stepSwimFatigue(60_000, createInitialStaminaState(), false, dt)).toMatchObject({
      swimMs: 0,
      hpLoss: 0,
    });
  });
});
