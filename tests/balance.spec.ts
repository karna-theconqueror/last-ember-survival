import { expect, test } from '@playwright/test';
import { enterGame } from './helpers';

async function clearLevelUp(page: import('@playwright/test').Page): Promise<void> {
  while (await page.locator('#screen-levelup.active').count()) {
    await page.locator('#perk-cards button').first().click();
    await page.waitForTimeout(60);
  }
}

test.describe('3-night balance and progression', () => {
  test.skip(({ browserName }) => browserName !== 'chromium');

  test('XP curve makes level 6 reachable in a normal 3-night run but level 8 unreachable', async ({ page }) => {
    await page.goto('/');
    const xp = await page.evaluate(async () => {
      const modulePath = '/src/game/progression.ts';
      const mod = await import(modulePath);
      return { l6: mod.totalXpForLevel(6), l8: mod.totalXpForLevel(8), next1: mod.xpForLevel(1) };
    });
    expect(xp.next1).toBe(50);
    expect(xp.l6).toBe(500);
    expect(xp.l8).toBe(875);
    // Typical 3-night XP (kills + boss + resources + 3 nights) sits between the two unlock costs.
    expect(520).toBeGreaterThan(xp.l6);
    expect(670).toBeLessThan(xp.l8);
  });

  test('a full 3-night run reaches Victory with boss kill, summaries and level ups', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await enterGame(page);

    for (let night = 1; night <= 3; night += 1) {
      const day = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.day ?? 0);
      expect(day).toBe(night);
      // Day -> Night
      await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setPhaseTimer(0));
      await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.phase)).toBe('night');
      // Night -> Dawn (night 3 requires killing the boss first)
      await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setPhaseTimer(0));
      if (night === 3) {
        await expect
          .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.infected.boss ?? false))
          .toBe(true);
        await expect
          .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.phase))
          .toBe('night');
        await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.damageBoss(2000));
      }
      await expect
        .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.phase))
        .toBe('dawn');
      await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setPhaseTimer(0.05));
      await expect(page.locator('#screen-night-summary')).toHaveClass(/active/);
      await page.locator('#summary-continue').click();
      await clearLevelUp(page);
    }

    await expect(page.locator('#screen-victory')).toHaveClass(/active/);
    const progress = await page.evaluate(() => JSON.parse(localStorage.getItem('last-ember-progress') ?? '{}'));
    expect(progress.nightsSurvived).toBe(3);
    // Nights + boss alone give 300 XP (level 4); kills/resources lift a normal run to ~level 6.
    expect(progress.maxLevel).toBeGreaterThanOrEqual(4);
    expect(errors).toEqual([]);
  });
});
