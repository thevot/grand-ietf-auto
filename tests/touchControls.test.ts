import { describe, expect, it } from 'vitest';
import { resolveJoystickDirections } from '../src/ui/TouchControlsOverlay';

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
