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

  it('keeps its rhythm when the browser times frames a little early or late', () => {
    // 60 Hz, right after a frame of odd length, as when the window regains focus.
    const sixty = Array.from({ length: 100 }, (_, i) => STEP + (i % 2 ? -0.2 : 0.2));
    expect(new Set(stepsOf([24.9, ...sixty]).slice(1))).toEqual(new Set([1]));

    // 120 Hz: every other frame has a step.
    const times = Array.from({ length: 101 }, (_, n) => (n * STEP) / 2 + [0, 0.1, 0, -0.1][n % 4]!);
    const halves = times.slice(1).map((time, n) => time - times[n]!);
    expect(stepsOf(halves)).toEqual(halves.map((_, n) => (n % 2 ? 0 : 1)));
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
