import { expect, test } from './fixtures';
import { collectErrors, distance, enterCity, openGame, playerPosition } from './helpers';

test('boots into the city, walks, opens the map and stays free of errors', async ({ page }) => {
  const errors = collectErrors(page);
  // This one keeps the real renderer, so that an error while drawing still fails the run.
  await openGame(page, { draw: true });
  await enterCity(page);

  const start = await playerPosition(page);
  // Held until it has an effect: while drawing, a slow machine needs longer to move.
  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => distance(start, await playerPosition(page))).toBeGreaterThan(20);
  await page.keyboard.up('ArrowUp');

  const map = page.locator('.hud-modal--open');
  await page.keyboard.press('m');
  await expect(map).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(map).toHaveCount(0);

  expect(errors).toEqual([]);
});
