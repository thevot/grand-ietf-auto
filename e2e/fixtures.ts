import { test as base, type Browser } from '@playwright/test';

export { expect } from '@playwright/test';

/**
 * Tests share a browser only while it is young.
 *
 * Playwright normally keeps one browser for a whole run and deletes its temporary profile at the
 * end. Antivirus software that guards browser profiles (seen with ESET on Windows) can make a
 * profile that has been open for about a minute impossible to delete, and the run then hangs after
 * the last test. Replacing the browser every few seconds avoids that and costs little.
 */
const MAX_BROWSER_AGE_MS = 15_000;

export const test = base.extend<object, { youngBrowser: () => Promise<Browser> }>({
  youngBrowser: [
    async ({ playwright, channel, headless, launchOptions }, use) => {
      const current: { browser?: Browser; startedAt: number } = { startedAt: 0 };
      await use(async () => {
        if (current.browser && Date.now() - current.startedAt > MAX_BROWSER_AGE_MS) {
          await current.browser.close();
          delete current.browser;
        }
        if (!current.browser) {
          current.browser = await playwright.chromium.launch({
            ...launchOptions,
            channel,
            headless,
          });
          current.startedAt = Date.now();
        }
        return current.browser;
      });
      await current.browser?.close();
    },
    { scope: 'worker' },
  ],
  page: async ({ youngBrowser, viewport, isMobile, hasTouch, baseURL }, use) => {
    const browser = await youngBrowser();
    const context = await browser.newContext({ viewport, isMobile, hasTouch, baseURL });
    await use(await context.newPage());
    await context.close();
  },
});
