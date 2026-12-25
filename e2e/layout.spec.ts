import { expect, test } from './fixtures';
import { enterCity, obstructions, openGame } from './helpers';

/** Phones get touch emulation; the rest are plain desktop windows, some of them narrow. */
const VIEWPORTS = [
  { width: 360, height: 640, phone: true },
  { width: 375, height: 812, phone: true },
  { width: 390, height: 844, phone: true },
  { width: 667, height: 375, phone: true },
  { width: 740, height: 360, phone: true },
  { width: 844, height: 390, phone: true },
  { width: 375, height: 812, phone: false },
  { width: 667, height: 375, phone: false },
  { width: 1366, height: 768, phone: false },
];

for (const { width, height, phone } of VIEWPORTS) {
  test.describe(`${width}×${height} ${phone ? 'phone' : 'window'}`, () => {
    test.use({ viewport: { width, height }, isMobile: phone, hasTouch: phone });

    test('MAP and MENU are fully visible and clickable', async ({ page }) => {
      await openGame(page);
      await enterCity(page);
      for (const label of [/^MAP/, /^MENU/]) {
        const button = page.locator('.hud-controls-panel .hud-btn', { hasText: label });
        expect(await obstructions(button), `${label}`).toEqual([]);
      }
    });
  });
}
