import { describe, expect, it } from 'vitest';
import {
  calculatePlayerVehicleHitDamage,
  CAR_ROOF_HEIGHT,
  computeOnFootStep,
  createInitialFootJumpState,
  createInitialStaminaState,
  FOOT_TURN_RATE_RAD,
  stepFootJump,
  stepStamina,
  triggerFootJump,
} from '../src/world/FootPhysics';

describe('FootPhysics (GTA 1 character-relative controls & jumping)', () => {
  it('rotates counter-clockwise on left input and clockwise on right input without translating', () => {
    const left = computeOnFootStep({ angle: 0, turnInput: -1, moveInput: 0 });
    expect(left.angle).toBeCloseTo(-FOOT_TURN_RATE_RAD, 5);
    expect(left.vx).toBeCloseTo(0, 5);
    expect(left.vy).toBeCloseTo(0, 5);
    expect(left.isMoving).toBe(false);

    const right = computeOnFootStep({ angle: 0, turnInput: 1, moveInput: 0 });
    expect(right.angle).toBeCloseTo(FOOT_TURN_RATE_RAD, 5);
    expect(right.isMoving).toBe(false);
  });

  it('moves forward along current facing angle and backward opposite to it at reduced speed', () => {
    const fwd = computeOnFootStep({ angle: Math.PI / 2, turnInput: 0, moveInput: 1 });
    expect(fwd.vx).toBeCloseTo(0, 4);
    expect(fwd.vy).toBeGreaterThan(2.5);
    expect(fwd.isMoving).toBe(true);

    const back = computeOnFootStep({ angle: Math.PI / 2, turnInput: 0, moveInput: -1 });
    expect(back.vx).toBeCloseTo(0, 4);
    expect(back.vy).toBeLessThan(0);
    expect(Math.abs(back.vy)).toBeLessThan(Math.abs(fwd.vy));
  });

  it('supports simultaneous turning and walking along the updated heading', () => {
    const res = computeOnFootStep({ angle: 0, turnInput: 1, moveInput: 1 });
    expect(res.angle).toBeGreaterThan(0);
    expect(res.vx).toBeGreaterThan(0);
    expect(res.vy).toBeGreaterThan(0);
  });

  it('jumps cleanly onto a car roof, stays elevated while on it, and drops down when stepping off', () => {
    let jump = triggerFootJump(createInitialFootJumpState());
    expect(jump.airborne).toBe(true);

    // Descend onto a car roof
    let landedOnCar = false;
    for (let i = 0; i < 40; i++) {
      const step = stepFootJump(jump, true);
      jump = step.next;
      if (step.justLanded && step.landedOnCar) {
        landedOnCar = true;
        break;
      }
    }

    expect(landedOnCar).toBe(true);
    expect(jump.onCarRoof).toBe(true);
    expect(jump.zHeight).toBe(CAR_ROOF_HEIGHT);

    // Stepping off the car roof edge drops cleanly back to ground z = 0
    let landedOnGround = false;
    for (let i = 0; i < 30; i++) {
      const step = stepFootJump(jump, false);
      jump = step.next;
      if (step.justLanded && !step.landedOnCar) {
        landedOnGround = true;
        break;
      }
    }

    expect(landedOnGround).toBe(true);
    expect(jump.onCarRoof).toBe(false);
    expect(jump.zHeight).toBe(0);
  });

  it('swims noticeably slower in water than walking on dry land', () => {
    const land = computeOnFootStep({ angle: 0, turnInput: 0, moveInput: 1, inWater: false });
    const swim = computeOnFootStep({ angle: 0, turnInput: 0, moveInput: 1, inWater: true });
    expect(swim.speed).toBeGreaterThan(0);
    expect(swim.speed).toBeLessThan(land.speed * 0.65);
  });

  it('supports optional screen-relative movement mode for accessibility', () => {
    const north = computeOnFootStep({
      angle: 0,
      turnInput: 0,
      moveInput: 1,
      controlMode: 'screen',
    });
    expect(north.vx).toBeCloseTo(0, 4);
    expect(north.vy).toBeLessThan(-2.5);
    expect(north.angle).toBeCloseTo(-Math.PI / 2, 4);
  });

  it('sprints faster when holding SHIFT, drains stamina to exhausted, and requires 30% recovery before sprinting again', () => {
    const walk = computeOnFootStep({ angle: 0, turnInput: 0, moveInput: 1, sprinting: false });
    const sprint = computeOnFootStep({ angle: 0, turnInput: 0, moveInput: 1, sprinting: true });
    expect(sprint.speed).toBeGreaterThan(walk.speed * 1.5);

    let stam = createInitialStaminaState();
    let sprintedTicks = 0;
    for (let i = 0; i < 300; i++) {
      const res = stepStamina(stam, true, true, false, 16.67);
      stam = res.next;
      if (res.sprinting) sprintedTicks += 1;
      if (stam.exhausted) break;
    }
    expect(sprintedTicks).toBeGreaterThan(180);
    expect(stam.exhausted).toBe(true);
    expect(stam.value).toBe(0);

    // Trying to sprint immediately while exhausted fails until stamina >= 30%
    const blocked = stepStamina(stam, true, true, false, 100);
    expect(blocked.sprinting).toBe(false);
    expect(blocked.next.exhausted).toBe(true);

    // Rest for 2.2s -> recovers past 30% and clears exhausted
    for (let i = 0; i < 140; i++) {
      stam = stepStamina(stam, false, false, false, 16.67).next;
    }
    expect(stam.exhausted).toBe(false);
    expect(stam.value).toBeGreaterThanOrEqual(30);
    expect(stepStamina(stam, true, true, false, 16.67).sprinting).toBe(true);
  });

  it('scales on-foot vehicle impact damage cleanly and ignores slow nudges', () => {
    expect(calculatePlayerVehicleHitDamage(1.0)).toBe(0);
    const slowHit = calculatePlayerVehicleHitDamage(2.4);
    const fastHit = calculatePlayerVehicleHitDamage(8.5);
    expect(slowHit).toBeGreaterThanOrEqual(8);
    expect(fastHit).toBeGreaterThan(slowHit);
    expect(fastHit).toBeLessThanOrEqual(38);
  });
});
