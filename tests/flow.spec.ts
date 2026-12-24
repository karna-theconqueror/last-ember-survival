import { expect, test } from '@playwright/test';
import { enterGame } from './helpers';

test.describe('screen flow and progression', () => {
  test.skip(({ browserName }) => browserName !== 'chromium');
  test.setTimeout(90_000);

  test('loading, intro, menu, character select, how-to-play and settings', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });

    await page.goto('/');
    await expect(page.locator('#screen-loading')).toHaveClass(/active/);
    await expect(page.locator('#screen-intro')).toHaveClass(/active/, { timeout: 10_000 });
    await expect(page.locator('#intro-caption')).not.toBeEmpty();
    await page.locator('#intro-skip').click();
    await expect(page.locator('#screen-menu')).toHaveClass(/active/);

    await page.locator('#menu-characters').click();
    await expect(page.locator('#screen-characters')).toHaveClass(/active/);
    await expect(page.locator('#character-list button')).toHaveCount(4);
    await expect(page.locator('#character-detail')).toContainText('SPECIAL');
    await page.locator('#characters-back').click();

    await page.locator('#menu-howto').click();
    await expect(page.locator('#howto-tutorial')).toBeVisible();
    await expect(page.locator('#howto-count')).toHaveText('1 / 3');
    await page.locator('#howto-next').click();
    await expect(page.locator('#howto-count')).toHaveText('2 / 3');
    await page.locator('#howto-next').click();
    await expect(page.locator('#howto-count')).toHaveText('3 / 3');
    await page.locator('#howto-back').click();

    await page.locator('#menu-settings').click();
    await expect(page.locator('.settings-tabs button')).toHaveCount(4);
    await page.locator('.settings-tabs button[data-tab="accessibility"]').click();
    await page.locator('#setting-reduced-motion').check();
    await page.locator('#settings-back').click();
    await expect(page.locator('#screen-menu')).toHaveClass(/active/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('last-ember-progress') ?? '{}').reducedMotion)).toBe(true);

    expect(errors).toEqual([]);
  });

  test('tutorial, level-up perk choice and night-3 boss', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/');
    await expect(page.locator('#screen-intro')).toHaveClass(/active/, { timeout: 10_000 });
    await page.locator('#intro-skip').click();
    await page.locator('#menu-howto').click();
    await page.locator('#howto-tutorial').click();
    await expect(page.locator('#tutorial-card')).toBeVisible();
    await page.locator('#tutorial-skip').click();
    await expect(page.locator('#tutorial-card')).toBeHidden();

    // Level up pauses gameplay and offers three perks.
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('levelup'));
    await expect(page.locator('#screen-levelup')).toHaveClass(/active/);
    await expect(page.locator('#perk-cards button')).toHaveCount(3);
    await page.locator('#perk-cards button').first().click();
    await expect(page.locator('#screen-levelup')).not.toHaveClass(/active/);
    const level = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.level ?? 0);
    expect(level).toBe(2);

    // Night 3 spawns the boss with a telegraphed slam.
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('boss'));
    await expect
      .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.infected.boss ?? false))
      .toBe(true);

    // Pause freezes timers and fuel.
    await page.keyboard.press('KeyP');
    await expect(page.locator('#screen-pause')).toHaveClass(/active/);
    const frozen = await page.evaluate(() => ({
      fuel: window.__THREE_GAME_DIAGNOSTICS__?.fire.fuel,
      timer: window.__THREE_GAME_DIAGNOSTICS__?.phaseRemaining,
    }));
    await page.waitForTimeout(700);
    const after = await page.evaluate(() => ({
      fuel: window.__THREE_GAME_DIAGNOSTICS__?.fire.fuel,
      timer: window.__THREE_GAME_DIAGNOSTICS__?.phaseRemaining,
    }));
    expect(after.fuel).toBe(frozen.fuel);
    expect(after.timer).toBe(frozen.timer);

    // Victory and endless continue.
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('victory'));
    await expect(page.locator('#screen-victory')).toHaveClass(/active/);
    await page.locator('#victory-endless').click();
    await expect(page.locator('#screen-victory')).not.toHaveClass(/active/);

    expect(errors).toEqual([]);
  });

  test('first-run intro is not replayed after being seen', async ({ page }) => {
    await page.goto('/');
    await enterGame(page);
    await page.reload();
    await expect(page.locator('#screen-menu')).toHaveClass(/active/, { timeout: 10_000 });
    await expect(page.locator('#screen-intro')).not.toHaveClass(/active/);
  });
});
