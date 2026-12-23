import { expect, test } from '@playwright/test';
import { enterGame } from './helpers';

type CamDiag = {
  angle: string;
  fov: number;
  offset: [number, number, number];
};

const camDiag = (page: import('@playwright/test').Page): Promise<CamDiag> =>
  page.evaluate(() => {
    const d = window.__THREE_GAME_DIAGNOSTICS__;
    if (!d) throw new Error('Diagnostics unavailable');
    return { angle: d.cameraAngle, fov: d.cameraFov, offset: d.cameraOffset };
  });

const PRESETS: Record<string, { fov: number; offset: [number, number, number] }> = {
  default: { fov: 50, offset: [0, 14.5, 12.5] },
  close: { fov: 52, offset: [0, 9.5, 8.5] },
  high: { fov: 48, offset: [0, 22, 5.5] },
  wide: { fov: 52, offset: [0, 19, 17] },
};

test.describe('camera angles', () => {
  test.skip(({ browserName }) => browserName !== 'chromium');

  test('C key and HUD button cycle through all camera angles and persist selection', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await page.goto('/');
    await enterGame(page);
    expect(await camDiag(page)).toEqual({ angle: 'default', ...PRESETS.default });

    for (const angle of ['close', 'high', 'wide', 'default']) {
      await page.keyboard.press('KeyC');
      expect(await camDiag(page)).toEqual({ angle, ...PRESETS[angle] });
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('last-ember-progress') ?? '{}').cameraAngle)).toBe(angle);
    }

    await page.locator('#camera-button').click();
    expect(await camDiag(page)).toEqual({ angle: 'close', ...PRESETS.close });
    await page.locator('#camera-button').click();
    expect(await camDiag(page)).toEqual({ angle: 'high', ...PRESETS.high });
  });

  test('Settings camera dropdown applies the chosen angle', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(
      () => ['intro', 'menu'].includes(window.__THREE_GAME_DIAGNOSTICS__?.screen ?? ''),
      null,
      { timeout: 15_000 },
    );
    if (await page.locator('#screen-intro.active').count()) await page.locator('#intro-skip').click();
    await expect(page.locator('#screen-menu')).toHaveClass(/active/);
    await page.locator('#menu-settings').click();
    await page.locator('#setting-camera').selectOption('wide');
    await page.locator('#settings-back').click();
    await page.locator('#menu-play').click();
    await expect
      .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.screen))
      .toBe('none');
    expect(await camDiag(page)).toEqual({ angle: 'wide', ...PRESETS.wide });
  });
});
