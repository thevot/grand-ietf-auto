import { expect, test, type Locator } from '@playwright/test';
import { enterCity, openGame } from './helpers';

/** Phones get touch emulation; the rest are plain desktop windows, some of them narrow. */
const VIEWPORTS = [
  { width: 360, height: 640, phone: true, broken: true },
  { width: 375, height: 812, phone: true, broken: true },
  { width: 390, height: 844, phone: true, broken: true },
  { width: 667, height: 375, phone: true, broken: true },
  { width: 740, height: 360, phone: true },
  { width: 844, height: 390, phone: true },
  { width: 375, height: 812, phone: false, broken: true },
  { width: 667, height: 375, phone: false, broken: true },
  { width: 1366, height: 768, phone: false },
];

/** Why a button cannot be seen or clicked. Empty when it is fine. */
async function obstructions(button: Locator): Promise<string[]> {
  return button.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return ['not rendered'];
    const problems: string[] = [];
    if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight) {
      problems.push('partly off screen');
    }
    // Cards let clicks through, so a card drawn over the button only shows up as an overlap.
    for (const card of document.querySelectorAll<HTMLElement>('#hud-root .hud-card')) {
      const style = getComputedStyle(card);
      if (card.contains(element) || style.visibility === 'hidden' || style.opacity === '0') continue;
      const other = card.getBoundingClientRect();
      const overlapX = Math.min(rect.right, other.right) - Math.max(rect.left, other.left);
      const overlapY = Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top);
      if (overlapX > 1 && overlapY > 1) problems.push(`overlapped by ${card.className}`);
    }
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (!top || !element.contains(top)) problems.push('clicks land on something else');
    return problems;
  });
}

for (const { width, height, phone, broken = false } of VIEWPORTS) {
  test.describe(`${width}×${height} ${phone ? 'phone' : 'window'}`, () => {
    test.use({ viewport: { width, height }, isMobile: phone, hasTouch: phone });

    test('MAP and MENU are fully visible and clickable', async ({ page }) => {
      test.fail(broken && !process.env.E2E_STRICT, 'Known bug: the money card covers MAP and MENU');
      await openGame(page);
      await enterCity(page);
      for (const label of [/^MAP/, /^MENU/]) {
        const button = page.locator('.hud-controls-panel .hud-btn', { hasText: label });
        expect(await obstructions(button), `${label}`).toEqual([]);
      }
    });
  });
}
