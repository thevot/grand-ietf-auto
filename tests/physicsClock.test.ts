import { describe, expect, it } from 'vitest';
import { repairPhysicsClock, type PhysicsClock } from '../src/world/physicsClock';

const STEP = 1000 / 60;
const clock = (frameDelta?: number): PhysicsClock => ({ frameDelta, frameDeltaHistory: [-22, -22] });

describe('physics clock on slow machines', () => {
  it('starts over from a negative or empty duration', () => {
    for (const stuck of [-22, 0, Number.NaN]) {
      const broken = clock(stuck);
      repairPhysicsClock(broken, 110);
      expect(broken).toEqual({ frameDelta: STEP, frameDeltaHistory: [] });
    }
  });

  it('does not keep the short step of a fast screen once frames are too long to measure', () => {
    const fast = clock(4);
    repairPhysicsClock(fast, 4);
    expect(fast.frameDelta).toBe(4);
    repairPhysicsClock(fast, 110);
    expect(fast.frameDelta).toBe(STEP);
  });

  it('leaves a healthy clock alone', () => {
    for (const healthy of [STEP, 50, undefined]) {
      const running = clock(healthy);
      repairPhysicsClock(running, 110);
      expect(running).toEqual(clock(healthy));
    }
  });
});
