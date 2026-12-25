import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  enterCity,
  enterNearestCar,
  hudState,
  obstructions,
  openGame,
  saveWith,
  seedStorage,
} from './helpers';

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
const fixButton = (page: Page) => page.locator('.touch-btn--repair');

/** The other buttons, and the joystick, that share some of the button's area. */
async function sharingItsArea(button: Locator): Promise<string[]> {
  return button.evaluate((element) => {
    const own = element.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('#hud-root button, #hud-root .touch-joy-base')]
      .filter((other) => other !== element)
      .filter((other) => other.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      .filter((other) => {
        const rect = other.getBoundingClientRect();
        return (
          Math.min(own.right, rect.right) > Math.max(own.left, rect.left) &&
          Math.min(own.bottom, rect.bottom) > Math.max(own.top, rect.top)
        );
      })
      .map((other) => other.className);
  });
}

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

for (const viewport of [
  { width: 360, height: 640 },
  { width: 844, height: 390 },
]) {
  test.describe(`on a ${viewport.width}×${viewport.height} phone`, () => {
    test.use({ viewport, isMobile: true, hasTouch: true });

    test('repairs with the FIX button, which covers no other control', async ({ page }) => {
      await driveACar(page);
      await expect(fixButton(page)).toBeHidden();

      await page.evaluate(wearDown, 0.5);
      await expect(fixButton(page)).toHaveAccessibleName('Repair for $35');
      await expect(badge(page)).toHaveText('REPAIR $35');
      expect(await obstructions(fixButton(page))).toEqual([]);
      expect(await sharingItsArea(fixButton(page))).toEqual([]);

      await fixButton(page).tap();
      await expect(badge(page)).toHaveText('REPAIRING · $35');
      await expect.poll(() => page.evaluate(chassis)).toBe(1);
      await expect.poll(async () => (await hudState(page)).money).toBe(150 - 35);
      await expect(fixButton(page)).toBeHidden();
    });
  });
}

test.describe('on a phone with no money left', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('patches a wreck for free with the FIX button', async ({ page }) => {
    await seedStorage(page, JSON.stringify(saveWith((save) => (save.money = 0))));
    await driveACar(page);
    await page.evaluate(wearDown, 0);
    await expect(badge(page)).toHaveText('500 WRECKED · FREE PATCH');
    await expect(fixButton(page)).toHaveAccessibleName('Repair for free');

    await fixButton(page).tap();
    await expect.poll(() => page.evaluate(chassis)).toBeCloseTo(0.3, 2);
    // The rest of the damage is still for sale, to whoever can pay.
    await expect(fixButton(page)).toHaveAccessibleName('Repair for $45');
  });
});
