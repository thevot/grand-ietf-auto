import { expect, type Page } from '@playwright/test';
import { GAME_CONFIG } from '../src/core/Config';
import { createDefaultSaveData, type SaveData } from '../src/schemas/save';
import type { DevTestHook } from '../src/dev/testHook';

/** The hook as seen from inside the page; private scene members are reachable at runtime. */
export type Hook = DevTestHook;

/** Uncaught exceptions and console errors, to assert that a flow stays clean. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    const url = message.location().url;
    // The game ships no favicon, and the browser asks for one anyway.
    if (message.type() === 'error' && !url.endsWith('/favicon.ico')) {
      errors.push(`${message.text()} ${url}`);
    }
  });
  return errors;
}

/** A valid save with the given changes, for seeding before the game boots. */
export function saveWith(change: (save: SaveData) => void): SaveData {
  const save = createDefaultSaveData();
  change(save);
  return save;
}

/** Writes raw text under the game's storage key before the first page load of this test. */
export async function seedStorage(page: Page, raw: string): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('e2e:seeded')) return;
      localStorage.setItem(key!, value!);
      sessionStorage.setItem('e2e:seeded', '1');
    },
    [GAME_CONFIG.SAVE_STORAGE_KEY, raw],
  );
}

export async function readStoredSave(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), GAME_CONFIG.SAVE_STORAGE_KEY);
}

/** Loads the game and waits until the city scene is running. */
export async function openGame(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => {
    const scene = window.__rfcDev?.scene;
    return Boolean(scene && scene.sys?.settings.status === 5 && scene['player']);
  });
}

/** Leaves the title screen. */
export async function enterCity(page: Page): Promise<void> {
  await page.getByRole('button', { name: /(ENTER|CONTINUE IN) RFC CITY/ }).click();
  await expect(page.locator('.hud-modal--open')).toHaveCount(0);
}

export interface Point {
  x: number;
  y: number;
}

/** Where the player (or the car being driven) is in world coordinates. */
export async function playerPosition(page: Page): Promise<Point> {
  return page.evaluate(() => window.__rfcDev!.scene.getCurrentPosition());
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Waits for the game loop to run a few times, however slow the machine is. */
export async function waitFrames(page: Page, count = 3): Promise<void> {
  const from = await page.evaluate(() => window.__rfcDev!.game.loop.frame);
  await page.waitForFunction((target) => window.__rfcDev!.game.loop.frame >= target, from + count);
}

/** Stands the player next to a parked car and gets in. */
export async function enterNearestCar(page: Page): Promise<void> {
  await page.evaluate(() => {
    const scene = window.__rfcDev!.scene;
    const car = scene['parkedVehicles'][0]!;
    scene['player'].teleport(car.x + 40, car.y);
  });
  await waitFrames(page);
  await page.keyboard.press('f');
  await page.waitForFunction(() => window.__rfcDev!.scene.getCurrentVehicleId() !== null);
}

/** Holds a key long enough for the game loop to act on it. */
export async function holdKey(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}
