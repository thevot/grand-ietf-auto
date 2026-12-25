import { expect, test } from '@playwright/test';
import { enterCity, openGame, saveWith, seedStorage } from './helpers';

test('Reset Progress does not immediately unlock the home trophy again', async ({ page }) => {
  await seedStorage(page, JSON.stringify(saveWith((s) => void (s.money = 5000))));
  await openGame(page);
  await enterCity(page);

  await page.locator('.hud-controls-panel .hud-btn', { hasText: /^MENU/ }).click();
  await page.getByRole('button', { name: 'SETTINGS', exact: true }).click();
  await page.getByRole('button', { name: 'RESET PROGRESS' }).click();
  await page.getByRole('button', { name: 'CONFIRM RESET?' }).click();

  const save = await page.evaluate(() => window.__rfcDev!.services.save.getData());
  expect(save.money).toBe(150);
  expect(save.achievements).not.toContain('home-127');
});

test('going home still unlocks the home trophy', async ({ page }) => {
  await openGame(page);
  await enterCity(page);
  await page.locator('.hud-controls-panel .hud-btn', { hasText: '🏠' }).click();
  const save = await page.evaluate(() => window.__rfcDev!.services.save.getData());
  expect(save.achievements).toContain('home-127');
});
