import { describe, expect, it } from 'vitest';
import { stepsForFrame } from '../src/world/fixedStep';

const STEP = 1000 / 60;

/** The steps taken by each of a run of frames. */
function stepsOf(frames: number[]): number[] {
  let carryMs = 0;
  return frames.map((frameMs) => {
    const clock = stepsForFrame(carryMs, frameMs);
    carryMs = clock.carryMs;
    return clock.steps;
  });
}

describe('game steps per frame', () => {
  it('gives one step per frame on a 60 Hz screen, however the frame times waver', () => {
    const wavering = Array.from({ length: 600 }, (_, i) => STEP + ((i % 3) - 1) * 0.5);
    expect(new Set(stepsOf(wavering))).toEqual(new Set([1]));
  });

  it('keeps real time down to 20 fps and slows down below it', () => {
    expect(stepsOf([50, 50, 50])).toEqual([3, 3, 3]);
    expect(stepsOf([200, 1000])).toEqual([3, 3]);
  });

  it('keeps 60 steps a second on a fast screen', () => {
    const second = stepsOf(Array.from({ length: 144 }, () => 1000 / 144));
    expect(second.reduce((total, steps) => total + steps)).toBe(60);
  });
});
