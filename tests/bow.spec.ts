import { expect, test } from '@playwright/test';

type BowDiag = {
  arrows: number;
  attackCooldown: number;
  bowDraw: number;
  activeArrows: Array<{ damage: number; speed: number }>;
};

const bowDiag = (page: import('@playwright/test').Page): Promise<BowDiag> =>
  page.evaluate(() => {
    const d = window.__THREE_GAME_DIAGNOSTICS__;
    if (!d) throw new Error('Diagnostics unavailable');
    return {
      arrows: d.arrows,
      attackCooldown: d.player.attackCooldown,
      bowDraw: d.player.bowDraw,
      activeArrows: d.activeArrows,
    };
  });

async function openHunter(page: import('@playwright/test').Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('last-ember-progress', JSON.stringify({
      introSeen: true, nightsSurvived: 3, maxLevel: 6,
    }));
  });
  await page.goto('/');
  await expect(page.locator('#screen-menu')).toHaveClass(/active/, { timeout: 15_000 });
  await page.locator('#menu-characters').click();
  await page.locator('#character-list button', { hasText: 'HUNTER' }).click();
  await page.locator('#characters-play').click();
  await expect
    .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.character))
    .toBe('hunter');
}

test.describe('Hunter bow controls', () => {
  test.skip(({ browserName }) => browserName !== 'chromium');

  test('rapid tapping J respects cooldown and never double-fires', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await openHunter(page);
    expect((await bowDiag(page)).arrows).toBe(8);

    // One quick tap fires exactly one arrow and starts cooldown.
    await page.keyboard.down('KeyJ');
    await page.waitForTimeout(25);
    await page.keyboard.up('KeyJ');
    await expect.poll(() => bowDiag(page).then((d) => d.arrows)).toBe(7);
    expect((await bowDiag(page)).attackCooldown).toBeGreaterThan(0);

    // Rapid tapping is rate-limited by the bow cooldown: at most one arrow per cooldown window.
    const startArrows = (await bowDiag(page)).arrows;
    const startedAt = Date.now();
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('KeyJ');
      await page.waitForTimeout(25);
    }
    const elapsed = (Date.now() - startedAt) / 1000;
    const fired = startArrows - (await bowDiag(page)).arrows;
    expect(fired).toBeLessThanOrEqual(Math.floor(elapsed / 0.42) + 1);

    // Once cooldown ends, one press fires exactly one arrow.
    await expect.poll(() => bowDiag(page).then((d) => d.attackCooldown)).toBe(0);
    const beforeTap = (await bowDiag(page)).arrows;
    await page.keyboard.press('KeyJ');
    await expect.poll(() => bowDiag(page).then((d) => d.arrows)).toBe(beforeTap - 1);
    await page.waitForTimeout(100);
    expect((await bowDiag(page)).arrows).toBe(beforeTap - 1);

    // A sustained burst of rapid taps is limited by cooldown, never one arrow per tap.
    const beforeBurst = (await bowDiag(page)).arrows;
    const burstStart = Date.now();
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('KeyJ');
      await page.waitForTimeout(35);
    }
    const burstElapsed = (Date.now() - burstStart) / 1000;
    const burstFired = beforeBurst - (await bowDiag(page)).arrows;
    expect(burstFired).toBeGreaterThanOrEqual(1);
    expect(burstFired).toBeLessThanOrEqual(Math.floor(burstElapsed / 0.42) + 1);
  });

  test('holding J/F draws and releasing fires a charged arrow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await openHunter(page);

    // Hold J long enough for a full draw; no arrow leaves until release.
    await page.keyboard.down('KeyJ');
    await expect.poll(() => bowDiag(page).then((d) => d.bowDraw), { timeout: 5000 }).toBeGreaterThan(0.8);
    const drawing = await bowDiag(page);
    expect(drawing.arrows).toBe(8);

    await page.keyboard.up('KeyJ');
    await expect.poll(() => bowDiag(page).then((d) => d.arrows)).toBe(7);
    const charged = await bowDiag(page);
    expect(charged.attackCooldown).toBeGreaterThan(0);
    expect(charged.bowDraw).toBeLessThan(0.1);
    expect(charged.activeArrows.length).toBeGreaterThan(0);
    const chargedDamage = Math.max(...charged.activeArrows.map((a) => a.damage));

    // Wait out cooldown, then repeat with F.
    await page.waitForTimeout(500);
    await page.keyboard.down('KeyF');
    await expect.poll(() => bowDiag(page).then((d) => d.bowDraw), { timeout: 5000 }).toBeGreaterThan(0.8);
    expect((await bowDiag(page)).arrows).toBe(7);
    await page.keyboard.up('KeyF');
    await expect.poll(() => bowDiag(page).then((d) => d.arrows)).toBe(6);

    // A full draw is stronger than a quick shot.
    const allDamages = (await bowDiag(page)).activeArrows.map((a) => a.damage);
    expect(chargedDamage).toBeGreaterThan(42 * 0.4 * 1.3);
    expect(Math.max(...allDamages, 0)).toBeGreaterThan(0);
  });

  test('pause, level up, blur and restart cancel the bow draw', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await openHunter(page);

    const startDraw = async () => {
      await page.keyboard.down('KeyJ');
      await expect.poll(() => bowDiag(page).then((d) => d.bowDraw), { timeout: 5000 }).toBeGreaterThan(0.2);
    };

    // Pause
    await startDraw();
    await page.keyboard.press('KeyP');
    await expect(page.locator('#screen-pause')).toHaveClass(/active/);
    expect((await bowDiag(page)).bowDraw).toBe(0);
    await page.locator('#pause-resume').click();
    await page.keyboard.up('KeyJ');
    await page.waitForTimeout(200);
    expect((await bowDiag(page)).arrows).toBe(8);

    // Level up
    await startDraw();
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('levelup'));
    await expect(page.locator('#screen-levelup')).toHaveClass(/active/);
    expect((await bowDiag(page)).bowDraw).toBe(0);
    await page.keyboard.up('KeyJ');
    await page.locator('#perk-cards button').first().click();
    await page.waitForTimeout(200);
    expect((await bowDiag(page)).arrows).toBe(8);

    // Window blur
    await startDraw();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(page.locator('#screen-pause')).toHaveClass(/active/);
    expect((await bowDiag(page)).bowDraw).toBe(0);
    await page.locator('#pause-resume').click();
    await page.keyboard.up('KeyJ');
    await page.waitForTimeout(200);
    expect((await bowDiag(page)).arrows).toBe(8);

    // Restart (two presses to confirm) while still holding the draw key.
    await startDraw();
    await page.keyboard.press('KeyR');
    await page.keyboard.press('KeyR');
    expect((await bowDiag(page)).bowDraw).toBe(0);
    await page.keyboard.up('KeyJ');
    await page.waitForTimeout(200);
    expect((await bowDiag(page)).arrows).toBe(8);
  });
});
