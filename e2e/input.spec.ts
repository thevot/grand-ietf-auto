import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  distance,
  enterCity,
  enterNearestCar,
  openGame,
  playerPosition,
  recordEvents,
  recordedEvents,
  waitFrames,
} from './helpers';

interface Calls {
  punch: number;
  horn: number;
}

/** Counts the player's punches and horn. Traffic honks too, so the horn is read from its event. */
async function spyOnPunchAndHorn(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { audio, bus } = window.__rfcDev!.services;
    const calls = { punch: 0, horn: 0 };
    (window as unknown as { calls: typeof calls }).calls = calls;
    const punch = audio.playPunchSwing.bind(audio);
    audio.playPunchSwing = () => {
      calls.punch += 1;
      punch();
    };
    bus.on('vehicle:horn', () => {
      calls.horn += 1;
    });
  });
}

async function readCalls(page: Page): Promise<Calls> {
  return page.evaluate(() => (window as unknown as { calls: Calls }).calls);
}

const openWindows = (page: Page) => page.locator('.hud-modal--open');
/** Only the RFC Dex has this tab. */
const dex = (page: Page) => openWindows(page).getByRole('button', { name: 'ACHIEVEMENTS' });

test.describe('on the title screen', () => {
  test.beforeEach(async ({ page }) => openGame(page));

  test('Enter presses the focused button instead of being swallowed', async ({ page }) => {
    await page.getByRole('button', { name: 'SETTINGS', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'RESET PROGRESS' })).toBeVisible();
  });

  test('Tab moves between buttons and does not open the Dex', async ({ page }) => {
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => document.activeElement?.textContent);
    await page.keyboard.press('Tab');
    const second = await page.evaluate(() => document.activeElement?.textContent);

    expect(second).not.toBe(first);
    await expect(dex(page)).toBeHidden();
  });
});

test.describe('in the city', () => {
  test.beforeEach(async ({ page }) => {
    await openGame(page);
    await enterCity(page);
  });

  test('a key released while the map is open does not stay pressed', async ({ page }) => {
    await page.keyboard.down('ArrowUp');
    await waitFrames(page, 20);
    await page.keyboard.press('m');
    await waitFrames(page);
    await page.keyboard.up('ArrowUp');
    await waitFrames(page);
    await page.keyboard.press('Escape');
    await waitFrames(page);

    const before = await playerPosition(page);
    await waitFrames(page, 30);
    expect(distance(before, await playerPosition(page))).toBeLessThan(2);
  });

  test('CTRL does nothing, so CTRL+W cannot close the tab by accident', async ({ page }) => {
    await spyOnPunchAndHorn(page);
    await page.keyboard.press('Control');
    await waitFrames(page);

    expect(await readCalls(page)).toEqual({ punch: 0, horn: 0 });
    await expect(page.locator('.hud-keys')).not.toContainText('CTRL');
  });

  test('Q punches on foot and H honks in a car', async ({ page }) => {
    await spyOnPunchAndHorn(page);
    await page.keyboard.press('q');
    await waitFrames(page);
    expect(await readCalls(page)).toEqual({ punch: 1, horn: 0 });

    await enterNearestCar(page);
    await page.keyboard.press('h');
    await page.keyboard.press('q');
    await waitFrames(page);
    expect(await readCalls(page)).toEqual({ punch: 1, horn: 1 });
  });

  test('counts a key once when several arrive within one frame', async ({ page }) => {
    await page.evaluate(() => {
      const scene = window.__rfcDev!.scene;
      const car = scene['parkedVehicles'][0]!;
      scene['player'].teleport(car.x + 40, car.y);
    });
    await waitFrames(page);
    await recordEvents(page, 'vehicle:entered', 'vehicle:exited');
    // Sent together, as a slow frame gathers them: getting in, then another key.
    await page.evaluate(() => {
      const send = (type: string, code: string, keyCode: number) =>
        window.dispatchEvent(new KeyboardEvent(type, { code, keyCode }));
      send('keydown', 'KeyF', 70);
      send('keyup', 'KeyF', 70);
      send('keydown', 'KeyX', 88);
    });
    await waitFrames(page);
    expect((await recordedEvents(page)).map((event) => event.name)).toEqual(['vehicle:entered']);
  });

  test('Tab opens the Dex, then stays inside it until Esc', async ({ page }) => {
    await page.keyboard.press('Tab');
    await expect(dex(page)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(dex(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(openWindows(page)).toHaveCount(0);
  });

  test('Space presses the focused button of a window', async ({ page }) => {
    await page.keyboard.press('j');
    await openWindows(page).locator('button', { hasText: /CLOSE/ }).focus();
    await page.keyboard.press(' ');
    await expect(openWindows(page)).toHaveCount(0);
  });
});
