import { expect, test } from '@playwright/test';

test.describe('character models and portraits', () => {
  test.skip(({ browserName }) => browserName !== 'chromium');

  test('Scout uses male model, Medic stays female, all four have real portraits', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await page.addInitScript(() => localStorage.setItem('last-ember-progress', JSON.stringify({
      introSeen: true, nightsSurvived: 3, maxLevel: 8,
    })));
    await page.goto('/');
    await expect(page.locator('#screen-menu')).toHaveClass(/active/, { timeout: 15_000 });
    await page.locator('#menu-characters').click();
    await expect(page.locator('.character-option .portrait')).toHaveCount(4);
    for (const id of ['scout', 'lumberjack', 'medic', 'hunter']) {
      const img = page.locator(`.character-option.char-${id} .portrait`);
      const loaded = await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);
      expect(loaded, `portrait for ${id} must load`).toBe(true);
    }

    const expected: Record<string, string> = {
      SCOUT: 'maleRanger', LUMBERJACK: 'malePeasant', MEDIC: 'femalePeasant', HUNTER: 'femaleRanger',
    };
    for (const [name, model] of Object.entries(expected)) {
      await page.locator('#character-list button', { hasText: name }).click();
      await page.locator('#characters-play').click();
      await expect
        .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.characterModel))
        .toBe(model);
      await page.keyboard.press('KeyP');
      await page.locator('#pause-menu').click();
      await page.locator('#confirm-yes').click();
      await page.locator('#menu-characters').click();
    }
  });
});
