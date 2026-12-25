/** What Matter's runner remembers about how long frames last. */
export interface PhysicsClock {
  frameDelta?: number;
  frameDeltaHistory: number[];
}

/** The runner does not measure longer frames (see Matter's Runner.js): it reuses `frameDelta`. */
const LONGEST_MEASURED_FRAME_MS = 1000 / 15;
const STEP_MS = 1000 / 60;

/**
 * Keeps the world moving on slow machines.
 *
 * Browsers can time a frame earlier than the one before it, which happens while the game loads on a
 * machine without a graphics card. Matter's runner remembers that negative duration and, as long as
 * frames are too long for it to measure, reuses it: nothing that moves would ever move again.
 */
export function repairPhysicsClock(clock: PhysicsClock, frameMs: number): void {
  const remembered = clock.frameDelta ?? STEP_MS;
  // A short step is right while the runner can still measure the frames (fast screens).
  if (remembered >= STEP_MS || (remembered > 0 && frameMs <= LONGEST_MEASURED_FRAME_MS)) return;
  clock.frameDelta = STEP_MS;
  clock.frameDeltaHistory.length = 0;
}
