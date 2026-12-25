import { expect, test, type Page } from '@playwright/test';
import { distance, enterCity, openGame, playerPosition, waitFrames } from './helpers';

interface Calls {
  punch: number;
  horn: number;
}

/** Counts the sounds that only a punch or a horn produce. */
async function spyOnPunchAndHorn(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { audio } = window.__rfcDev!.services;
    const calls = { punch: 0, horn: 0 };
    (window as unknown as { calls: typeof calls }).calls = calls;
    const punch = audio.playPunchSwing.bind(audio);
    const horn = audio.playHorn.bind(audio);
    audio.playPunchSwing = () => {
      calls.punch += 1;
      punch();
    };
    audio.playHorn = (pitch) => {
      calls.horn += 1;
      horn(pitch);
    };
  });
}

async function readCalls(page: Page): Promise<Calls> {
  return page.evaluate(() => (window as unknown as { calls: Calls }).calls);
}

test.beforeEach(async ({ page }) => {
  await openGame(page);
  await enterCity(page);
});

test('a key released while the map is open does not stay pressed', async ({ page }) => {
  test.fail(!process.env.E2E_STRICT, 'Known bug: the key stays down until pressed again');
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

test('CTRL does nothing in game, so CTRL+W cannot close the tab by accident', async ({ page }) => {
  test.fail(!process.env.E2E_STRICT, 'Known bug: CTRL punches and honks');
  await spyOnPunchAndHorn(page);
  await page.keyboard.press('Control');
  await waitFrames(page);

  expect(await readCalls(page)).toEqual({ punch: 0, horn: 0 });
  await expect(page.locator('.hud-keys')).not.toContainText('CTRL');
});
