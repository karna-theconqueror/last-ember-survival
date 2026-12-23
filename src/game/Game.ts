import * as THREE from 'three';
import { InputController } from '../core/InputController';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { Infected } from '../entities/Infected';
import { Player, type CircleObstacle } from '../entities/Player';
import { ResourceNode } from '../entities/Resource';
import { AudioSystem } from '../systems/AudioSystem';
import { Campfire } from '../systems/Campfire';
import { CameraRig } from '../systems/CameraRig';
import { DebugTools, type DebugTuning } from '../systems/DebugTools';
import { Hud } from '../systems/Hud';
import { VfxSystem } from '../systems/VfxSystem';
import { World } from '../systems/World';
import { createSeededRandom } from '../utils/random';
import { CONFIG, type InfectedKind } from './config';
import type { DeathCause, GameDiagnostics, GamePhase } from './types';

const MAX_INFECTED = CONFIG.infected.maxActive;
const WOOD_COUNT = CONFIG.resource.maxWoodOnGround;
const BERRY_COUNT = CONFIG.resource.maxBushes;
const BEST_SCORE_KEY = 'last-ember-best-score';


export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 120);
  private readonly input: InputController;
  private readonly world: World;
  private readonly campfire = new Campfire();
  private readonly player = new Player();
  private readonly vfx: VfxSystem;
  private readonly audio = new AudioSystem();
  private readonly hud: Hud;
  private readonly cameraRig = new CameraRig(this.camera);
  private readonly infected: Infected[] = [];
  private readonly resources: ResourceNode[] = [];
  private readonly aim = new THREE.Vector2(0, 1);
  private readonly obstacles: CircleObstacle[] = [];
  private readonly tuning: DebugTuning = { cameraLag: 0.16, exposure: 1.08, maxDpr: 2 };
  private readonly debugTools: DebugTools;
  private readonly loop = new Loop(
    (delta, elapsed) => this.update(delta, elapsed),
    () => this.render(),
  );

  private phase: GamePhase = 'menu';
  private day = 1;
  private phaseTimer = CONFIG.dayDuration;
  private phaseDuration = CONFIG.dayDuration;
  private nightFactor = 0;
  private elapsed = 0;
  private visualTime = 0;
  private frame = 0;
  private score = 0;
  private kills = 0;
  private bestScore = 0;
  private paused = false;
  private endless = false;
  private spawnedThisNight = 0;
  private nightQuota = 0;
  private waveSpawnTimer = 0;
  private dayStragglerTimer = 12;
  private dayStragglers = 0;
  private feedTimer = 0;
  private deathCause: DeathCause = 'cold';
  private restartConfirmTimer = 0;
  private starvationTickTimer = 0;
  private coldTickTimer = 0;
  private rng = createSeededRandom(1);
  private pausedForScreenshot = false;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMappingExposure = this.tuning.exposure;
    this.bestScore = this.readBestScore();

    const stick = this.getElement('#touch-stick');
    const knob = this.getElement('#touch-knob');
    const attackButton = this.getElement('#attack-button');
    const dashButton = this.getElement('#dash-button');
    const eatButton = this.getElement('#eat-button');
    const sprintButton = this.getElement('#sprint-button');
    const restartButton = this.getElement('#restart-button');
    this.input = new InputController(
      canvas, stick, knob, attackButton, dashButton, eatButton, sprintButton, restartButton,
    );

    this.world = new World(this.scene, this.rng);
    this.obstacles.push(...this.world.obstacles, { x: 0, z: 0, radius: CONFIG.fire.solidRadius });
    this.vfx = new VfxSystem(this.scene);
    this.scene.add(this.campfire.group);
    this.scene.add(this.player.group);

    for (let i = 0; i < MAX_INFECTED; i += 1) {
      const enemy = new Infected('shambler', i * 1.7);
      this.infected.push(enemy);
      this.scene.add(enemy.group);
    }
    this.createResources();

    this.hud = new Hud({
      onPrimary: () => this.handlePrimaryButton(),
      onSecondary: () => this.continueEndless(),
      onMute: () => {
        this.hud.setMuted(this.audio.toggleMute());
        if (!this.audio.isMuted) this.hud.setVolume(this.audio.currentVolume);
      },
      onVolume: (volume) => this.audio.setVolume(volume),
      onPause: () => this.togglePause(),
    });

    this.debugTools = new DebugTools(this.tuning, () => {
      this.renderer.toneMappingExposure = this.tuning.exposure;
      resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    });

    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);

    this.resetRun(false);
    this.phase = 'menu';
    this.hud.setOverlay('menu');
    this.hud.setVolume(this.audio.currentVolume);
    this.hud.setMuted(this.audio.isMuted);
    this.audio.setQuiet(true);
    this.cameraRig.snapTo(this.player.group.position);
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    this.installTestHooks();
    this.publishDiagnostics();
  }

  start(): void {
    this.loop.start();
  }

  private readonly onWindowBlur = () => {
    if (this.isPlayablePhase() && !this.paused) this.togglePause();
  };

  private readonly onVisibilityChange = () => {
    if (document.hidden) this.onWindowBlur();
  };

  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    this.showWebglError('The graphics context was lost. Wait for recovery or reload the page.');
  };

  private readonly onContextRestored = () => {
    document.getElementById('webgl-error')?.classList.add('hidden');
  };

  private showWebglError(message: string): void {
    const panel = document.getElementById('webgl-error');
    const text = document.getElementById('webgl-error-message');
    if (text) text.textContent = message;
    panel?.classList.remove('hidden');
  }

  dispose(): void {
    this.loop.stop();
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.input.dispose();
    this.audio.dispose();
    this.debugTools.dispose();
    this.world.dispose();
    this.campfire.dispose();
    this.player.dispose();
    this.vfx.dispose();
    for (const enemy of this.infected) enemy.dispose();
    for (const node of this.resources) node.dispose();
    this.renderer.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
    window.__THREE_GAME_TEST_HOOKS__ = undefined;
  }

  private update(delta: number, elapsed: number): void {
    this.frame += 1;
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    this.visualTime = elapsed;
    this.input.tick(delta);

    const playable = this.isPlayablePhase();
    if (this.input.consume('pause')) {
      if (this.paused || playable) this.togglePause();
    }
    this.restartConfirmTimer = Math.max(0, this.restartConfirmTimer - delta);
    if (this.input.consume('restart') && this.phase !== 'menu') {
      this.requestRestart();
    }

    if (this.pausedForScreenshot) {
      this.publishDiagnostics();
      return;
    }

    const active = playable && !this.paused;
    if (!active) {
      // Flames keep flickering on menus/overlays without consuming fuel.
      if (this.player.dead) this.player.update(delta, this.visualTime, this.input, this.aim, this.obstacles);
      this.campfire.update(delta * 0.35, this.visualTime, false, false);
      this.vfx.update(delta);
      this.publishDiagnostics();
      return;
    }

    this.elapsed += delta;
    this.phaseTimer -= delta;

    this.updatePhase();
    this.updatePlayer(delta);
    this.updateCampfire(delta);
    this.updateResources(delta);
    this.updateInfected(delta);
    this.updateLighting(delta);
    this.vfx.update(delta);
    this.cameraRig.update(delta, this.player.group.position, this.tuning.cameraLag, this.reducedMotion);
    const occluderTargets = [this.player.group.position];
    for (const enemy of this.infected) if (enemy.alive) occluderTargets.push(enemy.group.position);
    this.world.updateOcclusion(this.camera, occluderTargets, delta);
    this.audio.update(delta, this.nightFactor, this.campfire.burning);
    this.hud.update(this.buildHudState());
    this.publishDiagnostics();
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private isPlayablePhase(): boolean {
    return this.phase === 'day' || this.phase === 'night' || this.phase === 'dawn';
  }

  private updatePhase(): void {
    if (this.phaseTimer > 0) return;
    if (this.phase === 'day') {
      this.startNight();
    } else if (this.phase === 'night') {
      this.startDawn();
    } else if (this.phase === 'dawn') {
      if (!this.endless && this.day >= CONFIG.victoryNights) {
        this.phase = 'victory';
        this.score += 250;
        this.saveBestScore();
        this.hud.update(this.buildHudState());
        this.audio.setQuiet(true);
        this.audio.phaseChange(false);
        this.hud.setOverlay('victory', this.statSummary());
      } else {
        this.day += 1;
        this.startDay();
      }
    }
  }

  private startDay(): void {
    this.phase = 'day';
    this.phaseDuration = CONFIG.dayDuration;
    this.phaseTimer = CONFIG.dayDuration;
    this.dayStragglerTimer = 13;
    this.dayStragglers = 0;
    this.audio.phaseChange(false);
    this.vfx.ring(0, 0, '#f5b24c', 1, 6, 0.65);
  }

  private startNight(): void {
    this.phase = 'night';
    this.phaseDuration = CONFIG.nightDuration;
    this.phaseTimer = CONFIG.nightDuration;
    this.nightQuota = 4 + this.day * 3;
    this.spawnedThisNight = 0;
    this.waveSpawnTimer = 0.8;
    this.audio.phaseChange(true);
    this.hud.flashStatus('#e25249');
    this.vfx.ring(0, 0, '#ff6a3d', 1, 5.5, 0.55);
  }

  private startDawn(): void {
    this.phase = 'dawn';
    this.phaseDuration = CONFIG.dawnBurnDuration;
    this.phaseTimer = CONFIG.dawnBurnDuration;
    this.score += 100;
    for (const enemy of this.infected) {
      if (enemy.alive) enemy.dawnBurning = true;
    }
    this.audio.phaseChange(false);
    this.hud.flashStatus('#f5b24c');
  }

  private updatePlayer(delta: number): void {
    this.input.readMovement(this.moveVector);
    this.input.readAim(this.player.group.position, this.camera, this.moveVector, this.aim);
    this.player.update(delta, this.visualTime, this.input, this.aim, this.obstacles);

    if (this.input.consume('dash') && this.player.tryDash(this.moveVector)) {
      this.audio.dash();
      this.vfx.ring(this.player.group.position.x, this.player.group.position.z, '#8cd8c2', 0.4, 1.9, 0.25);
    }

    if (this.input.consume('eat') && this.player.eat()) {
      this.audio.eat();
      this.vfx.burst(this.player.group.position.x, 1.1, this.player.group.position.z, '#e96b70', 6, 2);
      this.hud.flashStatus('#78b86d');
    }

    if (this.input.consume('attack')) {
      this.player.tryAttack();
    }
    if (this.player.consumeSwingStrike()) {
      this.performAttack();
    }

    this.player.hunger = Math.max(0, this.player.hunger - CONFIG.player.hungerDrain * delta);
    this.starvationTickTimer = Math.max(0, this.starvationTickTimer - delta);
    if (this.player.hunger <= 0) {
      this.player.health = Math.max(0, this.player.health - CONFIG.player.starvationDamage * delta);
      if (this.starvationTickTimer <= 0) {
        this.starvationTickTimer = 0.65;
        this.audio.starvation();
        this.hud.flashDamage(0.3);
        this.hud.pulseHunger();
      }
      if (this.player.health <= 0) {
        this.triggerGameOver('starvation');
        return;
      }
    }

    this.coldTickTimer = Math.max(0, this.coldTickTimer - delta);
    if (this.phase === 'night' && !this.campfire.burning) {
      this.player.health = Math.max(0, this.player.health - CONFIG.fire.coldDamage * delta);
      if (this.coldTickTimer <= 0) {
        this.coldTickTimer = 0.8;
        this.audio.cold();
        this.hud.flashDamage(0.28);
      }
      if (this.player.health <= 0) {
        this.triggerGameOver('cold');
      }
    }
  }

  private readonly moveVector = new THREE.Vector2();

  private performAttack(): void {
    this.audio.swing();
    const pos = this.player.group.position;
    const arcX = pos.x + this.player.facing.x * 1.4;
    const arcZ = pos.z + this.player.facing.y * 1.4;
    this.vfx.ring(arcX, arcZ, '#ffe1a6', 0.5, 2.3, 0.22);

    let hits = 0;
    let killedThisSwing = 0;
    for (const enemy of this.infected) {
      if (!enemy.alive) continue;
      const dx = enemy.group.position.x - pos.x;
      const dz = enemy.group.position.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > CONFIG.attack.range + enemy.radius) continue;
      const dot = (dx * this.player.facing.x + dz * this.player.facing.y) / Math.max(0.001, dist);
      if (dot < Math.cos(CONFIG.attack.halfAngle)) continue;

      hits += 1;
      const killed = enemy.takeDamage(
        CONFIG.attack.damage,
        dx,
        dz,
        CONFIG.attack.knockback,
      );
      this.vfx.burst(enemy.group.position.x, 0.9, enemy.group.position.z, killed ? '#ffb347' : '#fff0d0', killed ? 12 : 6, 4);
      if (killed) {
        killedThisSwing += 1;
        this.kills += 1;
        this.score += enemy.score;
      }
    }
    if (hits > 0) {
      this.audio.hit(killedThisSwing > 0);
      this.cameraRig.shake(hits > 1 ? 0.28 : 0.16);
      this.hud.flashStatus('#ffe1a6');
    }
  }

  private updateCampfire(delta: number): void {
    const fire = this.campfire;
    fire.update(delta, this.visualTime, this.phase === 'night');

    this.feedTimer = Math.max(0, this.feedTimer - delta);
    const dist = Math.hypot(this.player.group.position.x, this.player.group.position.z);
    if (
      dist <= CONFIG.fire.feedRadius &&
      this.player.wood > 0 &&
      fire.fuel < CONFIG.fire.fuelMax - 1 &&
      this.feedTimer <= 0
    ) {
      this.player.wood -= 1;
      fire.addFuel(CONFIG.fire.woodFuel);
      this.feedTimer = CONFIG.fire.feedInterval;
      this.audio.refuel();
      this.vfx.ring(0, 0, '#ff9b45', 0.8, 3.2, 0.35);
      this.vfx.burst(0, 0.7, 0, '#ffc46b', 8, 3);
    }
  }

  private updateResources(delta: number): void {
    const allowRespawn = this.phase === 'day' || this.phase === 'dawn';
    const pos = this.player.group.position;
    for (const node of this.resources) {
      node.update(delta, this.visualTime, allowRespawn, (respawned) => this.relocateResource(respawned));
      if (!node.active) continue;
      const dx = pos.x - node.group.position.x;
      const dz = pos.z - node.group.position.z;
      if (dx * dx + dz * dz > CONFIG.resource.pickupRadius ** 2) continue;

      const isWood = node.kind === 'wood';
      if (isWood && this.player.wood >= CONFIG.resource.woodCarryLimit) {
        this.hud.showToast(`Wood sack full (${CONFIG.resource.woodCarryLimit})`, '#e0b06a');
        continue;
      }
      node.collect();
      if (isWood) this.player.wood += node.amount;
      else this.player.berries += node.amount;
      this.score += isWood ? 2 : 3;
      this.audio.pickup(isWood);
      this.player.triggerPickupAnim();
      this.vfx.burst(node.group.position.x, 0.5, node.group.position.z, isWood ? '#e0b06a' : '#e96b70', 7, 2.8);
      this.hud.flashStatus(isWood ? '#e0b06a' : '#e96b70');
    }
  }

  private relocateResource(node: ResourceNode): void {
    const pos = this.player.group.position;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const angle = this.rng() * Math.PI * 2;
      const radius = 3.5 + this.rng() * (CONFIG.arenaRadius - 5);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (Math.hypot(x - pos.x, z - pos.z) < CONFIG.resource.respawnMinPlayerDistance) continue;
      if (this.obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 1.2)) continue;
      if (
        this.resources.some(
          (other) => other !== node && other.active && Math.hypot(x - other.group.position.x, z - other.group.position.z) < CONFIG.resource.respawnMinResourceDistance,
        )
      ) continue;
      node.relocate(x, z);
      return;
    }
  }

  private updateInfected(delta: number): void {
    this.updateSpawning(delta);
    const playerPos = this.player.group.position;
    const fireProtects = this.campfire.burning && this.campfire.fuel >= CONFIG.fire.minFuelForLight;

    for (const enemy of this.infected) {
      if (!enemy.group.visible && !enemy.alive) continue;

      const distToFire = Math.hypot(enemy.group.position.x, enemy.group.position.z);
      const burnedByFire = fireProtects && distToFire <= CONFIG.fire.burnRadius;
      enemy.update(delta, this.visualTime, playerPos, this.obstacles, burnedByFire);

      if (enemy.consumeWindupStarted()) {
        this.vfx.ring(enemy.group.position.x, enemy.group.position.z, '#ff4d3d', 0.3, 1.5, CONFIG.infected.windupDuration);
      }
      if (enemy.alive && burnedByFire) {
        const killed = enemy.takeDamage(CONFIG.fire.burnDamage * delta, 0, 0, 0);
        if (killed) this.onEnemyKilled(enemy, '#ff9b45');
      }
      // Dawn burns enemies away without awarding kills or score.
      if (enemy.alive && enemy.dawnBurning) {
        enemy.takeDamage(65 * delta, 0, 0, 0);
      }
      if (enemy.alive && enemy.consumeAttackReady()) {
        if (this.player.takeDamage(enemy.damage)) {
          this.audio.hurt();
          this.hud.flashDamage(Math.min(1, 0.45 + enemy.damage / 30));
          this.cameraRig.shake(0.36);
          this.vfx.burst(playerPos.x, 1, playerPos.z, '#e25249', 8, 3);
          if (this.player.health <= 0) this.triggerGameOver('infected');
        }
      }
    }

    this.separateInfected();
    this.resolvePlayerInfectedOverlap();
  }

  private resolvePlayerInfectedOverlap(): void {
    const playerPos = this.player.group.position;
    for (const enemy of this.infected) {
      if (!enemy.alive) continue;
      const dx = playerPos.x - enemy.group.position.x;
      const dz = playerPos.z - enemy.group.position.z;
      const minDist = CONFIG.player.radius + enemy.radius + 0.15;
      const d2 = dx * dx + dz * dz;
      if (d2 >= minDist * minDist || d2 < 0.00001) continue;
      const d = Math.sqrt(d2);
      const push = minDist - d;
      playerPos.x += (dx / d) * push;
      playerPos.z += (dz / d) * push;
    }
  }

  private separateInfected(): void {
    const padding = CONFIG.infected.separationPadding;
    const strength = CONFIG.infected.separationStrength;
    for (let i = 0; i < this.infected.length; i += 1) {
      const a = this.infected[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.infected.length; j += 1) {
        const b = this.infected[j];
        if (!b.alive) continue;
        const dx = b.group.position.x - a.group.position.x;
        const dz = b.group.position.z - a.group.position.z;
        const minDist = a.radius + b.radius + padding;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minDist * minDist || d2 < 0.00001) continue;
        const d = Math.sqrt(d2);
        const push = Math.min(minDist - d, strength * 0.016) * 0.5;
        const nx = (dx / d) * push;
        const nz = (dz / d) * push;
        a.group.position.x -= nx;
        a.group.position.z -= nz;
        b.group.position.x += nx;
        b.group.position.z += nz;
      }
    }
  }

  private onEnemyKilled(enemy: Infected, color: string): void {
    this.kills += 1;
    this.score += enemy.score;
    this.vfx.burst(enemy.group.position.x, 0.8, enemy.group.position.z, color, 10, 3.5);
  }

  private updateSpawning(delta: number): void {
    if (this.phase === 'day') {
      this.dayStragglerTimer -= delta;
      const cap = Math.min(2, this.day);
      if (this.dayStragglerTimer <= 0 && this.dayStragglers < cap && this.countAlive() < 4) {
        this.dayStragglerTimer = 14;
        this.dayStragglers += 1;
        const spot = this.randomEdgePosition();
        if (spot) this.spawnEnemy('shambler', spot.x, spot.z);
      }
      return;
    }
    if (this.phase !== 'night') return;

    this.waveSpawnTimer -= delta;
    const interval = Math.max(0.65, 2.05 - this.day * 0.2);
    if (
      this.waveSpawnTimer <= 0 &&
      this.spawnedThisNight < this.nightQuota &&
      this.countAlive() < MAX_INFECTED
    ) {
      this.waveSpawnTimer = interval;
      this.spawnedThisNight += 1;
      const spot = this.randomEdgePosition();
      if (spot) this.spawnEnemy(this.pickEnemyKind(), spot.x, spot.z);
    }
  }

  private pickEnemyKind(): InfectedKind {
    const roll = this.rng();
    if (this.day === 1) return roll < 0.22 ? 'runner' : 'shambler';
    if (this.day === 2) return roll < 0.12 ? 'brute' : roll < 0.48 ? 'runner' : 'shambler';
    return roll < 0.22 ? 'brute' : roll < 0.58 ? 'runner' : 'shambler';
  }

  private randomEdgePosition(): { x: number; z: number } | null {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const angle = this.rng() * Math.PI * 2;
      const radius = CONFIG.arenaRadius - 1.5 - this.rng() * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (Math.hypot(x - this.player.group.position.x, z - this.player.group.position.z) > 7) {
        return { x, z };
      }
    }
    return null;
  }

  private enemyScaling(): { hp: number; speed: number; damage: number } {
    const extra = Math.max(0, this.day - CONFIG.victoryNights);
    return {
      hp: 1 + extra * CONFIG.infected.endlessHpPerDay,
      speed: 1 + Math.min(extra * CONFIG.infected.endlessSpeedPerDay, CONFIG.infected.endlessMaxSpeedBonus),
      damage: 1 + extra * CONFIG.infected.endlessDamagePerDay,
    };
  }

  private spawnEnemy(kind: InfectedKind, x: number, z: number): void {
    const slot = this.infected.find((enemy) => !enemy.group.visible);
    if (!slot) return;
    const index = this.infected.indexOf(slot);
    const scaling = this.enemyScaling();
    // Pool meshes are keyed by kind so each archetype keeps its silhouette.
    if (slot.kind !== kind) {
      this.scene.remove(slot.group);
      slot.dispose();
      const replacement = new Infected(kind, index * 1.7);
      this.infected[index] = replacement;
      this.scene.add(replacement.group);
      replacement.spawn(x, z, scaling);
    } else {
      slot.spawn(x, z, scaling);
    }
    this.vfx.ring(x, z, '#b83c3c', 0.3, 1.4, 0.35);
  }

  private countAlive(): number {
    let count = 0;
    for (const enemy of this.infected) if (enemy.alive) count += 1;
    return count;
  }

  private nearestInfectedPosition(): { x: number; z: number } | null {
    let nearest: { x: number; z: number } | null = null;
    let bestD2 = Infinity;
    const pos = this.player.group.position;
    for (const enemy of this.infected) {
      if (!enemy.alive) continue;
      const dx = enemy.group.position.x - pos.x;
      const dz = enemy.group.position.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearest = { x: enemy.group.position.x, z: enemy.group.position.z };
      }
    }
    return nearest;
  }

  private updateLighting(delta: number): void {
    const target = this.phase === 'night' ? 1 : this.phase === 'dawn' ? 0.25 : 0;
    const rate = this.phase === 'dawn' ? 1.4 : 0.55;
    this.nightFactor += (target - this.nightFactor) * (1 - Math.exp(-rate * delta));
    this.world.setNightFactor(this.nightFactor);
  }

  private createResources(): void {
    for (let i = 0; i < WOOD_COUNT; i += 1) {
      const spot = this.resourceSpot(i, WOOD_COUNT, 3.8 + (i % 3) * 3.6);
      const node = new ResourceNode('wood', spot.x, spot.z, i * 1.31);
      this.resources.push(node);
      this.scene.add(node.group);
    }
    for (let i = 0; i < BERRY_COUNT; i += 1) {
      const spot = this.resourceSpot(i + 0.5, BERRY_COUNT, 5.5 + (i % 2) * 4.2);
      const node = new ResourceNode('berries', spot.x, spot.z, i * 1.77 + 0.4);
      this.resources.push(node);
      this.scene.add(node.group);
    }
  }

  private resourceSpot(index: number, total: number, radius: number): { x: number; z: number } {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const angle = ((index + attempt * 0.37) / total) * Math.PI * 2 + this.rng() * 0.35;
      const r = radius + (this.rng() - 0.5) * 2.4;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (Math.hypot(x, z) < 3.1) continue;
      if (this.world.obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 1.2)) continue;
      return { x, z };
    }
    const angle = (index / total) * Math.PI * 2;
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  }

  private resetRun(beginPlay: boolean): void {
    this.day = 1;
    this.score = 0;
    this.kills = 0;
    this.elapsed = 0;
    this.endless = false;
    this.paused = false;
    this.nightFactor = 0;
    this.feedTimer = 0;
    this.restartConfirmTimer = 0;
    this.starvationTickTimer = 0;
    this.coldTickTimer = 0;
    this.deathCause = 'cold';
    this.player.reset();
    this.campfire.reset();
    this.vfx.clear();
    for (const enemy of this.infected) {
      enemy.group.visible = false;
      enemy.alive = false;
      enemy.dying = false;
      enemy.dawnBurning = false;
    }
    for (const node of this.resources) {
      node.active = true;
      node.group.visible = true;
      node.respawnTimer = 0;
    }
    this.world.setNightFactor(0);
    this.cameraRig.snapTo(this.player.group.position);
    this.input.clearActions();
    this.audio.setQuiet(!beginPlay);
    this.startDay();
    if (beginPlay) {
      this.phase = 'day';
      this.hud.setOverlay('none');
    } else {
      this.phase = 'menu';
      this.hud.setOverlay('menu');
    }
    this.hud.update(this.buildHudState());
  }

  private handlePrimaryButton(): void {
    if (this.phase === 'victory') {
      this.resetRun(true);
      return;
    }
    if (this.phase === 'game-over') {
      this.resetRun(true);
      return;
    }
    if (this.paused) {
      this.togglePause();
      return;
    }
    if (this.phase === 'menu') {
      this.resetRun(true);
    }
  }

  private continueEndless(): void {
    this.audio.setQuiet(false);
    this.endless = true;
    this.day += 1;
    this.startDay();
    this.hud.setOverlay('none');
  }

  private togglePause(): void {
    this.paused = !this.paused;
    this.hud.setOverlay(this.paused ? 'paused' : 'none');
    this.audio.setQuiet(this.paused);
    this.input.clearActions();
  }

  private requestRestart(): void {
    if (this.restartConfirmTimer > 0) {
      this.saveBestScore();
      this.resetRun(true);
      return;
    }
    this.restartConfirmTimer = CONFIG.player.restartConfirmWindow;
    this.hud.showToast('Press R again to restart', '#e25249');
  }

  private triggerGameOver(cause: DeathCause = 'cold'): void {
    if (this.phase === 'game-over') return;
    this.phase = 'game-over';
    this.deathCause = cause;
    this.paused = false;
    this.player.kill();
    this.saveBestScore();
    this.audio.setQuiet(true);
    this.audio.gameOver();
    this.hud.setOverlay('game-over', this.statSummary(), cause);
  }

  private statSummary(): { days: number; kills: number; score: number; best: number } {
    const survived = this.phase === 'victory' ? this.day : Math.max(0, this.day - 1);
    return { days: survived, kills: this.kills, score: this.score, best: this.bestScore };
  }

  private buildHudState() {
    return {
      phase: this.phase,
      day: this.day,
      phaseRemaining: this.phaseTimer,
      phaseDuration: this.phaseDuration,
      score: this.score,
      kills: this.kills,
      best: Math.max(this.bestScore, this.score),
      health: this.player.health,
      hunger: this.player.hunger,
      stamina: this.player.stamina,
      fuel: this.campfire.fuel,
      wood: this.player.wood,
      berries: this.player.berries,
      infectedActive: this.countAlive(),
      endless: this.endless,
    };
  }

  private publishDiagnostics(): void {
    if (!import.meta.env.DEV) return;
    const info = this.renderer.info;
    const dpr = Math.min(window.devicePixelRatio || 1, this.tuning.maxDpr);
    const diagnostics: GameDiagnostics = {
      frame: this.frame,
      elapsed: this.elapsed,
      score: this.score,
      bestScore: Math.max(this.bestScore, this.score),
      complete: this.phase === 'victory' || this.phase === 'game-over',
      phase: this.phase,
      day: this.day,
      phaseRemaining: this.phaseTimer,
      paused: this.paused,
      deathCause: this.phase === 'game-over' ? this.deathCause : null,
      player: {
        position: {
          x: this.player.group.position.x,
          y: this.player.group.position.y,
          z: this.player.group.position.z,
        },
        speed: this.player.velocity.length(),
        health: this.player.health,
        hunger: this.player.hunger,
        stamina: this.player.stamina,
        wood: this.player.wood,
        berries: this.player.berries,
        exhausted: this.player.exhausted,
        attackCooldown: this.player.attackCooldown,
        swingTimer: this.player.swingTimer,
        swingHitPending: this.player.swingHitPending,
      },
      fire: { fuel: this.campfire.fuel, burning: this.campfire.burning },
      infected: {
        active: this.countAlive(),
        kills: this.kills,
        nearest: this.nearestInfectedPosition(),
      },
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr,
      },
    };
    window.__THREE_GAME_DIAGNOSTICS__ = diagnostics;
  }

  private installTestHooks(): void {
    if (!import.meta.env.DEV) return;
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.rng = createSeededRandom(value);
        this.resetRun(true);
      },
      setState: (name: string) => {
        if (name === 'active-play') this.resetRun(true);
        else if (name === 'night') {
          this.resetRun(true);
          this.startNight();
        } else if (name === 'dawn') {
          this.resetRun(true);
          this.startDawn();
        } else if (name === 'game-over') this.triggerGameOver();
        else if (name === 'victory') {
          this.resetRun(true);
          this.day = CONFIG.victoryNights;
          this.phase = 'victory';
          this.score += 250;
          this.saveBestScore();
          this.hud.update(this.buildHudState());
          this.hud.setOverlay('victory', this.statSummary());
        } else console.warn(`Unknown test state: ${name}`);
      },
      setPausedForScreenshot: (paused: boolean) => {
        this.pausedForScreenshot = paused;
      },
      setReducedMotion: (enabled: boolean) => {
        this.reducedMotion = enabled;
      },
      hideDebugUi: (hidden: boolean) => {
        this.debugTools.setHidden(hidden);
      },
    };
  }

  private readBestScore(): number {
    try {
      return Number(localStorage.getItem(BEST_SCORE_KEY) ?? '0') || 0;
    } catch {
      return 0;
    }
  }

  private saveBestScore(): void {
    if (this.score <= this.bestScore) return;
    this.bestScore = this.score;
    try {
      localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
    } catch {
      // Storage may be unavailable in private browsing.
    }
  }

  private getElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing element: ${selector}`);
    return element;
  }
}
