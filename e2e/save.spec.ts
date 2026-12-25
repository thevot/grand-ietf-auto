import { expect, test } from '@playwright/test';
import { openGame, saveWith, seedStorage } from './helpers';

test('one invalid value does not wipe money and published drafts', async ({ page }) => {
  test.fail(!process.env.E2E_STRICT, 'Known bug: any invalid field discards the whole save');
  const save = saveWith((s) => {
    s.money = 9999;
    s.completedMissions = ['hello-world', 'whats-the-address'];
  });
  await seedStorage(
    page,
    JSON.stringify({ ...save, records: { ...save.records, topSpeedKmh: -1 } }),
  );
  await openGame(page);

  const loaded = await page.evaluate(() => window.__rfcDev!.services.save.getData());
  expect(loaded.money).toBe(9999);
  expect(loaded.completedMissions).toEqual(['hello-world', 'whats-the-address']);
});
