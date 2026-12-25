import { SAND_SPEED_FACTOR } from '../src/world/DrivingPhysics';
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
  waitFrames,
} from './helpers';

const damage = () => window.__rfcDev!.scene['activeVehicle']!.applyDamage(30, true);
/** Sets the driven car rolling. Returns nothing: the car itself cannot cross into the test. */
const push = ([vx, vy]: readonly [number, number]) => {
  window.__rfcDev!.scene['activeVehicle']!.sprite.setVelocity(vx, vy);
};
const missingIntegrity = () => {
  const car = window.__rfcDev!.scene['activeVehicle']!;
  return car.spec.maxIntegrity - car.integrity;
};

test.beforeEach(async ({ page }) => {
  await openGame(page);
  await enterCity(page);
});

test('gets into the nearest car and out again', async ({ page }) => {
  await recordEvents(page, 'vehicle:entered', 'vehicle:exited');
  await enterNearestCar(page);
  await expect.poll(() => hudState(page)).toMatchObject({ mode: 'driving', vehicleId: 'tcp-classic' });

  const car = await page.evaluate(() => {
    const { x, y } = window.__rfcDev!.scene['activeVehicle']!;
    return { x, y };
  });
  await page.keyboard.press('f');
  await expect.poll(async () => (await hudState(page)).mode).toBe('foot');
  expect(distance(await playerPosition(page), car)).toBeLessThan(80);
  expect((await recordedEvents(page)).map((event) => event.name)).toEqual([
    'vehicle:entered',
    'vehicle:exited',
  ]);
});

test('offers the car in the HUD when standing next to it', async ({ page }) => {
  await teleport(page, 650, 745);
  await expect.poll(async () => (await hudState(page)).prompt).toContain('[F / ENTER] DRIVE');
});

test('drives, brakes and records the top speed', async ({ page }) => {
  await enterNearestCar(page);
  const start = await playerPosition(page);
  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => (await hudState(page)).speedKmh).toBeGreaterThan(30);
  // It is parked facing south.
  await expect.poll(async () => (await playerPosition(page)).y).toBeGreaterThan(start.y + 40);
  await page.keyboard.up('ArrowUp');

  await page.keyboard.down('ArrowDown');
  await expect.poll(async () => (await hudState(page)).speedKmh).toBeLessThan(10);
  await page.keyboard.up('ArrowDown');
  const records = await page.evaluate(() => window.__rfcDev!.services.save.getData().records);
  expect(records.topSpeedKmh).toBeGreaterThan(0);
});

test('a wrecked car rolls to a stop and stays there', async ({ page }) => {
  await enterNearestCar(page);
  await page.evaluate(() => {
    window.__rfcDev!.scene['activeVehicle']!.integrity = 0;
  });
  await waitFrames(page, 30);
  const before = await playerPosition(page);
  await waitFrames(page, 60);
  expect(distance(await playerPosition(page), before)).toBeLessThan(2);
});

test('slows down and slides more on sand', async ({ page }) => {
  await enterNearestCar(page);
  await page.evaluate(() => {
    const car = window.__rfcDev!.scene['activeVehicle']!;
    const step = car.step.bind(car);
    car.step = (input, dtMs, slip, speed) => {
      (window as unknown as { surface: unknown }).surface = { slip, speed };
      return step(input, dtMs, slip, speed);
    };
  });
  const surface = () => page.evaluate(() => (window as unknown as { surface: unknown }).surface);

  await moveCar(page, 3000, 3100); // SYN-ACK Beach
  await expect.poll(surface).toEqual({ slip: 1.07, speed: SAND_SPEED_FACTOR });
  await moveCar(page, 715, 760); // home driveway
  await expect.poll(surface).toEqual({ slip: 1, speed: 1 });
});

test('sends bystanders running when honking', async ({ page }) => {
  await recordEvents(page, 'vehicle:horn');
  await enterNearestCar(page);
  await page.evaluate(() => {
    const scene = window.__rfcDev!.scene;
    const car = scene['activeVehicle']!;
    const npcs = scene['npcManager'];
    npcs.spawnTemporaryPedestrian(car.x + 60, car.y);
    const peds = npcs['peds'];
    (window as unknown as { ped: unknown }).ped = peds[peds.length - 1];
  });
  await page.keyboard.press('h');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { ped: { fleeMs: number } }).ped.fleeMs))
    .toBeGreaterThan(0);
  expect(await recordedEvents(page)).toHaveLength(1);
});

test('takes damage when it hits the city limit', async ({ page }) => {
  await recordEvents(page, 'vehicle:damaged');
  await enterNearestCar(page);
  await moveCar(page, 170, 1340, Math.PI);
  await page.evaluate(push, [-10, 0] as const);
  await expect.poll(async () => (await recordedEvents(page)).length).toBeGreaterThan(0);
});

test('launches off a ramp and lands the jump', async ({ page }) => {
  await recordEvents(page, 'stunt:jumped');
  await enterNearestCar(page);
  await moveCar(page, 3130, 1970); // IETF Campus ramp, heading east
  await page.evaluate(push, [9, 0] as const);
  await expect.poll(async () => (await recordedEvents(page)).length).toBeGreaterThan(0);
});

test('sinks into the sea and leaves the driver swimming', async ({ page }) => {
  await recordEvents(page, 'vehicle:exited');
  await enterNearestCar(page);
  await moveCar(page, 4600, 1500);
  await expect.poll(() => hudState(page)).toMatchObject({ mode: 'foot', isSwimming: true });
  expect(await recordedEvents(page)).toHaveLength(1);
});

test('is repaired on the 503 Garage pad', async ({ page }) => {
  await enterNearestCar(page);
  await page.evaluate(damage);
  await moveCar(page, 590, 1715);
  await expect.poll(() => page.evaluate(missingIntegrity)).toBe(0);
});

test('is repaired on the spot with Y', async ({ page }) => {
  await recordEvents(page, 'vehicle:repaired');
  await enterNearestCar(page);
  await page.evaluate(damage);
  await page.keyboard.press('y');
  await expect.poll(() => page.evaluate(missingIntegrity)).toBe(0);
  expect(await recordedEvents(page)).toHaveLength(1);
});

test('is resprayed at the 503 Garage for $50', async ({ page }) => {
  await recordEvents(page, 'vehicle:resprayed');
  await enterNearestCar(page);
  await moveCar(page, 590, 1690);
  const { money } = await hudState(page);
  await page.keyboard.press('e');
  await expect.poll(async () => (await hudState(page)).money).toBe(money - 50);
  expect(await recordedEvents(page)).toHaveLength(1);
});

test('notices a routing loop around one block', async ({ page }) => {
  await recordEvents(page, 'chaos:routing_loop');
  await enterNearestCar(page);
  for (const [x, y] of [
    [1420, 280],
    [2600, 280],
    [2600, 1340],
    [1420, 1340],
    [1420, 280],
  ] as const) {
    await moveCar(page, x, y);
  }
  await expect.poll(async () => (await recordedEvents(page)).length).toBe(1);
});
