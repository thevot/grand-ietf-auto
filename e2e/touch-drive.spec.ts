import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  enterCity,
  enterNearestCar,
  moveCar,
  openGame,
  playerPosition,
  teleport,
  waitFrames,
} from './helpers';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

/** The middle of a crossroads, with road ahead in all four directions. */
const CROSSROADS = { x: 1420, y: 1340 };
const DEG = Math.PI / 180;

/** Pulls the joystick all the way in a direction and keeps the finger on it (0 is east, 90 south). */
async function pushStick(page: Page, degrees: number): Promise<void> {
  const box = (await page.locator('.touch-joy-base').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + Math.cos(degrees * DEG) * 38, y + Math.sin(degrees * DEG) * 38);
}

async function carState(page: Page) {
  return page.evaluate(() => {
    const car = window.__rfcDev!.scene['activeVehicle']!;
    const { velocity } = car.getBody();
    return { angle: car.rotation, vx: velocity.x, vy: velocity.y };
  });
}

/** Degrees between an angle and a direction. */
function between(radians: number, degrees: number): number {
  const off = radians - degrees * DEG;
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) / DEG;
}

/** Waits in a car at the crossroads, facing east. */
async function waitAtCrossroads(page: Page): Promise<void> {
  await openGame(page);
  await enterCity(page);
  await enterNearestCar(page);
  // Nothing drives into the car under test: traffic and patrols pass through it.
  await page.evaluate(() => {
    const scene = window.__rfcDev!.scene;
    const others = [
      ...scene['trafficManager'].getTrafficVehicles(),
      ...scene['patrolManager'].getPatrolVehicles(),
    ];
    for (const car of others) car.sprite.setCollidesWith(0);
  });
  await moveCar(page, CROSSROADS.x, CROSSROADS.y);
}

for (const [name, degrees] of [
  ['ahead', 0],
  ['to the right', 90],
  ['to the left', -90],
  ['behind', 180],
] as const) {
  test(`drives where the stick points: ${name}`, async ({ page }) => {
    await waitAtCrossroads(page);
    await pushStick(page, degrees);

    await expect
      .poll(async () => {
        const { angle, vx, vy } = await carState(page);
        const rolling = Math.hypot(vx, vy) > 2;
        return rolling && between(angle, degrees) < 10 && between(Math.atan2(vy, vx), degrees) < 10;
      })
      .toBe(true);
    await page.mouse.up();
  });
}

test('turns round to where the stick points behind and aslant', async ({ page }) => {
  await waitAtCrossroads(page);
  await pushStick(page, -135);
  await expect.poll(async () => between((await carState(page)).angle, -135)).toBeLessThan(10);
  await page.mouse.up();
});

test('rolls to a stop when the stick is let go', async ({ page }) => {
  await waitAtCrossroads(page);
  const speed = async () => {
    const { vx, vy } = await carState(page);
    return Math.hypot(vx, vy);
  };

  await pushStick(page, 90);
  await expect.poll(speed).toBeGreaterThan(3);
  await page.mouse.up();
  await expect.poll(speed).toBeLessThan(0.2);
  const { angle } = await carState(page);
  await waitFrames(page, 10);
  expect((await carState(page)).angle).toBeCloseTo(angle, 5);
});

test('walks as before when on foot', async ({ page }) => {
  await openGame(page);
  await enterCity(page);
  await teleport(page, CROSSROADS.x, CROSSROADS.y);

  await pushStick(page, 180);
  await expect.poll(async () => (await playerPosition(page)).x).toBeLessThan(CROSSROADS.x - 40);
  await page.mouse.up();
});
