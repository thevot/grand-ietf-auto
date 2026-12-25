import { expect, test } from './fixtures';
import { enterCity, openGame } from './helpers';

test('an idle HUD barely touches the page', async ({ page }) => {
  await openGame(page);
  await enterCity(page);
  // Let the welcome message and the first dispatcher hint appear.
  await page.waitForTimeout(5000);

  const seconds = 3;
  const changes = await page.evaluate(
    (ms) =>
      new Promise<number>((resolve) => {
        let count = 0;
        const observer = new MutationObserver((records) => (count += records.length));
        observer.observe(document.getElementById('hud-root')!, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        setTimeout(() => {
          observer.disconnect();
          resolve(count);
        }, ms);
      }),
    seconds * 1000,
  );
  expect(changes / seconds).toBeLessThan(20);
});

test('screen readers are told about messages, not about every HUD refresh', async ({ page }) => {
  await openGame(page);
  await enterCity(page);
  await expect(page.locator('#hud-root')).not.toHaveAttribute('aria-live');

  const announcer = page.locator('[aria-live]');
  await expect(announcer).toHaveCount(1);
  await page.evaluate(() =>
    window.__rfcDev!.services.bus.emit('toast:show', { message: 'HELLO READER' }),
  );
  await expect(announcer).toContainText('HELLO READER');
});

test('menus are dialogs that hold focus and give it back', async ({ page }) => {
  await openGame(page);
  const menu = page.getByRole('dialog', { name: 'Main menu' });
  await expect(menu.getByRole('button', { name: /ENTER RFC CITY/ })).toBeFocused();

  await menu.getByRole('button', { name: 'SETTINGS' }).focus();
  await page.keyboard.press('Enter');
  const settings = page.getByRole('dialog', { name: 'Settings and accessibility' });
  await expect(settings).toBeFocused();
  for (let i = 0; i < 12; i += 1) await page.keyboard.press('Tab');
  await expect(settings.locator(':focus')).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(menu.getByRole('button', { name: 'SETTINGS' })).toBeFocused();
});

test('closing a window during play returns focus to the game', async ({ page }) => {
  await openGame(page);
  await enterCity(page);
  await page.getByRole('button', { name: /^MAP/ }).click();
  await expect(page.getByRole('dialog', { name: 'City map' })).toBeFocused();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('browsing the Dex keeps the keyboard on the selected entry', async ({ page }) => {
  await openGame(page);
  await enterCity(page);
  await page.keyboard.press('Tab');
  const dex = page.getByRole('dialog', { name: 'RFC Dex and achievements' });
  await dex.locator('.hud-dex-item').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(dex.locator('.hud-dex-item').nth(1)).toBeFocused();
});

test('icon buttons have names', async ({ page }) => {
  await openGame(page);
  await enterCity(page);
  for (const name of ['Mute sound', 'Go home to 127.0.0.1', 'Cheat console']) {
    await expect(page.getByRole('button', { name })).toBeVisible();
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('the page can be zoomed, and zooming never traps the player', async ({ page }) => {
    await openGame(page);
    await enterCity(page);
    const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewport).not.toMatch(/user-scalable=no|maximum-scale/);

    const gameTouch = () =>
      page.evaluate(() => ({
        touchAction: getComputedStyle(document.querySelector('canvas')!).touchAction,
        capture: window.__rfcDev!.game.input.touch!.capture,
      }));
    expect(await gameTouch()).toEqual({ touchAction: 'none', capture: true });

    // Zoom in from the menu, then go back to playing.
    const cdp = await page.context().newCDPSession(page);
    await page.getByRole('button', { name: /^MENU/ }).tap();
    await cdp.send('Input.synthesizePinchGesture', {
      x: 195,
      y: 300,
      scaleFactor: 2,
      gestureSourceType: 'mouse',
    });
    await page.keyboard.press('Escape');
    await expect.poll(gameTouch).toEqual({ touchAction: 'auto', capture: false });
  });
});
