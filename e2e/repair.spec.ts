import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { enterCity, enterNearestCar, hudState, openGame, saveWith, seedStorage } from './helpers';

/** Wears the driven car down to the given share of its chassis. */
const wearDown = (share: number) => {
  const car = window.__rfcDev!.scene['activeVehicle']!;
  car.integrity = Math.round(car.spec.maxIntegrity * share);
};
const chassis = () => {
  const car = window.__rfcDev!.scene['activeVehicle']!;
  return car.integrity / car.spec.maxIntegrity;
};
/** Sets the driven car rolling. Returns nothing: the car itself cannot cross into the test. */
const push = () => {
  window.__rfcDev!.scene['activeVehicle']!.sprite.setVelocity(0, 4);
};
const badge = (page: Page) => page.locator('.hud-badge--drift');

async function driveACar(page: Page): Promise<void> {
  await openGame(page);
  await enterCity(page);
  await enterNearestCar(page);
}

test('repairs a stopped car after a moment and charges by the damage', async ({ page }) => {
  await driveACar(page);
  await page.evaluate(wearDown, 0.5);
  await expect(badge(page)).toHaveText('[Y] REPAIR $35');

  await page.keyboard.press('y');
  await expect(badge(page)).toHaveText('REPAIRING · $35');
  expect(await page.evaluate(chassis)).toBeCloseTo(0.5, 2);

  await expect.poll(() => page.evaluate(chassis)).toBe(1);
  await expect.poll(async () => (await hudState(page)).money).toBe(150 - 35);
  await expect(badge(page)).toBeHidden();
});

test('gives up the repair when the car moves, and does not start one on the move', async ({ page }) => {
  await driveACar(page);
  await page.evaluate(wearDown, 0.5);
  await page.keyboard.press('y');
  await expect(badge(page)).toHaveText('REPAIRING · $35');

  await page.keyboard.down('ArrowUp');
  // A hidden badge keeps its last text, so look only at a visible one.
  await expect(page.locator('.hud-badge--drift:visible', { hasText: 'REPAIRING' })).toHaveCount(0);
  await page.keyboard.up('ArrowUp');

  await page.evaluate(push);
  await page.keyboard.press('y');
  await page.waitForTimeout(2500);
  expect(await page.evaluate(chassis)).toBeLessThanOrEqual(0.5);
  expect((await hudState(page)).money).toBe(150);
});

test('patches a wreck for free when the money is gone', async ({ page }) => {
  await seedStorage(page, JSON.stringify(saveWith((save) => (save.money = 0))));
  await driveACar(page);
  await page.evaluate(wearDown, 0);
  await expect(badge(page)).toHaveText('500 WRECKED · [Y] FREE PATCH');

  await page.keyboard.press('y');
  await expect.poll(() => page.evaluate(chassis)).toBeCloseTo(0.3, 2);
  expect((await hudState(page)).money).toBe(0);
});
