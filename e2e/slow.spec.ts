import { expect, test } from './fixtures';
import { distance, enterCity, openGame, playerPosition, waitFrames } from './helpers';

test('keeps moving on a machine too slow for the physics clock', async ({ page }) => {
  // Every frame at least 100 ms after the last: longer than the physics engine can measure.
  await page.addInitScript(() => {
    window.requestAnimationFrame = (callback) =>
      window.setTimeout(() => callback(performance.now()), 100);
  });
  await openGame(page);
  await enterCity(page);
  // Past the first frames, whose uneven timing would hide the fault.
  await waitFrames(page);
  // What the engine remembers after a browser times a frame earlier than the one before it.
  await page.evaluate(() => {
    const world = window.__rfcDev!.scene.matter.world as unknown as {
      runner: { frameDelta: number; frameDeltaHistory: number[] };
    };
    world.runner.frameDelta = -22;
    world.runner.frameDeltaHistory = [];
  });

  const start = await playerPosition(page);
  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => distance(start, await playerPosition(page))).toBeGreaterThan(20);
  await page.keyboard.up('ArrowUp');
});
