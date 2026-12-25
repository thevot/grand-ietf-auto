import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../src/core/Config';
import { loadVehicleSpecs } from '../src/core/ContentLoader';
import type { VehicleSpec } from '../src/schemas/vehicle';
import { calculateImpactDamage, computeDrivingStep, type DriveInput } from '../src/world/DrivingPhysics';
import { computeHeadingDrive, createHeadingDriveState, HEADING_DRIVE } from '../src/world/headingDrive';

const DEG = Math.PI / 180;
/** The share of its speed the physics engine takes from a car every step. */
const AIR_DRAG = 0.014;

interface Wall {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Drive {
  /** Stick direction in degrees, 0 being east and 90 south, or one per step. */
  stick: number | ((step: number) => number);
  push?: number;
  handbrake?: boolean;
  speed?: number;
  x?: number;
  y?: number;
  walls?: Wall[];
  seconds?: number;
  /** Below 1 for soft ground. */
  speedFactor?: number;
}

/** Drives a car facing east with the stick held, against the real driving physics. */
function drive(spec: VehicleSpec, options: Drive) {
  const { push = 1, handbrake = false, walls = [], seconds = 6, speedFactor = 1 } = options;
  const at = typeof options.stick === 'number' ? () => options.stick as number : options.stick;
  let car = { x: options.x ?? 0, y: options.y ?? 0, vx: options.speed ?? 0, vy: 0, angle: 0 };
  let state = createHeadingDriveState();
  let arrived: number | null = null;
  let hardestHit = 0;
  let driftPoints = 0;
  /** After each step: the angle still to turn, and the speed along the nose. */
  const offs: number[] = [];
  const forwards: number[] = [];
  const inputs: DriveInput[] = [];

  for (let step = 0; step < seconds * 60; step++) {
    const target = at(step) * DEG;
    const stick = { x: Math.cos(target) * push, y: Math.sin(target) * push };
    const out = computeHeadingDrive(state, {
      ...car,
      stick,
      spec,
      handbrake,
      airborne: false,
      speedFactor,
      dtMs: GAME_CONFIG.FIXED_DT_MS,
    });
    state = out.state;
    inputs.push(out.input);
    const next = computeDrivingStep({
      ...car,
      spec,
      input: out.input,
      airborne: false,
      surfaceSpeedFactor: speedFactor,
    });
    driftPoints += pointsOfStep(next);
    car = {
      angle: next.angle,
      vx: next.vx * (1 - AIR_DRAG),
      vy: next.vy * (1 - AIR_DRAG),
      x: car.x + next.vx * (1 - AIR_DRAG),
      y: car.y + next.vy * (1 - AIR_DRAG),
    };
    hardestHit = Math.max(hardestHit, keepOut(car, spec, walls));

    const off = Math.abs(Math.atan2(Math.sin(target - car.angle), Math.cos(target - car.angle)));
    offs.push(off);
    forwards.push(car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle));
    const along = car.vx * Math.cos(target) + car.vy * Math.sin(target);
    if (arrived === null && off < 5 * DEG && along > 1) arrived = (step + 1) / 60;
  }

  const speed = Math.hypot(car.vx, car.vy);
  return { car, arrived, offs, forwards, inputs, hardestHit, driftPoints, speed };
}

function pointsOfStep(step: { isDrifting: boolean; driftIntensity: number }): number {
  if (!step.isDrifting) return 0;
  return (GAME_CONFIG.DRIFT_POINTS_PER_SECOND / 60) * (0.6 + step.driftIntensity * 0.9);
}

/** Drift points from holding DRIFT, throttle and full steering on the keys, from top speed. */
function driftPointsWithKeys(spec: VehicleSpec): number {
  let car = { vx: spec.maxSpeed, vy: 0, angle: 0 };
  let points = 0;
  for (let step = 0; step < 120; step++) {
    const input = { throttle: 1, brake: 0, steer: 1, handbrake: true };
    const next = computeDrivingStep({ ...car, spec, input, airborne: false });
    points += pointsOfStep(next);
    car = { angle: next.angle, vx: next.vx * (1 - AIR_DRAG), vy: next.vy * (1 - AIR_DRAG) };
  }
  return points;
}

/** Pushes the car out of the walls and returns the speed it hit them with. */
function keepOut(
  car: { x: number; y: number; vx: number; vy: number; angle: number },
  spec: VehicleSpec,
  walls: Wall[],
): number {
  let hit = 0;
  const cos = Math.cos(car.angle);
  const sin = Math.sin(car.angle);
  for (const [along, across] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const px = car.x + (along * spec.height * cos) / 2 - (across * spec.width * sin) / 2;
    const py = car.y + (along * spec.height * sin) / 2 + (across * spec.width * cos) / 2;
    for (const wall of walls) {
      if (px <= wall.left || px >= wall.right || py <= wall.top || py >= wall.bottom) continue;
      const out = [px - wall.left, wall.right - px, py - wall.top, wall.bottom - py];
      const face = out.indexOf(Math.min(...out));
      const depth = out[face]!;
      if (face === 0) {
        hit = Math.max(hit, car.vx);
        car.vx = Math.min(0, car.vx);
        car.x -= depth;
      } else if (face === 1) {
        hit = Math.max(hit, -car.vx);
        car.vx = Math.max(0, car.vx);
        car.x += depth;
      } else if (face === 2) {
        hit = Math.max(hit, car.vy);
        car.vy = Math.min(0, car.vy);
        car.y -= depth;
      } else {
        hit = Math.max(hit, -car.vy);
        car.vy = Math.max(0, car.vy);
        car.y += depth;
      }
    }
  }
  return hit;
}

/** A street as wide as the city's, running east-west. */
const STREET: Wall[] = [
  { left: -1e6, top: -900, right: 1e6, bottom: -GAME_CONFIG.ROAD_WIDTH / 2 },
  { left: -1e6, top: GAME_CONFIG.ROAD_WIDTH / 2, right: 1e6, bottom: 900 },
];

describe.each(loadVehicleSpecs().map((spec) => [spec.name, spec] as const))('heading drive: %s', (_name, spec) => {
  it.each([0, 45, -90, 90, 119, 121, 150, 180, -150])('goes where the stick points from a standstill: %i°', (stick) => {
    expect(drive(spec, { stick }).arrived).toBeLessThan(3);
  });

  it.each([20, 90, 150, 180])('goes where the stick points from top speed: %i°', (stick) => {
    expect(drive(spec, { stick, speed: spec.maxSpeed }).arrived).toBeLessThan(3);
  });

  it.each([45, 90, 119, 150, 180, -135])('never steers away from where the stick points: %i°', (stick) => {
    const { offs } = drive(spec, { stick, seconds: 3 });
    const growth = offs.slice(1).map((off, i) => off - offs[i]!);
    expect(Math.max(...growth)).toBeLessThan(0.01);
  });

  it('turns back without a shaky thumb flipping the steering', () => {
    const { car } = drive(spec, { stick: (step) => (step % 2 ? 174 : -174), seconds: 3 });
    expect(Math.cos(car.angle)).toBeLessThan(-0.98);
    expect(car.vx).toBeLessThan(-1);
  });

  // Heading a little to one side first, then the stick goes behind, a little to the other side.
  it('turns the short way round when the stick is flicked behind', () => {
    const { offs } = drive(spec, { stick: (step) => (step < 30 ? -10 : 160), seconds: 4 });
    const growth = offs.slice(31).map((off, i) => off - offs[30 + i]!);
    expect(Math.max(...growth)).toBeLessThan(0.01);
  });

  it('drives like a held accelerator at full push, onto sand too', () => {
    const { inputs } = drive(spec, { stick: 0, speed: spec.maxSpeed, speedFactor: 0.85, seconds: 1 });
    for (const input of inputs) {
      expect(input).toEqual({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    }
  });

  // The stop lights follow the brake: on to stop and to reverse, off again to drive away.
  it('does not blink the stop lights while turning back', () => {
    for (const speed of [0, spec.maxSpeed]) {
      for (const push of [0.5, 1]) {
        const { inputs } = drive(spec, { stick: 180, speed, push });
        const switches = inputs.filter(
          (input, i) => i > 0 && input.brake > 0 !== inputs[i - 1]!.brake > 0,
        );
        expect(switches.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('stops in a straight line before turning back', () => {
    const { offs, forwards } = drive(spec, { stick: 180, speed: spec.maxSpeed, seconds: 2 });
    const firstTurn = offs.findIndex((off) => off < Math.PI - 0.01);
    expect(firstTurn).toBeGreaterThan(0);
    expect(forwards[firstTurn - 1]).toBeLessThan(HEADING_DRIVE.crawlSpeed);
  });

  it('turns back inside a street without hurting the car', () => {
    for (const lane of [-34, -17, 0, 17, 34]) {
      for (const share of [1, 0.6, 0.3, 0]) {
        const run = drive(spec, { stick: 180, y: lane, speed: spec.maxSpeed * share, walls: STREET });
        expect(run.arrived, `lane ${lane}, speed ${share}`).toBeLessThan(4);
        expect(calculateImpactDamage(run.hardestHit, spec.mass), `lane ${lane}, speed ${share}`).toBe(0);
      }
    }
  });

  it.each([90, 100, 135, 180])('gets off a wall it is nose to: %i°', (stick) => {
    const wall = { left: 40, top: -900, right: 900, bottom: 900 };
    expect(drive(spec, { stick, x: 40 - spec.height / 2, walls: [wall] }).arrived).toBeLessThan(4);
  });

  it('works its way out between a wall ahead and one behind', () => {
    const room = spec.height / 2 + 6;
    const walls = [
      { left: room, top: -900, right: 900, bottom: 900 },
      { left: -900, top: -900, right: -room, bottom: 900 },
    ];
    expect(drive(spec, { stick: 90, walls, seconds: 10 }).arrived).not.toBeNull();
  });

  // With its nose in a slot narrower than the car is long it cannot turn there: backing out frees it.
  it.each([90, 100, -100])('backs out of a dead end it cannot turn in: %i°', (stick) => {
    const nose = spec.height / 2 + 1;
    const side = spec.width / 2 + 2;
    const walls = [
      { left: nose, top: -900, right: 900, bottom: 900 },
      { left: nose - 34, top: -900, right: nose, bottom: -side },
      { left: nose - 34, top: side, right: nose, bottom: 900 },
    ];
    expect(drive(spec, { stick, walls, seconds: 8 }).arrived).toBeLessThan(2);
  });

  it('goes slower on a gentle push', () => {
    const gentle = drive(spec, { stick: 0, push: 0.45 }).speed;
    const full = drive(spec, { stick: 0, push: 0.9 }).speed;
    expect(full).toBeGreaterThan(spec.maxSpeed * 0.95);
    expect(gentle).toBeGreaterThan(1);
    expect(gentle).toBeLessThan(full * 0.5);
  });

  it('brakes with DRIFT held and the stick straight ahead', () => {
    expect(drive(spec, { stick: 0, handbrake: true, speed: spec.maxSpeed, seconds: 2 }).speed).toBe(0);
  });

  // The heavy van never slides enough to score, with the keys either.
  it('slides for points with DRIFT held wherever it does with the keys', () => {
    const run = drive(spec, { stick: 180, handbrake: true, speed: spec.maxSpeed, seconds: 2 });
    const needed = Math.min(driftPointsWithKeys(spec), GAME_CONFIG.DRIFT_MIN_COMMIT_POINTS);
    expect(run.driftPoints).toBeGreaterThanOrEqual(needed);
  });
});
