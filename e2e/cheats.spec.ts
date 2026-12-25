import { expect, test } from './fixtures';
import {
  cheat,
  distance,
  enterCity,
  hudState,
  openGame,
  playerPosition,
  teleport,
} from './helpers';

const fastestTraffic = () =>
  Math.max(
    ...window.__rfcDev!.scene['trafficManager']['agents'].map((agent) => {
      const { velocity } = agent.vehicle.getBody();
      return Math.hypot(velocity.x, velocity.y);
    }),
  );
const pedestrianTextures = () =>
  window.__rfcDev!.scene['npcManager']['peds'].map((ped) => ped.sprite.texture.key);

test.beforeEach(async ({ page }) => {
  await openGame(page);
  await enterCity(page);
});

test('loops back to where the draft started with LOOPBACK', async ({ page }) => {
  await teleport(page, 800, 690);
  await page.keyboard.press('e');
  await expect.poll(async () => (await hudState(page)).activeMissionId).not.toBeNull();
  const start = await playerPosition(page);
  await teleport(page, 2330, 2210);

  await cheat(page, 'LOOPBACK');
  await expect.poll(async () => distance(await playerPosition(page), start)).toBeLessThan(40);
});

test('moves faster with RUNNINGCODE', async ({ page }) => {
  await teleport(page, 715, 900, 0);
  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => (await hudState(page)).speedKmh).toBeGreaterThan(5);
  const normal = (await hudState(page)).speedKmh;

  await cheat(page, 'RUNNINGCODE');
  await expect.poll(async () => (await hudState(page)).speedKmh).toBeGreaterThan(normal * 1.15);
  await page.keyboard.up('ArrowUp');
});

test('slows the traffic and ages the picture with LEGACY', async ({ page }) => {
  await expect.poll(() => page.evaluate(fastestTraffic)).toBeGreaterThan(3.8);
  await cheat(page, 'LEGACY');
  await expect(page.locator('#app')).toHaveClass(/mode-legacy/);
  await expect.poll(() => page.evaluate(fastestTraffic)).toBeLessThan(3.4);
});

test('takes the hats off and puts them back with NOHATS', async ({ page }) => {
  await cheat(page, 'NOHATS');
  expect((await page.evaluate(pedestrianTextures)).filter((key) => !key.endsWith('-bare'))).toEqual(
    [],
  );
  await cheat(page, 'NOHATS');
  expect((await page.evaluate(pedestrianTextures)).filter((key) => key.endsWith('-bare'))).toEqual(
    [],
  );
});
