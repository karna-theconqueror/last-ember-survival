import { expect, test } from '@playwright/test';

type Diag = {
  score: number;
  xp: number;
  level: number;
  phase: string;
  screen: string;
  day: number;
  arrows: number;
  character: string;
  player: { x: number; z: number; wood: number; health: number };
  infected: {
    kills: number;
    nightKills: number;
    boss: boolean;
    enemies: Array<{ kind: string; hp: number; x: number; z: number }>;
  };
};

const diag = (page: import('@playwright/test').Page): Promise<Diag> =>
  page.evaluate(() => {
    const d = window.__THREE_GAME_DIAGNOSTICS__;
    if (!d) throw new Error('Diagnostics unavailable');
    return {
      score: d.score,
      xp: d.xp,
      level: d.level,
      phase: d.phase,
      screen: d.screen,
      day: d.day,
      arrows: d.arrows,
      character: d.character,
      player: {
        x: d.player.position.x,
        z: d.player.position.z,
        wood: d.player.wood,
        health: d.player.health,
      },
      infected: {
        kills: d.infected.kills,
        nightKills: d.infected.nightKills,
        boss: d.infected.boss,
        enemies: d.infected.enemies,
      },
    };
  });

async function loadMenu(page: import('@playwright/test').Page, progress: Record<string, unknown> = {}): Promise<void> {
  await page.addInitScript((data) => {
    localStorage.setItem('last-ember-progress', JSON.stringify({ introSeen: true, nightsSurvived: 0, maxLevel: 1, ...data }));
  }, progress);
  await page.goto('/');
  await expect(page.locator('#screen-menu')).toHaveClass(/active/, { timeout: 15_000 });
}

async function freshPage(page: import('@playwright/test').Page, progress: Record<string, unknown> = {}): Promise<void> {
  await loadMenu(page, progress);
  await page.locator('#menu-play').click();
  await expect
    .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.screen))
    .toBe('none');
}

test.describe('bug fixes', () => {
  test.skip(({ browserName }) => browserName !== 'chromium');

  test('1. melee kill gives XP, night kills and score exactly once', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await freshPage(page);
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('night'));
    const before = await diag(page);
    await page.evaluate(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      if (!d) return;
      window.__THREE_GAME_TEST_HOOKS__?.spawnEnemy(
        'shambler',
        d.player.position.x + d.player.facing.x * 1.9,
        d.player.position.z + d.player.facing.y * 1.9,
      );
    });

    for (let i = 0; i < 14; i += 1) {
      if ((await diag(page)).infected.kills > before.infected.kills) break;
      await page.keyboard.press('KeyJ');
      await page.waitForTimeout(480);
    }
    const after = await diag(page);
    expect(after.infected.kills).toBe(before.infected.kills + 1);
    expect(after.infected.nightKills).toBe(before.infected.nightKills + 1);
    expect(after.xp).toBeGreaterThanOrEqual(before.xp + 10);
    expect(after.score).toBe(before.score + 10);
  });

  test('2. nightsSurvived records only after a night is survived', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await freshPage(page);

    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('night'));
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('game-over'));
    const afterDeath = await page.evaluate(() => JSON.parse(localStorage.getItem('last-ember-progress') ?? '{}').nightsSurvived);
    expect(afterDeath).toBe(0);

    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('dawn'));
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setPhaseTimer(0.05));
    await expect(page.locator('#screen-night-summary')).toHaveClass(/active/);
    const afterDawn = await page.evaluate(() => JSON.parse(localStorage.getItem('last-ember-progress') ?? '{}').nightsSurvived);
    expect(afterDawn).toBe(1);
  });

  test('3. unlocks appear on Game Over and Victory using run-start snapshot', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await freshPage(page);

    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.grantProgress(1, 6));
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('game-over'));
    await expect(page.locator('#gameover-unlocks')).toContainText('LUMBERJACK');
    await expect(page.locator('#gameover-unlocks')).toContainText('HUNTER');

    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('active-play'));
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.grantProgress(3, 6));
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('victory'));
    await expect(page.locator('#victory-unlocks')).toContainText('MEDIC');
  });

  test('4. Hunter crafts arrows from wood and uses weak melee when empty', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await loadMenu(page, { nightsSurvived: 3, maxLevel: 6 });
    await page.locator('#menu-characters').click();
    await page.locator('#character-list button', { hasText: 'HUNTER' }).click();
    await page.locator('#characters-play').click();
    await expect.poll(() => diag(page).then((d) => d.character)).toBe('hunter');
    expect((await diag(page)).arrows).toBe(8);

    await page.keyboard.press('KeyJ');
    await expect.poll(() => diag(page).then((d) => d.arrows)).toBe(7);

    // Walk to the fire, carrying wood for both feeding and arrow crafting.
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.giveWood(2));
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(450);
    await page.keyboard.up('KeyW');
    await expect.poll(() => diag(page).then((d) => d.arrows)).toBe(8);

    // Out of arrows: weak melee still damages an infected.
    await page.evaluate(() => {
      const hooks = window.__THREE_GAME_TEST_HOOKS__;
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      if (!d) return;
      hooks?.setArrows(0);
      hooks?.spawnEnemy(
        'shambler',
        d.player.position.x + d.player.facing.x * 1.8,
        d.player.position.z + d.player.facing.y * 1.8,
      );
    });
    const before = await diag(page);
    const hpBefore = before.infected.enemies.find((e) => e.kind === 'shambler')?.hp ?? 0;
    await page.keyboard.press('KeyJ');
    await page.waitForTimeout(300);
    const after = await diag(page);
    const hpAfter = after.infected.enemies.find((e) => e.kind === 'shambler')?.hp ?? 0;
    expect(hpAfter).toBeLessThan(hpBefore);
  });

  test('5. victory requires killing the night-3 boss', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome');
    await freshPage(page);
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('boss'));
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setPhaseTimer(0));
    await page.waitForTimeout(400);
    const held = await diag(page);
    expect(held.phase).toBe('night');
    expect(held.infected.boss).toBe(true);
    expect(held.screen).toBe('none');

    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.damageBoss(2000));
    await expect.poll(() => diag(page).then((d) => d.phase)).toBe('dawn');
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setPhaseTimer(0.05));
    await expect(page.locator('#screen-night-summary')).toHaveClass(/active/);
    await page.locator('#summary-continue').click();
    await expect(page.locator('#screen-victory')).toHaveClass(/active/);
  });
});
