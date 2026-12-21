import { describe, expect, it } from 'vitest';
import { getVehicleSpecById } from '../src/core/ContentLoader';
import {
  applyChassisDamage,
  calculateImpactDamage,
  computeDrivingStep,
  createInitialJumpState,
  isPointInOrientedBox,
  launchJump,
  stepJumpState,
} from '../src/world/DrivingPhysics';

describe('DrivingPhysics', () => {
  const tcp = getVehicleSpecById('tcp-classic');
  const udp = getVehicleSpecById('udp-buggy');

  it('accelerates smoothly up to maxSpeed and clamps safely', () => {
    let vx = 0;
    let vy = 0;
    let angle = 0;

    for (let i = 0; i < 120; i++) {
      const res = computeDrivingStep({
        vx,
        vy,
        angle,
        spec: tcp,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
        airborne: false,
      });
      vx = res.vx;
      vy = res.vy;
      angle = res.angle;
    }

    expect(vx).toBeCloseTo(tcp.maxSpeed, 2);
    expect(vy).toBeCloseTo(0, 4);
  });

  it('produces wider lateral slip and triggers drift state when holding handbrake in a turn', () => {
    const normalTurn = computeDrivingStep({
      vx: 7.5,
      vy: 0,
      angle: 0,
      spec: udp,
      input: { throttle: 1, brake: 0, steer: 1, handbrake: false },
      airborne: false,
    });

    // Simulate 12 ticks of hard handbrake drift
    let vx = 7.5;
    let vy = 0;
    let angle = 0;
    let maxLat = 0;
    let drifted = false;

    for (let i = 0; i < 12; i++) {
      const res = computeDrivingStep({
        vx,
        vy,
        angle,
        spec: udp,
        input: { throttle: 1, brake: 0, steer: 1, handbrake: true },
        airborne: false,
      });
      vx = res.vx;
      vy = res.vy;
      angle = res.angle;
      maxLat = Math.max(maxLat, Math.abs(res.lateralSpeed));
      if (res.isDrifting) drifted = true;
    }

    expect(maxLat).toBeGreaterThan(Math.abs(normalTurn.lateralSpeed));
    expect(drifted).toBe(true);
  });

  it('inverts steering angle when moving in reverse', () => {
    const forwardRight = computeDrivingStep({
      vx: 3,
      vy: 0,
      angle: 0,
      spec: tcp,
      input: { throttle: 1, brake: 0, steer: 1, handbrake: false },
      airborne: false,
    });

    const reverseRight = computeDrivingStep({
      vx: -2.5,
      vy: 0,
      angle: 0,
      spec: tcp,
      input: { throttle: 0, brake: 1, steer: 1, handbrake: false },
      airborne: false,
    });

    expect(forwardRight.angle).toBeGreaterThan(0);
    expect(reverseRight.angle).toBeLessThan(0);
  });

  it('launches and lands a parabolic stunt jump with accurate distance readout', () => {
    let jump = createInitialJumpState();
    jump = launchJump(jump, 100, 100, 8.0);
    expect(jump.airborne).toBe(true);

    let x = 100;
    let landedMeters: number | null = null;
    for (let tick = 0; tick < 120; tick++) {
      x += 8;
      const step = stepJumpState(jump, x, 100);
      jump = step.next;
      if (step.landedDistanceMeters !== null) {
        landedMeters = step.landedDistanceMeters;
        break;
      }
    }

    expect(jump.airborne).toBe(false);
    expect(landedMeters).not.toBeNull();
    expect(landedMeters!).toBeGreaterThan(10);
  });

  it('brakes sharply to a stop with skid intensity when pulling handbrake in a straight line', () => {
    let vx = 8.0;
    let vy = 0;
    let angle = 0;
    let sawHandbrakeSkid = false;

    for (let i = 0; i < 20; i++) {
      const res = computeDrivingStep({
        vx,
        vy,
        angle,
        spec: tcp,
        input: { throttle: 0, brake: 0, steer: 0, handbrake: true },
        airborne: false,
      });
      vx = res.vx;
      vy = res.vy;
      angle = res.angle;
      if (res.isHandbraking && res.skidIntensity > 0) {
        sawHandbrakeSkid = true;
      }
    }

    expect(sawHandbrakeSkid).toBe(true);
    expect(vx).toBeLessThan(0.5);
  });

  it('scales collision damage down for heavier vehicles and ignores gentle bumps', () => {
    const van = getVehicleSpecById('packet-van');
    expect(calculateImpactDamage(1.5, udp.mass)).toBe(0);
    expect(calculateImpactDamage(7.0, udp.mass)).toBeGreaterThan(
      calculateImpactDamage(7.0, van.mass),
    );
  });

  it('allows chassis integrity to drop all the way to 0% and flags wrecked once', () => {
    const first = applyChassisDamage(15, 10);
    expect(first).toEqual({ nextIntegrity: 5, justWrecked: false });

    const wreck = applyChassisDamage(first.nextIntegrity, 12);
    expect(wreck).toEqual({ nextIntegrity: 0, justWrecked: true });

    const alreadyWrecked = applyChassisDamage(wreck.nextIntegrity, 20);
    expect(alreadyWrecked).toEqual({ nextIntegrity: 0, justWrecked: false });
  });

  it('detects pedestrian hits accurately against a rotated vehicle OBB', () => {
    // Vehicle at (100, 100), length 46, width 26, rotated 90 deg (facing South)
    expect(isPointInOrientedBox(100, 120, 100, 100, 46, 26, Math.PI / 2, 4)).toBe(true);
    expect(isPointInOrientedBox(122, 100, 100, 100, 46, 26, Math.PI / 2, 4)).toBe(false);
    // Point at 45-degree corner along rotated hull
    expect(isPointInOrientedBox(115, 115, 100, 100, 46, 26, Math.PI / 4, 4)).toBe(true);
    expect(isPointInOrientedBox(135, 100, 100, 100, 46, 26, Math.PI / 4, 4)).toBe(false);
  });
});
