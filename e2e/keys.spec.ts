import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  enterCity,
  enterNearestCar,
  holdKey,
  hudState,
  openGame,
  readStoredSave,
  recordEvents,
  recordedEvents,
  teleport,
  waitFrames,
} from './helpers';

const keyButton = (page: Page, action: string, slot: number) =>
  page.getByRole('button', { name: new RegExp(`^${action}, key ${slot}:`) });

const status = (page: Page) => page.locator('.hud-keys-status');

const openSettings = (page: Page) =>
  page.getByRole('button', { name: 'SETTINGS', exact: true }).click();

async function bindKey(page: Page, action: string, slot: number, key: string) {
  await keyButton(page, action, slot).click();
  await page.keyboard.press(key);
}

test.beforeEach(async ({ page }) => {
  await openGame(page);
});

test('uses a new key, names it on screen and keeps it after a reload', async ({ page }) => {
  await openSettings(page);
  await bindKey(page, 'Interact', 1, 't');
  await expect(status(page)).toHaveText('T now does "Interact".');
  await expect(keyButton(page, 'Interact', 1)).toHaveText('T');

  await page.keyboard.press('Escape');
  await enterCity(page);
  await recordEvents(page, 'spot:interacted');
  await teleport(page, 2330, 2210); // the café
  await expect.poll(async () => (await hudState(page)).prompt).toContain('[T]');
  await page.keyboard.press('e');
  await waitFrames(page, 10);
  expect(await recordedEvents(page)).toEqual([]);
  await page.keyboard.press('t');
  await expect.poll(async () => (await recordedEvents(page)).length).toBe(1);

  await openGame(page);
  await enterCity(page);
  await teleport(page, 2330, 2210);
  await expect.poll(async () => (await hudState(page)).prompt).toContain('[T]');
});

test('drives with a key changed in the middle of a game', async ({ page }) => {
  await enterCity(page);
  await page.keyboard.press('Escape');
  await openSettings(page);
  await bindKey(page, 'Forward / accelerate', 2, 'i');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /RESUME RFC CITY/ }).click();

  await enterNearestCar(page);
  await holdKey(page, 'w', 600); // no longer a driving key
  expect((await hudState(page)).speedKmh).toBe(0);
  await page.keyboard.down('i');
  await expect.poll(async () => (await hudState(page)).speedKmh).toBeGreaterThan(10);
  await page.keyboard.up('i');
});

test('keeps the keyboard working in Settings after a change', async ({ page }) => {
  await enterCity(page);
  await page.keyboard.press('Escape');
  await openSettings(page);
  await bindKey(page, 'Interact', 1, 't');
  await waitFrames(page);

  // Space is a game key too, but while a window is open it belongs to the window.
  await page.getByRole('button', { name: 'RESTORE DEFAULTS' }).focus();
  await page.keyboard.press('Space');
  await expect(status(page)).toHaveText('Default keys restored.');
});

test('cancels, swaps conflicting keys and restores the defaults', async ({ page }) => {
  await openSettings(page);
  await keyButton(page, 'Horn', 1).scrollIntoViewIfNeeded();
  const where = await keyButton(page, 'Horn', 1).boundingBox();
  await keyButton(page, 'Horn', 1).click();
  // The message that appears must not move the key away from the pointer.
  expect(await keyButton(page, 'Horn', 1).boundingBox()).toEqual(where);
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-settings-box')).toBeVisible();
  await expect(keyButton(page, 'Horn', 1)).toHaveText('H');

  await bindKey(page, 'Horn', 1, 'e');
  await expect(status(page)).toHaveText('E now does "Horn". "Interact" now has H.');
  await expect(keyButton(page, 'Interact', 1)).toHaveText('H');

  // Space would otherwise press the focused button again when released.
  await bindKey(page, 'Horn', 1, 'Space');
  await expect(keyButton(page, 'Horn', 1)).toHaveText('SPACE');
  await expect(keyButton(page, 'Jump / handbrake', 1)).toHaveText('E');
  await expect(page.getByText('PRESS…')).toHaveCount(0);

  await page.getByRole('button', { name: 'RESTORE DEFAULTS' }).click();
  await expect(keyButton(page, 'Horn', 1)).toHaveText('H');
  await expect(keyButton(page, 'Jump / handbrake', 1)).toHaveText('SPACE');
  expect(JSON.parse((await readStoredSave(page))!).settings.keyBindings).toBeUndefined();
});

test('opens and closes the console with the key left of 1 on Italian keyboards', async ({ page }) => {
  await enterCity(page);
  await page.keyboard.press('\\');
  await expect(page.getByRole('textbox', { name: 'Cheat code' })).toBeFocused();
  await page.keyboard.press('\\');
  await expect(page.locator('.hud-modal--open')).toHaveCount(0);
});
