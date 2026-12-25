import { expect, test } from './fixtures';
import { distance, enterCity, openGame, playerPosition } from './helpers';

test('keeps physics in step with the game on a slow machine', async ({ page }) => {
  // Every frame at least 100 ms after the last, twice as long as the game simulates in one.
  await page.addInitScript(() => {
    window.requestAnimationFrame = (callback) =>
      window.setTimeout(() => callback(performance.now()), 100);
  });
  await openGame(page);
  await enterCity(page);
  await page.evaluate(() => {
    const { game, scene } = window.__rfcDev!;
    const count = { from: game.loop.frame, logic: 0, physics: 0 };
    (window as unknown as { count: typeof count }).count = count;
    const logic = scene['fixedUpdate'].bind(scene);
    scene['fixedUpdate'] = (dtMs: number) => {
      count.logic += 1;
      logic(dtMs);
    };
    scene.matter.world.on('beforeupdate', () => (count.physics += 1));
  });

  const start = await playerPosition(page);
  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => distance(start, await playerPosition(page))).toBeGreaterThan(100);
  await page.keyboard.up('ArrowUp');

  const { frames, logic, physics } = await page.evaluate(() => {
    const { count } = window as unknown as {
      count: { from: number; logic: number; physics: number };
    };
    return { ...count, frames: window.__rfcDev!.game.loop.frame - count.from };
  });
  // Three 60 Hz steps make up the 50 ms a frame may stand for, and physics takes each one.
  expect(logic).toBe(3 * frames);
  expect(physics).toBe(logic);
});
