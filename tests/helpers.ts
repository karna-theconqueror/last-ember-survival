import { expect, type Page } from '@playwright/test';

/** Advance through loading/intro/menu into active gameplay. */
export async function enterGame(page: Page): Promise<void> {
  await page.waitForFunction(
    () => window.__THREE_GAME_DIAGNOSTICS__?.screen === 'intro' || window.__THREE_GAME_DIAGNOSTICS__?.screen === 'menu',
    null,
    { timeout: 15_000 },
  );
  if (await page.locator('#screen-intro.active').count()) {
    await page.locator('#intro-skip').click();
    await expect(page.locator('#screen-menu')).toHaveClass(/active/);
  }
  await page.locator('#menu-play').click();
  await expect
    .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.screen))
    .toBe('none');
}
