import type { Page } from '@playwright/test';
import type { CheatCode } from '../src/core/EventBus';
import { RFC_CITY_LAYOUT } from '../src/world/CityMap';
import { expect, test } from './fixtures';
import {
  distance,
  enterCity,
  enterNearestCar,
  hudState,
  moveCar,
  openGame,
  playerPosition,
  recordEvents,
  recordedEvents,
  teleport,
} from './helpers';

const HOME = RFC_CITY_LAYOUT.playerStart;

const cheat = (page: Page, code: CheatCode) =>
  page.evaluate((value) => window.__rfcDev!.services.cheats.execute(value), code);

const distanceFromHome = async (page: Page) => distance(await playerPosition(page), HOME);

test.beforeEach(async ({ page }) => {
  await openGame(page);
  await enterCity(page);
});

test('patches the player up at the café', async ({ page }) => {
  await recordEvents(page, 'spot:interacted');
  await page.evaluate(() => {
    window.__rfcDev!.scene['player'].hp = 40;
  });
  await teleport(page, 2330, 2210);
  await page.keyboard.press('e');
  await expect.poll(async () => (await hudState(page)).playerHp).toBe(100);
  expect(await recordedEvents(page)).toMatchObject([{ payload: { kind: 'cafe_418' } }]);
});

test('hands out a draft from a ringing phone', async ({ page }) => {
  await teleport(page, 800, 690);
  await page.keyboard.press('e');
  await expect.poll(async () => (await hudState(page)).activeMissionId).not.toBeNull();
});

test('talks to a passer-by', async ({ page }) => {
  await recordEvents(page, 'npc:talked');
  await teleport(page, 1300, 700);
  await page.evaluate(() => window.__rfcDev!.scene['npcManager'].spawnTemporaryPedestrian(1325, 700));
  await page.keyboard.press('e');
  await expect.poll(async () => (await recordedEvents(page)).length).toBe(1);
});

test('bursts a hydrant with a punch', async ({ page }) => {
  await recordEvents(page, 'prop:hit');
  await teleport(page, 353, 375);
  await page.keyboard.press('q');
  await expect
    .poll(() => recordedEvents(page))
    .toContainEqual({ name: 'prop:hit', payload: { propType: 'hydrant', broken: true, byPlayer: true } });
});

test('collects an RFC beacon by walking over it', async ({ page }) => {
  await recordEvents(page, 'rfc:beacon_collected');
  await teleport(page, 1090, 690);
  await expect
    .poll(() => recordedEvents(page))
    .toContainEqual({ name: 'rfc:beacon_collected', payload: { rfcNumber: 8200 } });
});

test('changes radio station with R', async ({ page }) => {
  const { radio } = await hudState(page);
  await page.keyboard.press('r');
  await expect.poll(async () => (await hudState(page)).radio).not.toBe(radio);
});

test('hurts a player who is hit by a car', async ({ page }) => {
  await recordEvents(page, 'player:damaged');
  await teleport(page, 660, 2140);
  // The QUIC GT parked here faces east, towards the player.
  await page.evaluate(() => {
    window.__rfcDev!.scene['parkedVehicles'][2]!.sprite.setVelocity(8, 0);
  });
  await expect.poll(async () => (await recordedEvents(page)).length).toBeGreaterThan(0);
});

test('brings the player and the starter cars home with the house button', async ({ page }) => {
  await enterNearestCar(page);
  await moveCar(page, 2000, 1340);
  await page.getByRole('button', { name: 'Go home to 127.0.0.1' }).click();
  await expect.poll(() => distanceFromHome(page)).toBeLessThan(5);
  await expect.poll(async () => (await hudState(page)).mode).toBe('foot');
  const car = await page.evaluate(() => {
    const { x, y } = window.__rfcDev!.scene['parkedVehicles'][0]!;
    return { x, y };
  });
  expect(distance(car, { x: 610, y: 745 })).toBeLessThan(5);
});

test('respawns a busted player at home', async ({ page }) => {
  await teleport(page, 2000, 1000);
  await page.evaluate(() =>
    window.__rfcDev!.services.bus.emit('wanted:busted', { fine: 0, maxStars: 1 }),
  );
  await expect.poll(() => distanceFromHome(page), { timeout: 6000 }).toBeLessThan(5);
});

test('respawns a drowned swimmer at home with a clinic bill', async ({ page }) => {
  await recordEvents(page, 'player:ko');
  await teleport(page, 4600, 1500);
  await expect.poll(async () => (await hudState(page)).isSwimming).toBe(true);
  // Skip ahead to the last breath: long in the water, out of stamina and nearly out of health.
  await page.evaluate(() => {
    const player = window.__rfcDev!.scene['player'];
    player['swimMs'] = 60_000;
    player.staminaState = { value: 0, exhausted: true, regenDelayMs: 0 };
    player.hp = 1;
  });
  await expect
    .poll(() => recordedEvents(page))
    .toMatchObject([{ name: 'player:ko', payload: { cause: 'water' } }]);
  await expect.poll(() => distanceFromHome(page), { timeout: 6000 }).toBeLessThan(5);
});

test('clears the wanted stars with REBOOT and keeps them off with MUSTNOT', async ({ page }) => {
  const ram = () =>
    page.evaluate(() => window.__rfcDev!.services.bus.emit('patrol:rammed', { impactSpeed: 8 }));
  const stars = async () => (await hudState(page)).wantedStars;

  await ram();
  await ram();
  await expect.poll(stars).toBeGreaterThan(0);
  await cheat(page, 'REBOOT');
  await expect.poll(stars).toBe(0);

  await cheat(page, 'MUSTNOT');
  await ram();
  await expect.poll(stars).toBe(0);
});

test('applies the other cheats to the world', async ({ page }) => {
  await enterNearestCar(page);
  await page.evaluate(() => window.__rfcDev!.scene['activeVehicle']!.applyDamage(30, true));
  await cheat(page, '200OK');
  await expect
    .poll(() => page.evaluate(() => window.__rfcDev!.scene['activeVehicle']!.integrity))
    .toBeGreaterThan(90);

  await cheat(page, '404');
  await expect
    .poll(() => page.evaluate(() => window.__rfcDev!.scene['activeVehicle']!.sprite.alpha))
    .toBeCloseTo(0.42);

  await cheat(page, '1337');
  await expect(page.locator('#app')).toHaveClass(/mode-1337/);

  await cheat(page, 'IPV6');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__rfcDev!.scene.children.list.filter(
            (child) => child.type === 'Text' && (child as unknown as { text: string }).text.startsWith('2001:'),
          ).length,
      ),
    )
    .toBeGreaterThan(0);

  await cheat(page, 'RFC1149');
  expect(
    await page.evaluate(() => window.__rfcDev!.services.cityEvents.getActiveEvent()?.def.id),
  ).toBe('pigeon_takeover');

  await moveCar(page, 2000, 1340);
  await cheat(page, '127.0.0.1');
  await expect.poll(() => distanceFromHome(page)).toBeLessThan(5);
});
