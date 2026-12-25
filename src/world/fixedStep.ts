import { GAME_CONFIG } from '../core/Config';

/**
 * How many steps of the game a frame is worth, and what carries over to the next one. Logic and
 * physics take these same steps.
 */
export function stepsForFrame(carryMs: number, frameMs: number): { steps: number; carryMs: number } {
  // A longer frame is cut short: below 20 fps the city slows down instead of jumping ahead.
  let carry = carryMs + Math.min(frameMs, GAME_CONFIG.MAX_FRAME_DELTA_MS);
  let steps = 0;
  // To the nearest step, so that frame times wavering around one step (a 60 Hz screen) give one step
  // each, not none and then two, which would show as stutter.
  while (carry >= GAME_CONFIG.FIXED_DT_MS / 2) {
    carry -= GAME_CONFIG.FIXED_DT_MS;
    steps += 1;
  }
  return { steps, carryMs: carry };
}
