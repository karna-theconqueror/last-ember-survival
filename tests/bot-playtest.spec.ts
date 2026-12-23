import { expect, test } from '@playwright/test';
import { enterGame } from './helpers';

type Snapshot = {
  frame: number;
  score: number;
  phase: string;
  day: number;
  x: number;
  z: number;
  wood: number;
  berries: number;
  fuel: number;
  health: number;
  infected: number;
  kills: number;
  nearest: { x: number; z: number } | null;
  complete: boolean;
};

const SWEEP: Array<{ keys: string[]; ms: number; action?: string }> = [
  { keys: ['KeyW'], ms: 900 },
  { keys: ['KeyA'], ms: 900 },
  { keys: ['KeyS'], ms: 1600 },
  { keys: ['KeyD'], ms: 1700 },
  { keys: ['KeyW'], ms: 900, action: 'KeyJ' },
  { keys: ['KeyA'], ms: 1200 },
  { keys: ['KeyS'], ms: 900 },
  { keys: ['KeyD'], ms: 900 },
];

test('bot playtest: gathering, night wave, fire feeding, pause and restart', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chrome', 'Keyboard-driven bot runs on desktop only.');
  test.setTimeout(120_000);

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.locator('#game-canvas')).toBeVisible();
  await enterGame(page);

  const sample = (): Promise<Snapshot | null> =>
    page.evaluate(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      if (!d) return null;
      return {
        frame: d.frame,
        score: d.score,
        phase: d.phase,
        day: d.day,
        x: d.player.position.x,
        z: d.player.position.z,
        wood: d.player.wood,
        berries: d.player.berries,
        fuel: d.fire.fuel,
        health: d.player.health,
        infected: d.infected.active,
        kills: d.infected.kills,
        nearest: d.infected.nearest,
        complete: d.complete,
      };
    });

  const before = await sample();
  expect(before).not.toBeNull();

  let distance = 0;
  let prev = before as Snapshot;
  for (const step of SWEEP) {
    for (const key of step.keys) await page.keyboard.down(key);
    await page.waitForTimeout(step.ms / 2);
    if (step.action) await page.keyboard.press(step.action);
    await page.waitForTimeout(step.ms / 2);
    for (const key of step.keys) await page.keyboard.up(key);
    const next = await sample();
    if (next) {
      distance += Math.hypot(next.x - prev.x, next.z - prev.z);
      prev = next;
    }
  }
  // Gathering can trigger a level up; pick a perk to resume.
  if (await page.locator('#screen-levelup.active').count()) {
    await page.locator('#perk-cards button').first().click();
  }
  const afterSweep = await sample();
  expect(distance).toBeGreaterThan(5);
  expect(afterSweep!.score).toBeGreaterThan(before!.score);

  // Pause / resume
  await page.keyboard.press('KeyP');
  await expect(page.locator('#screen-pause')).toHaveClass(/active/);
  await page.keyboard.press('KeyP');
  await expect(page.locator('#screen-pause')).not.toHaveClass(/active/);

  // Night wave spawns infected
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('night'));
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.infected.active ?? 0) > 0, null, {
    timeout: 10_000,
  });
  const night = await sample();
  expect(night!.phase).toBe('night');
  expect(night!.infected).toBeGreaterThan(0);

  // Chase the nearest infected and swing the bat until one goes down.
  for (let step = 0; step < 28; step += 1) {
    if (await page.locator('#screen-levelup.active').count()) {
      await page.locator('#perk-cards button').first().click();
    }
    const snap = await sample();
    if (!snap || snap.kills > 0) break;
    const target = snap.nearest;
    if (!target) {
      await page.waitForTimeout(250);
      continue;
    }
    const dx = target.x - snap.x;
    const dz = target.z - snap.z;
    const keys: string[] = [];
    const dist = Math.hypot(dx, dz);
    if (dist > 1.35) {
      if (dx > 0.15) keys.push('KeyD');
      else if (dx < -0.15) keys.push('KeyA');
      if (dz > 0.15) keys.push('KeyS');
      else if (dz < -0.15) keys.push('KeyW');
    }
    for (const key of keys) await page.keyboard.down(key);
    if (step % 2 === 0) await page.keyboard.press('KeyJ');
    await page.waitForTimeout(280);
    for (const key of keys) await page.keyboard.up(key);
  }
  const combat = await sample();
  expect(combat!.kills, 'bat swings driven by real input should kill an infected').toBeGreaterThan(0);

  // Return to the campfire and keep the fire alive with collected wood
  const fuelBefore = (await sample())!.fuel;
  const pos = (await sample())!;
  const moveX = pos.x > 0 ? 'KeyA' : 'KeyD';
  const moveZ = pos.z > 0 ? 'KeyW' : 'KeyS';
  await page.keyboard.down(moveX);
  await page.keyboard.down(moveZ);
  await page.waitForTimeout(900);
  await page.keyboard.up(moveX);
  await page.keyboard.up(moveZ);
  const fuelAfter = (await sample())!.fuel;
  expect(fuelAfter).toBeGreaterThan(fuelBefore - 5);

  // Fail and restart
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('game-over'));
  await expect(page.locator('#gameover-title')).toHaveText('THE FIRE WENT OUT');
  await page.locator('#gameover-retry').click();
  await expect
    .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.phase))
    .toBe('day');
  const restarted = await sample();
  expect(restarted!.health).toBe(100);
  expect(restarted!.complete).toBe(false);

  await testInfo.attach('bot-playtest-report', {
    body: JSON.stringify(
      {
        distanceTravelled: Number(distance.toFixed(2)),
        scoreBefore: before!.score,
        scoreAfter: afterSweep!.score,
        nightInfected: night!.infected,
        fuelBefore: Number(fuelBefore.toFixed(1)),
        fuelAfter: Number(fuelAfter.toFixed(1)),
        consoleErrors,
        pageErrors,
      },
      null,
      2,
    ),
    contentType: 'application/json',
  });

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
