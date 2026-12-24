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

// Third-person presets: behind the player, with distance and pitch varying per angle.
const PRESETS: Record<string, { fov: number; distance: number }> = {
  default: { fov: 55, distance: 7.4 },
  close: { fov: 58, distance: 5.0 },
  high: { fov: 52, distance: 12.0 },
  wide: { fov: 58, distance: 10.0 },
};

function expectPreset(diag: CamDiag, angle: string): void {
  const preset = PRESETS[angle];
  expect(diag.angle).toBe(angle);
  expect(diag.fov).toBe(preset.fov);
  // Horizontal distance from player (z at yaw 0), allowing for obstacle collision/lag.
  expect(diag.offset[2]).toBeGreaterThan(preset.distance * 0.45);
  expect(diag.offset[2]).toBeLessThanOrEqual(preset.distance + 0.1);
  expect(diag.offset[1]).toBeGreaterThan(2);
}

test.describe('camera angles', () => {
  test.skip(({ browserName }) => browserName !== 'chromium');

  test('C key and HUD button cycle through all camera angles and persist selection', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await page.goto('/');
    await enterGame(page);
    expectPreset(await camDiag(page), 'default');

    for (const angle of ['close', 'high', 'wide', 'default']) {
      await page.keyboard.press('KeyC');
      await expect
        .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.cameraAngle))
        .toBe(angle);
      expectPreset(await camDiag(page), angle);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('last-ember-progress') ?? '{}').cameraAngle)).toBe(angle);
    }

    await page.locator('#camera-button').click();
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.cameraAngle)).toBe('close');
    expectPreset(await camDiag(page), 'close');
    await page.locator('#camera-button').click();
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.cameraAngle)).toBe('high');
    expectPreset(await camDiag(page), 'high');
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
    expectPreset(await camDiag(page), 'wide');
  });
});
