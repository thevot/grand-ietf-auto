import { expect, test } from './fixtures';
import { enterCity, openGame, teleport } from './helpers';

test('a chaser that cannot see you drives round the building', async ({ page }) => {
  await openGame(page);
  await enterCity(page);
  await teleport(page, 1730, 650); // just south of the 301 motel
  await page.evaluate(() => {
    const { scene, services } = window.__rfcDev!;
    const [chaser, ...others] = scene['patrolManager'].getPatrolVehicles();
    // North of the motel, pointing straight at it; the other units far out of the way.
    chaser!.sprite.setPosition(1730, 320).setRotation(Math.PI / 2).setVelocity(0, 0);
    others.forEach((car, i) => car.sprite.setPosition(3780, 2300 + i * 80).setVelocity(0, 0));
    services.wanted.addHeat(2);
  });

  const gap = () =>
    page.evaluate(() => {
      const { scene } = window.__rfcDev!;
      const car = scene['patrolManager'].getPatrolVehicles()[0]!;
      const player = scene.getCurrentPosition();
      return Math.hypot(car.x - player.x, car.y - player.y);
    });
  await expect.poll(gap, { timeout: 20_000, intervals: [250] }).toBeLessThan(150);
});
