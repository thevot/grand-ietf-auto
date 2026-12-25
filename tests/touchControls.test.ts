import { describe, expect, it } from 'vitest';
import { resolveJoystickDirections, resolveStickVector } from '../src/ui/TouchControlsOverlay';

describe('resolveStickVector', () => {
  it('asks for nothing inside the deadzone', () => {
    expect(resolveStickVector(0, 0)).toBeNull();
    expect(resolveStickVector(7, -9)).toBeNull();
  });

  it('keeps the exact direction and grows with the pull', () => {
    const half = resolveStickVector(19, 0)!;
    expect(half.x).toBeCloseTo(0.5, 10);
    expect(half.y).toBe(0);
    const slanted = resolveStickVector(-10, 20)!;
    expect(Math.atan2(slanted.y, slanted.x)).toBeCloseTo(Math.atan2(20, -10), 10);
  });

  it('stops growing at the end of the knob travel', () => {
    const far = resolveStickVector(0, -200)!;
    expect(far.x).toBeCloseTo(0, 10);
    expect(far.y).toBeCloseTo(-1, 10);
  });
});

describe('resolveJoystickDirections', () => {
  it('returns all false inside the deadzone', () => {
    expect(resolveJoystickDirections(0, 0)).toEqual({
      up: false,
      down: false,
      left: false,
      right: false,
    });
    expect(resolveJoystickDirections(5, -6, 14)).toEqual({
      up: false,
      down: false,
      left: false,
      right: false,
    });
  });

  it('detects cardinal directions cleanly', () => {
    expect(resolveJoystickDirections(0, -30)).toEqual({
      up: true,
      down: false,
      left: false,
      right: false,
    });
    expect(resolveJoystickDirections(30, 0)).toEqual({
      up: false,
      down: false,
      left: false,
      right: true,
    });
  });

  it('detects diagonal directions cleanly', () => {
    expect(resolveJoystickDirections(-25, 25)).toEqual({
      up: false,
      down: true,
      left: true,
      right: false,
    });
  });
});
