import { GAME_CONFIG } from '../core/Config';

/**
 * Screens whose frames fit a whole number of times in a step, or hold a whole number of steps. On
 * these a step can fall right on a frame, so the browser's small timing errors would decide which
 * frame gets it, and the city would stutter: the screen's own interval is counted instead.
 */
const SCREEN_FRAMES_MS = [30, 60, 120, 240].map((hz) => 1000 / hz);
/** How early or late a browser may time a frame. */
const TIMING_ERROR_MS = 0.75;

/**
 * How many steps of the game a frame is worth, and what carries over to the next one. Logic and
 * physics take these same steps.
 */
export function stepsForFrame(carryMs: number, frameMs: number): { steps: number; carryMs: number } {
  const screenMs = SCREEN_FRAMES_MS.find((ms) => Math.abs(frameMs - ms) < TIMING_ERROR_MS);
  // A longer frame is cut short: below 20 fps the city slows down instead of jumping ahead.
  let carry = carryMs + Math.min(screenMs ?? frameMs, GAME_CONFIG.MAX_FRAME_DELTA_MS);
  let steps = 0;
  // To the nearest step, so that the rounding errors of many frames never hold one back.
  while (carry >= GAME_CONFIG.FIXED_DT_MS / 2) {
    carry -= GAME_CONFIG.FIXED_DT_MS;
    steps += 1;
  }
  return { steps, carryMs: carry };
}
