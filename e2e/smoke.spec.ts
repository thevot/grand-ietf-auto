import { expect, test } from '@playwright/test';
import { collectErrors, distance, enterCity, holdKey, openGame, playerPosition } from './helpers';

test('boots into the city, walks, opens the map and stays free of errors', async ({ page }) => {
  const errors = collectErrors(page);
  await openGame(page);
  await enterCity(page);

  const start = await playerPosition(page);
  await holdKey(page, 'ArrowUp', 600);
  expect(distance(start, await playerPosition(page))).toBeGreaterThan(20);

  const map = page.locator('.hud-modal--open');
  await page.keyboard.press('m');
  await expect(map).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(map).toHaveCount(0);

  expect(errors).toEqual([]);
});
