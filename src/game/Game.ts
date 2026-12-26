import * as THREE from 'three';
import { CharacterAssets } from '../assets/CharacterAssets';
import { EnvironmentAssets } from '../assets/EnvironmentAssets';
import { InputController } from '../core/InputController';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { Infected } from '../entities/Infected';
import { Player, type CircleObstacle } from '../entities/Player';
import { ResourceNode, applyResourceTextures } from '../entities/Resource';
import { Wildlife } from '../entities/Wildlife';
import { RenderPipeline } from '../systems/RenderPipeline';
import { AudioSystem } from '../systems/AudioSystem';
import { Campfire } from '../systems/Campfire';
import { CameraRig } from '../systems/CameraRig';
import { DebugTools, type DebugTuning } from '../systems/DebugTools';
import { Hud } from '../systems/Hud';
import { ForestMap } from '../systems/ForestMap';
import { Screens } from '../systems/Screens';
import { VfxSystem } from '../systems/VfxSystem';
import { World } from '../systems/World';
import { createSeededRandom } from '../utils/random';
import { CAMERA_ANGLE_IDS, CONFIG, type CameraAngleId, type InfectedKind } from './config';
import {
  CHARACTER_IDS, emptyPerks, drawPerkChoices, loadProgress, saveProgress,
  xpForLevel, characterUnlocked,
  type CharacterId, type PerkId, type PerkStacks, type PersistentState,
} from './progression';
import type { DeathCause, GameDiagnostics, GamePhase } from './types';

const MAX_INFECTED = CONFIG.infected.maxActive;
const WOOD_COUNT = CONFIG.resource.maxWoodOnGround;
const BERRY_COUNT = CONFIG.resource.maxBushes;

type WeaponPickup = {
  group: THREE.Group;
  kind: 'spear' | 'axe' | 'bow';
  collected: boolean;
};

type Arrow = {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  damage: number;
  life: number;
};

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 320);
  private readonly assets = new CharacterAssets();
  private readonly envAssets = new EnvironmentAssets();
  private readonly input: InputController;
  private readonly world: World;
  private readonly campfire = new Campfire();
  private readonly player = new Player();
  private readonly previewPlayer = new Player();
  private readonly vfx: VfxSystem;
  private readonly audio = new AudioSystem();
  private readonly hud: Hud;
  private readonly forestMap = new ForestMap();
  private wildlife: Wildlife | null = null;
  private readonly screens: Screens;
  private readonly pipeline: RenderPipeline;
  private readonly cameraRig = new CameraRig(this.camera);
  private readonly infected: Infected[] = [];
  private readonly resources: ResourceNode[] = [];
  private readonly weaponPickups: WeaponPickup[] = [];
  private readonly arrows: Arrow[] = [];
  private readonly droppedArrows: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private readonly runStartUnlocked = new Set<CharacterId>();
  private readonly arrowGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.8, 5);
  private readonly arrowMat = new THREE.MeshStandardMaterial({ color: '#e8dfc8', roughness: 0.6 });
  private readonly aim = new THREE.Vector2(0, 1);
  private readonly obstacles: CircleObstacle[] = [];
  private readonly tuning: DebugTuning = { cameraLag: 0.16, exposure: 1.08, maxDpr: 2 };
  private readonly debugTools: DebugTools;
  private readonly loop = new Loop(
    (delta, elapsed) => this.update(delta, elapsed),
    () => this.render(),
  );

  private progress: PersistentState = loadProgress();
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
  private level = 1;
  private xp = 0;
  private perks: PerkStacks = emptyPerks();
  private pendingLevelUps = 0;
  private nightKills = 0;
  private nightResources = 0;
  private nightXp = 0;
  private bossKilled = false;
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
  private loadingTimer = 0;
  private introTimer = 0;
  private introCaptionIndex = -1;
  private tutorialActive = false;
  private tutorialStep = 0;
  private tutorialStartDistance = 0;
  private wasBowDrawing = false;
  private bowDrawBlocked = false;
  private bossHoldNotified = false;
  private rng = createSeededRandom(1);
  private pausedForScreenshot = false;
  private reducedMotion = false;
  private screenShake = true;
  private weatherActive = false;
  private actionTimer = 0;
  private inventoryVisible = false;
  private lastSplashTick = -1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMappingExposure = this.tuning.exposure;
    this.pipeline = new RenderPipeline(this.renderer, this.scene, this.camera);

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
    this.wildlife = new Wildlife(this.envAssets, this.world);
    this.obstacles.push(...this.world.obstacles, { x: 0, z: 0, radius: CONFIG.fire.solidRadius });
    this.vfx = new VfxSystem(this.scene);
    this.scene.add(this.campfire.group, this.player.group);
    this.previewPlayer.group.position.set(0, 0, 0);
    this.previewPlayer.group.visible = false;
    this.scene.add(this.previewPlayer.group);

    for (let i = 0; i < MAX_INFECTED; i += 1) {
      const enemy = new Infected('shambler', i * 1.7);
      this.infected.push(enemy);
      this.scene.add(enemy.group);
    }
    void Promise.all([this.assets.load(), this.envAssets.load()]).then(() => {
      this.player.attachAssets(this.assets);
      this.previewPlayer.attachAssets(this.assets);
      for (const enemy of this.infected) enemy.attachAssets(this.assets);
      if (this.envAssets.ready) {
        this.world.applyEnvironment(this.envAssets);
        this.campfire.applyEnvironment(this.envAssets);
        applyResourceTextures(this.envAssets);
        this.world.addFruitTrees();
        this.wildlife?.spawn();
        if (this.wildlife) this.scene.add(this.wildlife.group);
      }
    });
    this.createResources();

    this.hud = new Hud({
      onMute: () => {
        this.hud.setMuted(this.audio.toggleMute());
        if (!this.audio.isMuted) this.hud.setVolume(this.audio.currentVolume);
      },
      onVolume: (volume) => {
        this.audio.setVolume(volume);
        this.progress.volume = volume;
        saveProgress(this.progress);
      },
      onPause: () => this.openPause(),
      onRestart: () => this.requestRestart(),
      onCamera: () => this.cycleCameraAngle(),
      onMap: () => this.toggleMap(),
      onInventory: () => this.toggleInventory(),
    });

    this.screens = new Screens({
      onPlay: () => this.beginRun(false),
      onIntroSkip: () => this.finishIntro(),
      onCharacterSelect: (id) => this.selectPreview(id),
      onCharacterPlay: (id) => {
        this.progress.selectedCharacter = id;
        saveProgress(this.progress);
        this.beginRun(false);
      },
      onStartTutorial: () => this.beginRun(true),
      onPerkChosen: (perk) => this.applyPerk(perk),
      onNightContinue: () => this.continueFromNightSummary(),
      onResume: () => this.resumeGame(),
      onRestart: () => {
        this.saveBestScore();
        this.beginRun(this.tutorialActive);
      },
      onMainMenu: () => this.showMenu(),
      onEndless: () => {
        this.endless = true;
        this.day += 1;
        this.startDay();
        this.screens.show('none');
        this.audio.setQuiet(false);
        this.hud.setGameplayActive(true);
        this.cameraRig.snapTo(this.player.group.position, this.obstacles);
      },
      onSettingsChanged: (state) => {
        this.progress = state;
        saveProgress(state);
        this.applyPreferences();
      },
      onTutorialSkip: () => this.finishTutorial(),
    }, this.progress);

    this.debugTools = new DebugTools(this.tuning, () => {
      this.renderer.toneMappingExposure = this.tuning.exposure;
      resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    });

    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);

    this.applyPreferences();
    this.resetRun(false);
    this.startLoading();
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    this.pipeline.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    if (import.meta.env.DEV) {
      this.installTestHooks();
      this.publishDiagnostics();
    }
  }

  start(): void {
    this.loop.start();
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
    this.previewPlayer.dispose();
    this.vfx.dispose();
    for (const enemy of this.infected) enemy.dispose();
    for (const node of this.resources) node.dispose();
    this.arrowGeo.dispose();
    this.arrowMat.dispose();
    this.pipeline.dispose();
    this.renderer.dispose();
    if (import.meta.env.DEV) {
      window.__THREE_GAME_DIAGNOSTICS__ = undefined;
      window.__THREE_GAME_TEST_HOOKS__ = undefined;
    }
  }

  private update(delta: number, elapsed: number): void {
    this.frame += 1;
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr);
    this.visualTime = elapsed;
    this.input.tick(delta);
    if (resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr)) {
      this.pipeline.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    }
    const drag = this.input.consumeCameraDrag();
    if (drag.yaw !== 0 || drag.pitch !== 0) this.cameraRig.orbit(drag.yaw, drag.pitch);
    this.input.setCameraYaw(this.cameraRig.yaw);

    const screen = this.screens.activeScreen;
    if (screen === 'loading') {
      this.loadingTimer += delta;
      const assetsDone = (this.assets.ready || Boolean(this.assets.error))
        && (this.envAssets.ready || Boolean(this.envAssets.error)) || this.loadingTimer > 8;
      this.screens.setLoadingProgress(Math.min(0.95, this.loadingTimer / 1.2) * (assetsDone ? 1 : 0.85));
      this.campfire.update(delta * 0.4, elapsed, false, false);
      if (this.loadingTimer >= 0.9 && assetsDone) {
        if (this.assets.error) console.warn('[Last Ember] Character GLBs unavailable:', this.assets.error);
        if (this.envAssets.error) console.warn('[Last Ember] Environment assets unavailable:', this.envAssets.error);
        if (!this.progress.introSeen && !this.pausedForScreenshot) this.startIntro();
        else this.showMenu();
      }
      this.publishDiagnostics();
      return;
    }

    if (screen === 'intro') {
      this.updateIntro(delta);
      this.publishDiagnostics();
      return;
    }

    if (screen === 'characters') {
      this.previewPlayer.group.rotation.y += delta * 0.6;
      this.previewPlayer.updatePreview(delta);
      this.campfire.update(delta * 0.35, elapsed, false, false);
      this.publishDiagnostics();
      return;
    }

    if (this.input.consume('pause')) {
      if (screen === 'none') this.openPause();
      else if (this.paused) this.resumeGame();
    }
    this.restartConfirmTimer = Math.max(0, this.restartConfirmTimer - delta);
    if (screen === 'none') {
      const presses = this.input.consumeRestartPresses();
      for (let i = 0; i < presses; i += 1) this.requestRestart();
    }
    if (this.input.consume('camera') && screen === 'none') this.cycleCameraAngle();
    if (this.input.consume('interact') && screen === 'none') this.handleInteract();
    if (this.input.consume('view') && screen === 'none') {
      this.applyCameraAngle(this.cameraRig.firstPerson ? 'default' : 'firstPerson', true);
      this.screens.setProgress(this.progress);
    }
    if (this.input.consume('map') && screen === 'none') this.toggleMap();
    if (this.input.consume('inventory') && screen === 'none') this.toggleInventory();
    if (this.input.consume('cam1') && screen === 'none') { this.applyCameraAngle('default', true); this.screens.setProgress(this.progress); }
    if (this.input.consume('cam2') && screen === 'none') { this.applyCameraAngle('firstPerson', true); this.screens.setProgress(this.progress); }
    if (this.input.consume('cam3') && screen === 'none') { this.applyCameraAngle('side', true); this.screens.setProgress(this.progress); }
    if (screen !== 'none' || this.paused) {
      this.forestMap.setVisible(false);
      this.hud.setMapVisible(false);
      if (this.inventoryVisible) this.setInventoryVisible(false);
    } else if (this.forestMap.visible) {
      this.forestMap.update(this.buildMapState());
    }

    if (this.pausedForScreenshot || screen !== 'none' || this.paused) {
      if (this.player.dead) this.player.update(delta, elapsed, this.input, this.aim, this.obstacles);
      this.campfire.update(delta * 0.35, elapsed, false, false);
      this.vfx.update(delta);
      this.screens.clearOffscreenArrows();
      this.publishDiagnostics();
      return;
    }

    this.elapsed += delta;
    this.phaseTimer -= delta;
    this.updatePhase();
    this.updatePlayer(delta);
    this.updateCampfire(delta);
    this.updateResources(delta);
    this.updateWeaponPickups();
    this.updateInfected(delta);
    this.updateArrows(delta);
    this.actionTimer = Math.max(0, this.actionTimer - delta);
    this.updateInteractHint();
    this.updateLighting(delta);
    const storm = this.phase === 'night' && this.day >= 2 && this.nightFactor > 0.55;
    if (storm !== this.weatherActive) {
      this.weatherActive = storm;
      this.world.setWeather(storm);
    }
    if (storm) this.world.updateWeather(delta, this.visualTime, this.player.group.position);
    this.vfx.update(delta);
    this.cameraRig.update(
      delta, this.player.group.position, this.obstacles,
      this.tuning.cameraLag, this.reducedMotion, this.screenShake,
    );
    const occluderTargets = [this.player.group.position];
    for (const enemy of this.infected) if (enemy.alive) occluderTargets.push(enemy.group.position);
    this.world.updateOcclusion(this.camera, occluderTargets, delta);
    this.world.updateWind(this.visualTime, delta);
    const inWater = this.world.isInRiver(this.player.group.position.x, this.player.group.position.z);
    if (inWater !== this.player.inWater) {
      this.player.inWater = inWater;
      if (inWater) {
        this.vfx.burst(this.player.group.position.x, 0.1, this.player.group.position.z, '#a9d4cf', 12, 2.6);
        this.hud.showToast('Swimming — WASD to paddle, E to drink', '#9fc4b5');
      }
    }
    this.player.terrainFactor = inWater ? 0.55 : 1;
    if (inWater && this.player.isMoving && Math.floor(this.visualTime * 3) !== this.lastSplashTick) {
      this.lastSplashTick = Math.floor(this.visualTime * 3);
      this.vfx.ring(this.player.group.position.x, this.player.group.position.z, '#a9d4cf', 0.35, 1.5, 0.28);
    }
    this.wildlife?.update(delta, this.visualTime);
    this.screens.updateOffscreenArrows(
      this.camera,
      this.infected.filter((e) => e.alive).map((e) => e.group.position),
    );
    this.audio.update(delta, this.nightFactor, this.campfire.burning);
    this.updateTutorial(delta);
    this.hud.update(this.buildHudState());
    this.publishDiagnostics();
  }

  private render(): void {
    this.pipeline.render();
  }

  // ---- Screen flow -------------------------------------------------------

  private startLoading(): void {
    this.loadingTimer = 0;
    this.screens.show('loading');
    this.screens.setLoadingProgress(0, 'Keep the last ember alive.');
  }

  private startIntro(): void {
    this.introTimer = 0;
    this.introCaptionIndex = -1;
    this.campfire.fuel = 0;
    this.nightFactor = 1;
    this.world.setNightFactor(1);
    this.player.group.visible = true;
    this.player.group.position.set(0, 0, 2.2);
    this.previewPlayer.group.visible = false;
    this.camera.position.set(-3.5, 5.5, 6.5);
    this.camera.lookAt(0, 0.8, 0);
    this.screens.show('intro');
    this.screens.setIntroCaption('');
  }

  private updateIntro(delta: number): void {
    this.introTimer += delta;
    const t = Math.min(1, this.introTimer / CONFIG.intro.duration);
    const captions = CONFIG.intro.captionTimes;
    for (let i = captions.length - 1; i >= 0; i -= 1) {
      if (this.introTimer >= captions[i] && this.introCaptionIndex !== i) {
        this.introCaptionIndex = i;
        this.screens.setIntroCaption(CONFIG.intro.captions[i]);
        break;
      }
    }
    // Survivor lights the fire; camera pulls back; red eyes appear in the trees.
    if (this.introTimer > 1.5 && this.campfire.fuel === 0) {
      this.campfire.fuel = 60;
      this.vfx.ring(0, 0, '#ff9b45', 0.5, 4, 0.7);
      this.audio.refuel();
    }
    if (this.introTimer > 6.5 && this.introCaptionIndex === 1) {
      this.spawnEnemy('shambler', -11, -9);
      this.spawnEnemy('shambler', 11, -10);
    }
    this.campfire.update(delta * 0.6, this.visualTime, true, false);
    for (const enemy of this.infected) {
      if (enemy.group.visible) enemy.update(delta * 0.15, this.visualTime, this.player.group.position, this.obstacles, false);
    }
    const radius = 6.5 + t * 11;
    this.camera.position.set(-3.5 - t * 3, 5.5 + t * 9, 6.5 + t * 6);
    this.camera.lookAt(0, 0.8 + radius * 0.02, -t * 2);
    this.audio.update(delta, 1, this.campfire.burning);
    if (this.introTimer >= CONFIG.intro.duration) this.finishIntro();
  }

  private finishIntro(): void {
    this.progress.introSeen = true;
    saveProgress(this.progress);
    for (const enemy of this.infected) {
      enemy.group.visible = false;
      enemy.alive = false;
      enemy.dying = false;
    }
    this.showMenu();
  }

  private showMenu(): void {
    this.phase = 'menu';
    this.paused = false;
    this.nightFactor = 0.25;
    this.world.setNightFactor(0.25);
    this.player.group.visible = true;
    this.player.group.position.set(0, 0, 3.2);
    this.player.group.rotation.y = -0.35;
    this.previewPlayer.group.visible = false;
    this.campfire.fuel = 75;
    this.screens.setBestScore(this.progress.bestScore);
    this.screens.show('menu');
    this.hud.setGameplayActive(false);
    this.audio.setQuiet(true);
    this.cameraRig.snapTo(this.player.group.position, this.obstacles);
    // Dramatic low menu framing over the survivor and campfire (gameplay angles stay unchanged).
    this.camera.position.set(-5.5, 4.2, 7.5);
    this.camera.lookAt(0, 1.1, 0.8);
  }

  private selectPreview(id: CharacterId): void {
    this.previewPlayer.configure(id, emptyPerks());
    this.previewPlayer.reset();
    this.previewPlayer.group.rotation.y = 0.15;
    this.previewPlayer.group.position.set(-7, 0, 0);
    this.previewPlayer.group.visible = true;
    this.player.group.visible = false;
    this.camera.position.set(-7, 2.1, 4.2);
    this.camera.lookAt(-4.5, 1, 0);
  }

  private beginRun(withTutorial: boolean): void {
    this.runStartUnlocked.clear();
    for (const id of CHARACTER_IDS) {
      if (characterUnlocked(id, this.progress)) this.runStartUnlocked.add(id);
    }
    this.bossHoldNotified = false;
    this.resetRun(true);
    this.tutorialActive = withTutorial;
    this.tutorialStep = 0;
    this.tutorialStartDistance = 0;
    this.screens.setTutorialVisible(withTutorial, this.tutorialStepText(), this.tutorialStep + 1);
    this.screens.show('none');
    this.hud.setGameplayActive(true);
    this.audio.setQuiet(false);
    this.cameraRig.yaw = 0;
    this.cameraRig.pitch = CONFIG.cameras[this.progress.cameraAngle].pitch;
    this.cameraRig.snapTo(this.player.group.position, this.obstacles);
  }

  /** Cancel an in-progress bow draw so no arrow fires on resume. */
  private cancelBowDraw(): void {
    this.wasBowDrawing = false;
    this.player.bowDraw = 0;
    this.input.clearAction('attack');
    this.input.suppressAttackUntilRelease();
  }

  private openPause(): void {
    if (this.paused || this.screens.activeScreen !== 'none') return;
    this.paused = true;
    this.cancelBowDraw();
    this.input.clearActions();
    this.audio.setQuiet(true);
    this.screens.show('pause');
    this.hud.setGameplayActive(false);
  }

  private resumeGame(): void {
    this.paused = false;
    this.input.clearActions();
    this.audio.setQuiet(false);
    this.screens.show('none');
    this.hud.setGameplayActive(true);
  }

  private applyPerk(perk: PerkId): void {
    this.perks[perk] = Math.min(CONFIG.progression.perkMaxStacks, this.perks[perk] + 1);
    const previousMax = this.player.maxHealth;
    this.player.configure(this.screens.activeCharacter, this.perks);
    if (this.player.maxHealth > previousMax) {
      this.player.health += this.player.maxHealth - previousMax;
    }
    this.pendingLevelUps -= 1;
    this.audio.levelUp();
    if (this.pendingLevelUps > 0) this.showLevelUp();
    else {
      this.screens.show('none');
      this.hud.setGameplayActive(true);
      this.audio.setQuiet(false);
    }
  }

  private showLevelUp(): void {
    this.cancelBowDraw();
    this.input.clearActions();
    const choices = drawPerkChoices(this.perks, this.rng);
    if (choices.length === 0) {
      this.pendingLevelUps = 0;
      this.screens.show('none');
      this.hud.setGameplayActive(true);
      return;
    }
    this.screens.renderPerks(choices, this.level, this.perks);
    this.screens.show('levelup');
    this.hud.setGameplayActive(false);
    this.audio.setQuiet(true);
  }

  private continueFromNightSummary(): void {
    if (!this.endless && this.day >= CONFIG.victoryNights) {
      this.phase = 'victory';
      this.saveBestScore();
      const unlocks = this.checkUnlocks();
      this.screens.showVictory(this.statSummary(), unlocks);
      this.hud.setGameplayActive(false);
      this.audio.setQuiet(true);
      return;
    }
    this.day += 1;
    this.startDay();
    if (this.pendingLevelUps > 0) {
      this.showLevelUp();
      return;
    }
    this.screens.show('none');
    this.hud.setGameplayActive(true);
    this.audio.setQuiet(false);
    this.cameraRig.snapTo(this.player.group.position, this.obstacles);
  }

  private checkUnlocks(): string[] {
    this.progress.maxLevel = Math.max(this.progress.maxLevel, this.level);
    saveProgress(this.progress);
    return CHARACTER_IDS
      .filter((id) => characterUnlocked(id, this.progress) && !this.runStartUnlocked.has(id))
      .map((id) => CONFIG.characters[id].name);
  }

  private applyCameraAngle(id: CameraAngleId, notify = false): void {
    const preset = CONFIG.cameras[id] ?? CONFIG.cameras.default;
    this.progress.cameraAngle = id;
    this.cameraRig.firstPerson = id === 'firstPerson';
    this.cameraRig.sideView = id === 'side';
    this.player.setModelVisible(!this.cameraRig.firstPerson);
    this.cameraRig.setPreset(preset);
    if (this.screens.activeScreen === 'none') {
      this.cameraRig.snapTo(this.player.group.position, this.obstacles);
    }
    if (notify) {
      saveProgress(this.progress);
      this.hud.showToast(`Camera: ${preset.label}`, '#f5b24c');
    }
  }

  private cycleCameraAngle(): void {
    const current = CAMERA_ANGLE_IDS.indexOf(this.progress.cameraAngle);
    const next = CAMERA_ANGLE_IDS[(current + 1) % CAMERA_ANGLE_IDS.length];
    this.applyCameraAngle(next, true);
    this.screens.setProgress(this.progress);
  }

  private applyPreferences(): void {
    this.applyCameraAngle(this.progress.cameraAngle);
    this.reducedMotion = this.progress.reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.screenShake = this.progress.screenShake;
    this.tuning.maxDpr = this.progress.quality === 'low' ? 1
      : this.progress.quality === 'medium' ? 1.5
      : this.progress.quality === 'ultra' ? 2 : 2;
    this.world.setQuality(this.progress.quality);
    this.pipeline.setQuality(this.progress.quality);
    this.campfire.setQuality(this.progress.quality);
    this.audio.setVolume(this.progress.volume);
    this.audio.setLevels(this.progress.music, this.progress.sfx);
    this.hud?.setVolume(this.progress.volume);
    this.hud?.setMuted(this.audio.isMuted || this.progress.volume === 0);
  }

  // ---- Phase transitions ------------------------------------------------

  private updatePhase(): void {
    if (this.phaseTimer > 0) return;
    if (this.phase === 'day') this.startNight();
    else if (this.phase === 'night') {
      if (this.day === CONFIG.victoryNights && this.bossAlive()) {
        this.phaseTimer = 0;
        if (!this.bossHoldNotified) {
          this.bossHoldNotified = true;
          this.hud.showToast('DEFEAT THE BOSS TO END THE NIGHT', '#ff2244');
        }
        return;
      }
      this.startDawn();
    } else if (this.phase === 'dawn') this.showNightSummary();
  }

  private showNightSummary(): void {
    // A night counts as survived only once its dawn has arrived.
    this.progress.nightsSurvived = Math.max(this.progress.nightsSurvived, this.day);
    saveProgress(this.progress);
    this.screens.showNightSummary({
      ...this.statSummary(),
      resources: this.nightResources,
      fire: Math.round(this.campfire.fuel),
      xpEarned: this.nightXp,
      boss: this.bossKilled,
    });
    this.hud.setGameplayActive(false);
    this.audio.setQuiet(true);
    this.addXp(CONFIG.progression.xpNight);
  }

  private startDay(): void {
    this.phase = 'day';
    this.phaseDuration = CONFIG.dayDuration;
    this.phaseTimer = CONFIG.dayDuration;
    this.dayStragglerTimer = 13;
    this.dayStragglers = 0;
    this.nightKills = 0;
    this.nightResources = 0;
    this.nightXp = 0;
    this.bossKilled = false;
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
    if (this.day === CONFIG.victoryNights) this.spawnBoss();
  }

  private startDawn(): void {
    this.phase = 'dawn';
    this.phaseDuration = CONFIG.dawnBurnDuration;
    this.phaseTimer = CONFIG.dawnBurnDuration;
    this.score += 100;
    for (const enemy of this.infected) if (enemy.alive) enemy.dawnBurning = true;
    this.audio.phaseChange(false);
    this.hud.flashStatus('#f5b24c');
  }

  // ---- Gameplay ---------------------------------------------------------

  private updatePlayer(delta: number): void {
    this.input.readMovement(this.moveVector);
    this.input.readAim(this.player.group.position, this.camera, this.moveVector, this.aim);
    const beforeX = this.player.group.position.x;
    const beforeZ = this.player.group.position.z;
    this.player.update(delta, this.visualTime, this.input, this.aim, this.obstacles);
    if (this.tutorialActive && this.tutorialStep === 0) {
      this.tutorialStartDistance += Math.hypot(
        this.player.group.position.x - beforeX,
        this.player.group.position.z - beforeZ,
      );
    }
    if (this.input.consume('dash') && this.player.tryDash(this.moveVector)) {
      this.audio.dash();
      this.vfx.ring(this.player.group.position.x, this.player.group.position.z, '#8cd8c2', 0.4, 1.9, 0.25);
      if (this.tutorialActive && this.tutorialStep === 5) this.advanceTutorial();
    }
    if (this.input.consume('eat') && this.player.eat()) {
      this.audio.eat();
      this.vfx.burst(this.player.group.position.x, 1.1, this.player.group.position.z, '#e96b70', 6, 2);
      this.hud.flashStatus('#78b86d');
      if (this.tutorialActive && this.tutorialStep === 3) this.advanceTutorial();
    }

    if (this.player.character === 'hunter') {
      this.updateBow(delta);
    } else if (this.input.consume('attack')) {
      this.player.tryAttack();
      if (this.tutorialActive && this.tutorialStep === 4) this.advanceTutorial();
    }
    if (this.player.consumeSwingStrike()) this.performAttack();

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

    // Medic heals slowly near a lit campfire.
    if (this.player.fireHealPerSec > 0 && this.campfire.burning) {
      const dist = Math.hypot(this.player.group.position.x, this.player.group.position.z);
      if (dist <= CONFIG.fire.feedRadius + 1.5) {
        this.player.health = Math.min(
          this.player.maxHealth,
          this.player.health + this.player.fireHealPerSec * this.player.healingMultiplier * delta,
        );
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
      if (this.player.health <= 0) this.triggerGameOver('cold');
    }
  }

  private readonly moveVector = new THREE.Vector2();

  private attackCooldownSeconds(): number {
    const factor = 1 / (1 + this.perks.attackSpeed * CONFIG.perks.attackSpeed);
    return Math.max(0.16, CONFIG.attack.cooldown * factor);
  }

  private updateBow(delta: number): void {
    const held = this.input.isAttackHeld();
    if (!held) this.bowDrawBlocked = false;
    if (this.bowDrawBlocked) {
      this.wasBowDrawing = false;
      this.player.bowDraw = 0;
      return;
    }
    if (this.player.arrows <= 0) {
      this.wasBowDrawing = false;
      this.player.bowDraw = 0;
      if (this.input.consume('attack') && this.player.tryAttack()) {
        this.hud.showToast('Out of arrows — weak melee swing!', '#e8dfc8');
        if (this.tutorialActive && this.tutorialStep === 4) this.advanceTutorial();
      }
      return;
    }
    if (this.player.attackCooldown > 0) {
      // Keep any buffered tap until cooldown ends, without starting a new draw.
      this.wasBowDrawing = false;
      this.player.bowDraw = Math.max(0, this.player.bowDraw - delta * 3);
      return;
    }
    if (held) {
      this.player.bowDraw = Math.min(1, this.player.bowDraw + delta / CONFIG.bow.drawTime);
      this.wasBowDrawing = true;
      // This press is a charged draw, so remove its buffered quick-shot action.
      this.input.clearAction('attack');
      return;
    }
    if (this.wasBowDrawing) {
      this.wasBowDrawing = false;
      this.fireArrow(0.25 + this.player.bowDraw * 0.75);
      this.player.attackCooldown = this.attackCooldownSeconds();
      this.player.bowDraw = 0;
      if (this.tutorialActive && this.tutorialStep === 4) this.advanceTutorial();
      return;
    }
    if (this.input.consume('attack')) {
      this.fireArrow(0.4);
      this.player.attackCooldown = this.attackCooldownSeconds();
      if (this.tutorialActive && this.tutorialStep === 4) this.advanceTutorial();
    }
    this.player.bowDraw = Math.max(0, this.player.bowDraw - delta * 3);
  }

  private fireArrow(power: number): void {
    const pos = this.player.group.position;
    const clamped = Math.min(1, Math.max(0, power));
    const speed = CONFIG.bow.arrowSpeed * (0.6 + clamped * 0.6);
    const damage = CONFIG.bow.arrowDamage * (0.5 + clamped * 0.8) * this.player.damageMultiplier;
    const mesh = new THREE.Mesh(this.arrowGeo, this.arrowMat);
    mesh.position.set(pos.x + this.player.facing.x * 0.7, 1.0, pos.z + this.player.facing.y * 0.7);
    mesh.rotation.set(Math.PI / 2, 0, -Math.atan2(this.player.facing.x, this.player.facing.y));
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.arrows.push({
      mesh,
      velocity: new THREE.Vector3(this.player.facing.x, 0, this.player.facing.y).multiplyScalar(speed),
      damage,
      life: CONFIG.bow.arrowRange / speed,
    });
    this.player.arrows -= 1;
    this.audio.bowShoot();
    this.vfx.ring(mesh.position.x, mesh.position.z, '#e8dfc8', 0.2, 0.9, 0.18);
  }

  private updateArrows(delta: number): void {
    for (let i = this.arrows.length - 1; i >= 0; i -= 1) {
      const arrow = this.arrows[i];
      arrow.life -= delta;
      arrow.mesh.position.addScaledVector(arrow.velocity, delta);
      let hit = false;
      for (const enemy of this.infected) {
        if (!enemy.alive) continue;
        const dx = arrow.mesh.position.x - enemy.group.position.x;
        const dz = arrow.mesh.position.z - enemy.group.position.z;
        if (dx * dx + dz * dz > (enemy.radius + CONFIG.bow.radius) ** 2) continue;
        const killed = enemy.takeDamage(arrow.damage, arrow.velocity.x, arrow.velocity.z, 2.5);
        this.vfx.burst(enemy.group.position.x, 0.9, enemy.group.position.z, killed ? '#ffb347' : '#e8dfc8', 8, 3.5);
        if (killed) this.onEnemyKilled(enemy, '#ffb347');
        hit = true;
        break;
      }
      const outOfBounds = Math.hypot(arrow.mesh.position.x, arrow.mesh.position.z) > CONFIG.forestRadius + 2;
      if (hit || arrow.life <= 0 || outOfBounds) {
        if (!hit && !outOfBounds) this.dropArrow(arrow.mesh.position);
        this.scene.remove(arrow.mesh);
        this.arrows.splice(i, 1);
      }
    }

    const pos = this.player.group.position;
    for (let i = this.droppedArrows.length - 1; i >= 0; i -= 1) {
      const dropped = this.droppedArrows[i];
      dropped.life -= delta;
      const dx = pos.x - dropped.mesh.position.x;
      const dz = pos.z - dropped.mesh.position.z;
      if (dx * dx + dz * dz <= CONFIG.bow.recoverRadius ** 2 && this.player.arrows < this.player.arrowsMax) {
        this.player.arrows += 1;
        this.audio.pickup(true);
        this.hud.flashStatus('#e8dfc8');
        this.scene.remove(dropped.mesh);
        this.droppedArrows.splice(i, 1);
      } else if (dropped.life <= 0) {
        this.scene.remove(dropped.mesh);
        this.droppedArrows.splice(i, 1);
      }
    }
  }

  private dropArrow(position: THREE.Vector3): void {
    const mesh = new THREE.Mesh(this.arrowGeo, this.arrowMat);
    mesh.position.set(position.x, 0.12, position.z);
    mesh.rotation.set(Math.PI / 2, 0, 0);
    this.scene.add(mesh);
    this.droppedArrows.push({ mesh, life: CONFIG.bow.droppedArrowLife });
  }

  private performAttack(): void {
    this.audio.swing();
    const pos = this.player.group.position;
    const arcX = pos.x + this.player.facing.x * 1.4;
    const arcZ = pos.z + this.player.facing.y * 1.4;
    this.vfx.ring(arcX, arcZ, '#ffe1a6', 0.5, 2.3, 0.22);
    this.player.attackCooldown = this.attackCooldownSeconds();

    let hits = 0;
    let killedThisSwing = 0;
    for (const enemy of this.infected) {
      if (!enemy.alive) continue;
      const dx = enemy.group.position.x - pos.x;
      const dz = enemy.group.position.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > this.player.weaponReach + enemy.radius) continue;
      const dot = (dx * this.player.facing.x + dz * this.player.facing.y) / Math.max(0.001, dist);
      if (dot < Math.cos(CONFIG.attack.halfAngle)) continue;
      hits += 1;
      const meleeMultiplier = this.player.character === 'hunter' ? CONFIG.bow.meleeDamageMultiplier : 1;
      const killed = enemy.takeDamage(
        CONFIG.attack.damage * this.player.damageMultiplier * meleeMultiplier * this.player.weaponDamage,
        dx, dz, CONFIG.attack.knockback,
      );
      if (killed) {
        killedThisSwing += 1;
        this.onEnemyKilled(enemy, '#ffb347');
      } else {
        this.vfx.burst(enemy.group.position.x, 0.9, enemy.group.position.z, '#fff0d0', 6, 4);
      }
    }
    if (hits > 0) {
      this.audio.hit(killedThisSwing > 0);
      if (this.screenShake && !this.reducedMotion) this.cameraRig.shake(hits > 1 ? 0.28 : 0.16);
      this.hud.flashStatus('#ffe1a6');
    }
  }

  /** Context-sensitive E interaction: chop trees, pick berries/fruit, repair the home. */
  private handleInteract(): void {
    if (this.actionTimer > 0 || this.phase === 'game-over' || this.phase === 'victory' || this.paused) return;
    const target = this.getInteractTarget();
    if (!target) return;
    this.actionTimer = 0.55;
    target.run();
  }

  private getInteractTarget(): { label: string; run: () => void } | null {
    const p = this.player.group.position;
    const cabinDist = Math.hypot(p.x + 12.5, p.z + 11.5);
    const buildCosts = [
      { wood: 3, stone: 0, fiber: 0 },
      { wood: 4, stone: 2, fiber: 0 },
      { wood: 5, stone: 3, fiber: 2 },
      { wood: 6, stone: 3, fiber: 3 },
    ];
    if (this.world.cabinRepairStage < 4 && cabinDist < 4.6) {
      const cost = buildCosts[this.world.cabinRepairStage];
      const has = this.player.wood >= cost.wood && this.player.stone >= cost.stone && this.player.fiber >= cost.fiber;
      const costText = `${cost.wood} wood${cost.stone ? `, ${cost.stone} stone` : ''}${cost.fiber ? `, ${cost.fiber} fiber` : ''}`;
      return {
        label: has
          ? `Press E: Build cabin stage ${this.world.cabinRepairStage + 1}/4 (${costText})`
          : `Gather ${costText} to build the cabin`,
        run: () => {
          if (!has) {
            this.hud.showToast(`Need ${costText} — chop trees and gather stone/fibre`, '#f5b24c');
            return;
          }
          this.player.wood -= cost.wood;
          this.player.stone -= cost.stone;
          this.player.fiber -= cost.fiber;
          const stage = this.world.cabinRepairStage + 1;
          this.world.setCabinStage(stage);
          this.player.playActionClip('build', 0.9);
          this.vfx.burst(-12.5, 1.4, -11.5, '#e0b06a', 18, 3.5);
          this.addXp(25);
          this.score += 30;
          this.hud.showToast(stage === 4 ? 'Home restored! Shelter complete' : `Cabin repaired ${stage}/4`, '#a6e2c8');
          this.audio.refuel();
        },
      };
    }

    const bush = this.resources.find(
      (r) => r.kind === 'berries' && r.active &&
        Math.hypot(r.group.position.x - p.x, r.group.position.z - p.z) < 2.5,
    );
    if (bush) {
      return {
        label: 'Press E: Pick berries',
        run: () => {
          bush.collect();
          this.player.berries = Math.min(12, this.player.berries + CONFIG.resource.berriesPerBush);
          this.player.playActionClip('pick', 0.7);
          this.vfx.burst(bush.group.position.x, 0.7, bush.group.position.z, '#78b86d', 12, 2.4);
          this.addXp(CONFIG.progression.xpResource);
          this.hud.showToast('Picked fresh berries', '#e89a9a');
        },
      };
    }

    const fruit = this.world.nearestFruitTree(p.x, p.z, 3.4);
    if (fruit && fruit.group.visible) {
      return {
        label: 'Press E: Pick fruit from tree',
        run: () => {
          fruit.group.visible = false;
          this.player.berries = Math.min(12, this.player.berries + 2);
          this.player.playActionClip('pick', 0.75);
          this.vfx.burst(fruit.x, 2.3, fruit.z, '#d8464e', 14, 2.6);
          this.addXp(5);
          this.hud.showToast('Picked fruit from the tree', '#e89a9a');
        },
      };
    }

    const tree = this.world.nearestChoppableTree(p.x, p.z, 3.2);
    if (tree) {
      return {
        label: 'Press E: Chop tree for wood',
        run: () => {
          this.world.markTreeChopped(tree.x, tree.z);
          this.player.wood = Math.min(CONFIG.resource.woodCarryLimit, this.player.wood + 2);
          this.player.playActionClip('axe', 0.95);
          this.vfx.burst(tree.x, 1.0, tree.z, '#c89a62', 16, 3);
          this.addXp(CONFIG.progression.xpResource);
          this.hud.showToast('Chopped wood +2', '#e0b06a');
          this.audio.hit(false);
        },
      };
    }
    if (Math.abs(p.x - this.world.riverCenterX(p.z)) < this.world.riverWidth * 0.5 + 2.2 && Math.abs(p.z) < 44) {
      return {
        label: 'Press E: Drink fresh river water',
        run: () => {
          this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + 12);
          this.player.hunger = Math.min(CONFIG.player.hungerMax, this.player.hunger + 3);
          this.vfx.burst(p.x, 0.4, p.z, '#9fc4b5', 10, 2);
          this.hud.showToast('Drank fresh river water (+stamina)', '#9fc4b5');
        },
      };
    }
    return null;
  }

  private setInventoryVisible(visible: boolean): void {
    this.inventoryVisible = visible;
    const el = document.getElementById('inventory-screen');
    el?.classList.toggle('hidden', !visible);
    if (visible) this.renderInventory();
  }

  private toggleInventory(): void {
    if (this.paused || this.screens.activeScreen !== 'none') return;
    this.setInventoryVisible(!this.inventoryVisible);
  }

  private renderInventory(): void {
    const mats = document.getElementById('inventory-materials');
    const weapons = document.getElementById('inventory-weapons');
    const list = document.getElementById('craft-list');
    if (!mats || !weapons || !list) return;
    const p = this.player;
    mats.innerHTML = [
      `<span>WOOD<b>${p.wood}</b></span>`, `<span>STONE<b>${p.stone}</b></span>`,
      `<span>FIBRE<b>${p.fiber}</b></span>`, `<span>BERRIES<b>${p.berries}</b></span>`,
      `<span>ARROWS<b>${p.arrows}</b></span>`,
    ].join('');
    weapons.textContent = `EQUIPPED: ${p.weaponKind.toUpperCase()}  •  CABIN: ${this.world.cabinRepairStage}/4`;
    const recipes = [
      { id: 'spear', label: 'CRAFT SPEAR', detail: '2 wood · 1 stone · 2 fibre', w: 2, s: 1, f: 2 },
      { id: 'stoneAxe', label: 'CRAFT STONE AXE', detail: '2 wood · 2 stone · 1 fibre', w: 2, s: 2, f: 1 },
      { id: 'bow', label: 'CRAFT HUNTING BOW + 6 ARROWS', detail: '3 wood · 3 fibre', w: 3, s: 0, f: 3 },
      { id: 'arrows', label: 'CRAFT 4 ARROWS', detail: '1 wood · 1 fibre', w: 1, s: 0, f: 1 },
    ] as const;
    list.innerHTML = '';
    for (const recipe of recipes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.disabled = p.wood < recipe.w || p.stone < recipe.s || p.fiber < recipe.f;
      button.innerHTML = `<span>${recipe.label}</span><small>${recipe.detail}</small>`;
      button.addEventListener('click', () => this.craftItem(recipe.id, recipe.w, recipe.s, recipe.f));
      list.append(button);
    }
  }

  private craftItem(id: 'spear' | 'stoneAxe' | 'bow' | 'arrows', wood: number, stone: number, fiber: number): void {
    const p = this.player;
    if (p.wood < wood || p.stone < stone || p.fiber < fiber) return;
    p.wood -= wood; p.stone -= stone; p.fiber -= fiber;
    this.addXp(12);
    if (id === 'spear') {
      p.spear = true;
      p.equipWeapon('spear');
      this.hud.showToast('Crafted & equipped Survival Spear', '#e0b06a');
    } else if (id === 'stoneAxe') {
      p.stoneAxe = true;
      p.equipWeapon('axe');
      p.weaponDamage = 1.35;
      this.hud.showToast('Crafted & equipped Stone Axe', '#e0b06a');
    } else if (id === 'bow') {
      p.hasBow = true;
      p.arrowsMax = Math.max(p.arrowsMax, 12);
      p.arrows = Math.min(p.arrowsMax, p.arrows + 6);
      p.equipWeapon('bow');
      this.hud.showToast('Crafted Hunting Bow + 6 arrows', '#e0b06a');
    } else {
      p.arrowsMax = Math.max(p.arrowsMax, 12);
      p.arrows = Math.min(p.arrowsMax, p.arrows + 4);
      this.hud.showToast('Crafted 4 arrows', '#e0b06a');
    }
    this.audio.refuel();
    this.renderInventory();
  }

  private toggleMap(): void {
    if (this.paused || this.screens.activeScreen !== 'none') return;
    const visible = this.forestMap.toggle();
    this.hud.setMapVisible(visible);
    if (visible) this.forestMap.update(this.buildMapState());
  }

  private buildMapState() {
    const points = this.world.getMapPoints();
    return {
      player: {
        x: this.player.group.position.x,
        z: this.player.group.position.z,
        facingX: this.player.facing.x,
        facingZ: this.player.facing.y,
        name: CONFIG.characters[this.player.character].name,
      },
      fireFuel: this.campfire.fuel,
      cabinStage: this.world.cabinRepairStage,
      trees: points.trees,
      river: this.world.getRiverPoints(),
      riverWidth: this.world.riverWidth,
      animals: this.wildlife ? this.wildlife.group.children.map((c) => ({ x: c.position.x, z: c.position.z, kind: c.name })) : [],
      rocks: points.rocks,
      resources: this.resources
        .filter((r) => r.active)
        .map((r) => ({ x: r.group.position.x, z: r.group.position.z, kind: r.kind })),
      infected: this.infected
        .filter((e) => e.alive)
        .map((e) => ({ x: e.group.position.x, z: e.group.position.z, kind: e.kind })),
      nightFactor: this.nightFactor,
    };
  }

  private updateInteractHint(): void {
    if (this.phase === 'menu' || this.phase === 'game-over' || this.phase === 'victory' || this.paused) {
      this.hud.setInteractHint(null);
      return;
    }
    this.hud.setInteractHint(this.getInteractTarget()?.label ?? null);
  }

  private updateCampfire(delta: number): void {
    const fire = this.campfire;
    fire.update(delta, this.visualTime, this.phase === 'night', true, this.player.fireBurnMultiplier);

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
      if (this.tutorialActive && this.tutorialStep === 2) this.advanceTutorial();
    }

    // Hunter crafts arrows from wood at the fire.
    if (
      this.player.character === 'hunter' &&
      this.player.arrows < this.player.arrowsMax &&
      this.player.wood >= CONFIG.bow.craftArrowsWood &&
      dist <= CONFIG.fire.feedRadius &&
      this.feedTimer <= 0
    ) {
      this.player.wood -= CONFIG.bow.craftArrowsWood;
      const crafted = Math.min(CONFIG.bow.craftArrowsCount, this.player.arrowsMax - this.player.arrows);
      this.player.arrows += crafted;
      this.feedTimer = CONFIG.fire.feedInterval;
      this.audio.pickup(true);
      this.hud.showToast(`Crafted +${crafted} arrows`, '#e8dfc8');
    }
  }

  private updateResources(delta: number): void {
    const allowRespawn = this.phase === 'day' || this.phase === 'dawn';
    const pos = this.player.group.position;
    const pickupRadius = CONFIG.resource.pickupRadius + this.player.pickupRadiusBonus;
    for (const node of this.resources) {
      node.update(delta, this.visualTime, allowRespawn, (respawned) => this.relocateResource(respawned));
      if (!node.active) continue;
      const dx = pos.x - node.group.position.x;
      const dz = pos.z - node.group.position.z;
      if (dx * dx + dz * dz > pickupRadius ** 2) continue;

      const isWood = node.kind === 'wood';
      if (isWood && this.player.wood >= CONFIG.resource.woodCarryLimit) {
        this.hud.showToast(`Wood sack full (${CONFIG.resource.woodCarryLimit})`, '#e0b06a');
        continue;
      }
      node.collect();
      let color = '#e0b06a';
      if (isWood) this.player.wood += node.amount + this.player.extraWood;
      else if (node.kind === 'berries') { this.player.berries += node.amount; color = '#e96b70'; }
      else if (node.kind === 'stone') { this.player.stone += node.amount; color = '#b8c4c8'; }
      else { this.player.fiber += node.amount; color = '#9fbf72'; }
      this.score += isWood ? 2 : 3;
      this.nightResources += 1;
      this.addXp(CONFIG.progression.xpResource);
      this.audio.pickup(isWood);
      this.player.triggerPickupAnim();
      this.vfx.burst(node.group.position.x, 0.5, node.group.position.z, color, 7, 2.8);
      this.hud.flashStatus(color);
      if (this.tutorialActive && this.tutorialStep === 1) this.advanceTutorial();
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
      if (this.resources.some((other) => other !== node && other.active && Math.hypot(x - other.group.position.x, z - other.group.position.z) < CONFIG.resource.respawnMinResourceDistance)) continue;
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
      if (enemy.consumeSlamStarted()) {
        this.vfx.ring(enemy.group.position.x, enemy.group.position.z, '#ff2244', 1, CONFIG.boss.slamRadius / 1.8, CONFIG.boss.slamWindup);
        this.hud.showToast('BOSS SLAM — get clear!', '#ff2244');
      }
      if (enemy.alive && enemy.consumeSlamReady()) {
        this.audio.bossSlam();
        if (this.screenShake && !this.reducedMotion) this.cameraRig.shake(0.5);
        this.vfx.ring(enemy.group.position.x, enemy.group.position.z, '#ff2244', 1, CONFIG.boss.slamRadius, 0.45);
        this.vfx.burst(enemy.group.position.x, 0.4, enemy.group.position.z, '#ff9b45', 24, 7);
        if (Math.hypot(playerPos.x - enemy.group.position.x, playerPos.z - enemy.group.position.z) <= CONFIG.boss.slamRadius) {
          if (this.player.takeDamage(CONFIG.boss.slamDamage)) {
            this.hud.flashDamage(0.85);
            this.audio.hurt();
            if (this.player.health <= 0) this.triggerGameOver('boss');
          }
        }
      }
      if (enemy.alive && burnedByFire) {
        const killed = enemy.takeDamage(CONFIG.fire.burnDamage * this.player.fireBurnMultiplier * delta, 0, 0, 0);
        if (killed) this.onEnemyKilled(enemy, '#ff9b45');
      }
      if (enemy.alive && enemy.dawnBurning) enemy.takeDamage(65 * delta, 0, 0, 0);
      if (enemy.alive && enemy.consumeAttackReady()) {
        if (this.player.takeDamage(enemy.damage)) {
          this.audio.hurt();
          this.hud.flashDamage(Math.min(1, 0.45 + enemy.damage / 30));
          if (this.screenShake && !this.reducedMotion) this.cameraRig.shake(0.36);
          this.vfx.burst(playerPos.x, 1, playerPos.z, '#e25249', 8, 3);
          if (this.player.health <= 0) this.triggerGameOver(enemy.kind === 'boss' ? 'boss' : 'infected');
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
        a.group.position.x -= (dx / d) * push;
        a.group.position.z -= (dz / d) * push;
        b.group.position.x += (dx / d) * push;
        b.group.position.z += (dz / d) * push;
      }
    }
  }

  private onEnemyKilled(enemy: Infected, color: string): void {
    this.kills += 1;
    this.nightKills += 1;
    this.score += enemy.score;
    const xp = enemy.kind === 'boss' ? CONFIG.progression.xpBoss
      : enemy.kind === 'brute' ? CONFIG.progression.xpBrute
        : enemy.kind === 'runner' ? CONFIG.progression.xpRunner : CONFIG.progression.xpShambler;
    if (enemy.kind === 'boss') {
      this.bossKilled = true;
      if (this.phase === 'night' && this.phaseTimer <= 0 && this.day === CONFIG.victoryNights) {
        this.startDawn();
      }
    }
    this.addXp(xp);
    this.vfx.burst(enemy.group.position.x, 0.8, enemy.group.position.z, color, 10, 3.5);
  }

  private bossAlive(): boolean {
    return this.infected.some((enemy) => enemy.alive && enemy.kind === 'boss');
  }

  private addXp(amount: number): void {
    this.xp += amount;
    this.nightXp += amount;
    while (this.xp >= xpForLevel(this.level)) {
      this.xp -= xpForLevel(this.level);
      this.level += 1;
      this.pendingLevelUps += 1;
      this.progress.maxLevel = Math.max(this.progress.maxLevel, this.level);
      saveProgress(this.progress);
    }
    if (this.pendingLevelUps > 0 && this.screens.activeScreen === 'none' && this.phase !== 'dawn') {
      this.showLevelUp();
    }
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
    if (this.waveSpawnTimer <= 0 && this.spawnedThisNight < this.nightQuota && this.countAlive() < MAX_INFECTED) {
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
      if (Math.hypot(x - this.player.group.position.x, z - this.player.group.position.z) > 7) return { x, z };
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

  private spawnBoss(): void {
    const spot = this.randomEdgePosition() ?? { x: 0, z: -15 };
    this.spawnEnemy('boss', spot.x, spot.z);
    this.hud.showToast('A BOSS STIRS IN THE DARK', '#ff2244');
    this.audio.bossSlam();
  }

  private spawnEnemy(kind: InfectedKind, x: number, z: number): void {
    const slot = this.infected.find((enemy) => !enemy.group.visible);
    if (!slot) return;
    const index = this.infected.indexOf(slot);
    const scaling = kind === 'boss' ? { hp: 1, speed: 1, damage: 1 } : this.enemyScaling();
    if (slot.kind !== kind) {
      this.scene.remove(slot.group);
      slot.dispose();
      const replacement = new Infected(kind, index * 1.7);
      if (this.assets.ready) replacement.attachAssets(this.assets);
      this.infected[index] = replacement;
      this.scene.add(replacement.group);
      replacement.spawn(x, z, scaling);
    } else {
      slot.spawn(x, z, scaling);
    }
    this.vfx.ring(x, z, kind === 'boss' ? '#ff2244' : '#b83c3c', 0.3, kind === 'boss' ? 3 : 1.4, 0.35);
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

  // ---- Tutorial ---------------------------------------------------------

  private tutorialStepText(): string {
    const steps = [
      'Move with WASD / stick',
      'Walk over wood or berries to gather',
      'Stand near the campfire to feed wood',
      'Eat berries (Q / EAT)',
      'Swing your weapon at an infected (Click / J / HIT)',
      'Dodge an attack (Space / DASH)',
    ];
    return steps[this.tutorialStep] ?? '';
  }

  private advanceTutorial(): void {
    this.tutorialStep += 1;
    if (this.tutorialStep >= 6) this.finishTutorial();
    else this.screens.setTutorialVisible(true, this.tutorialStepText(), this.tutorialStep + 1);
  }

  private finishTutorial(): void {
    this.tutorialActive = false;
    this.progress.tutorialDone = true;
    saveProgress(this.progress);
    this.screens.setTutorialVisible(false);
    this.hud.showToast('Tutorial complete — survive the night!', '#a6e2c8');
  }

  private updateTutorial(delta: number): void {
    if (!this.tutorialActive) return;
    if (this.tutorialStep === 0 && this.tutorialStartDistance > 2) this.advanceTutorial();
    void delta;
  }

  // ---- Setup / reset ----------------------------------------------------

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
    // Wide-forest gathering: stone outcrops and fibre/vine bundles for crafting & building
    for (let i = 0; i < 18; i += 1) {
      const spot = this.forestSpot(i * 2.3, 22 + this.rng() * (CONFIG.forestRadius - 26));
      const node = new ResourceNode('stone', spot.x, spot.z, i * 1.13);
      this.resources.push(node);
      this.scene.add(node.group);
    }
    for (let i = 0; i < 16; i += 1) {
      const spot = this.forestSpot(i * 2.7 + 0.8, 20 + this.rng() * (CONFIG.forestRadius - 24));
      const node = new ResourceNode('fiber', spot.x, spot.z, i * 1.41);
      this.resources.push(node);
      this.scene.add(node.group);
    }
    for (let i = 0; i < 12; i += 1) {
      const spot = this.forestSpot(i * 3.1 + 1.4, 24 + this.rng() * (CONFIG.forestRadius - 28));
      const node = new ResourceNode(i % 2 ? 'wood' : 'berries', spot.x, spot.z, i * 1.9);
      this.resources.push(node);
      this.scene.add(node.group);
    }
    this.createWeaponPickups();
  }

  private createWeaponPickups(): void {
    const specs: Array<{ kind: WeaponPickup['kind']; x: number; z: number }> = [
      { kind: 'spear', x: -28, z: -16 },
      { kind: 'axe', x: -34, z: 22 },
      { kind: 'bow', x: 28, z: 12 },
      { kind: 'spear', x: 20, z: -32 },
    ];
    const woodMat = new THREE.MeshStandardMaterial({ color: '#8b5a34', roughness: 0.8 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#9aa8a6', roughness: 0.35, metalness: 0.6 });
    for (const spec of specs) {
      const group = new THREE.Group();
      group.position.set(spec.x, this.world.groundHeight(spec.x, spec.z), spec.z);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.45, 0.8), woodMat);
      stand.position.y = 0.22;
      stand.castShadow = true;
      group.add(stand);
      if (spec.kind === 'bow') {
        const arc = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.03, 5, 12, Math.PI * 1.1), woodMat);
        arc.position.y = 0.65;
        arc.rotation.set(Math.PI / 2, 0, 0.3);
        group.add(arc);
      } else {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, spec.kind === 'spear' ? 1.5 : 0.9, 6), woodMat);
        shaft.position.y = 0.7;
        shaft.rotation.z = 0.28;
        group.add(shaft);
        const head = new THREE.Mesh(
          spec.kind === 'spear' ? new THREE.ConeGeometry(0.06, 0.22, 5) : new THREE.BoxGeometry(0.28, 0.22, 0.06),
          metalMat,
        );
        head.position.set(-0.22, spec.kind === 'spear' ? 1.4 : 1.08, 0);
        group.add(head);
      }
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 0.95, 24),
        new THREE.MeshBasicMaterial({ color: '#f5b24c', transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      group.add(ring);
      this.scene.add(group);
      this.weaponPickups.push({ group, kind: spec.kind, collected: false });
    }
  }

  private updateWeaponPickups(): void {
    const pos = this.player.group.position;
    for (const pickup of this.weaponPickups) {
      if (pickup.collected) continue;
      const dx = pos.x - pickup.group.position.x;
      const dz = pos.z - pickup.group.position.z;
      if (dx * dx + dz * dz > 2.6) continue;
      pickup.collected = true;
      pickup.group.visible = false;
      const p = this.player;
      if (pickup.kind === 'spear') { p.spear = true; p.equipWeapon('spear'); }
      else if (pickup.kind === 'axe') { p.stoneAxe = true; p.equipWeapon('axe'); p.weaponDamage = 1.35; }
      else {
        p.hasBow = true;
        p.arrowsMax = Math.max(p.arrowsMax, 12);
        p.arrows = Math.min(p.arrowsMax, p.arrows + 6);
        p.equipWeapon('bow');
      }
      this.vfx.burst(pickup.group.position.x, 0.8, pickup.group.position.z, '#f5b24c', 12, 3);
      this.addXp(15);
      this.hud.showToast(`Found ${pickup.kind.toUpperCase()}!`, '#f5b24c');
      this.audio.pickup(true);
    }
  }

  private forestSpot(offset: number, radius: number): { x: number; z: number } {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const angle = offset + attempt * 0.43;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (this.world.obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 1.0)) continue;
      return { x, z };
    }
    return { x: Math.cos(offset) * radius, z: Math.sin(offset) * radius };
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
    const character = this.screens?.activeCharacter ?? this.progress.selectedCharacter;
    this.day = 1;
    this.score = 0;
    this.kills = 0;
    this.level = 1;
    this.xp = 0;
    this.perks = emptyPerks();
    this.pendingLevelUps = 0;
    this.player.configure(character, this.perks);
    this.elapsed = 0;
    this.endless = false;
    this.paused = false;
    this.nightFactor = 0;
    this.feedTimer = 0;
    this.restartConfirmTimer = 0;
    this.bowDrawBlocked = true;
    this.starvationTickTimer = 0;
    this.coldTickTimer = 0;
    this.deathCause = 'cold';
    this.tutorialActive = false;
    this.input.resetHeld();
    this.cancelBowDraw();
    this.player.reset();
    this.campfire.reset();
    this.vfx.clear();
    for (const arrow of this.arrows) this.scene.remove(arrow.mesh);
    this.arrows.length = 0;
    for (const dropped of this.droppedArrows) this.scene.remove(dropped.mesh);
    this.droppedArrows.length = 0;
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
    for (const pickup of this.weaponPickups) {
      pickup.collected = false;
      pickup.group.visible = true;
    }
    this.player.group.visible = true;
    this.previewPlayer.group.visible = false;
    this.world.setNightFactor(0);
    this.cameraRig.snapTo(this.player.group.position, this.obstacles);
    this.input.clearActions();
    this.audio.setQuiet(!beginPlay);
    this.startDay();
    this.phase = beginPlay ? 'day' : 'menu';
  }

  private requestRestart(): void {
    if (this.restartConfirmTimer > 0) {
      this.saveBestScore();
      this.beginRun(this.tutorialActive);
      return;
    }
    this.restartConfirmTimer = CONFIG.player.restartConfirmWindow;
    this.hud.showToast('Press R / ↻ again to restart', '#e25249');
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
    const causes: Record<DeathCause, [string, string]> = {
      cold: ['THE FIRE WENT OUT', 'The night took your warmth. Gather wood and keep the ember alive.'],
      infected: ['OVERRUN', 'The infected broke through your defences. Hold the fire and fight back.'],
      starvation: ['STARVED IN THE WOODS', 'Your hunger ran out. Gather berries and eat before it is too late.'],
      boss: ['CRUSHED BY THE BEHEMOTH', 'The night-3 boss brought the clearing down. Watch for its ground slam.'],
    };
    const [title, subtitle] = causes[cause];
    this.screens.showGameOver(this.statSummary(), title, subtitle, this.checkUnlocks());
    this.hud.setGameplayActive(false);
  }

  private statSummary(): { days: number; kills: number; score: number; best: number; xp: number; level: number } {
    return {
      days: Math.max(0, this.day - 1),
      kills: this.kills,
      score: this.score,
      best: this.bestScore,
      xp: this.xp,
      level: this.level,
    };
  }

  private buildHudState() {
    const cooldownMax = CONFIG.player.dashCooldown * this.player.dodgeCooldownMultiplier;
    const boss = this.infected.find((enemy) => enemy.alive && enemy.kind === 'boss');
    const objective = this.player.hunger <= 0 ? 'Starving — eat berries'
      : this.campfire.fuel <= 0 ? 'Relight the campfire'
        : this.campfire.fuel < 30 && this.player.wood > 0 ? 'Feed wood to the fire'
          : this.phase === 'night' ? (boss ? 'Defeat the Behemoth' : `Survive night ${this.day}`)
            : 'Collect wood & berries';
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
      xp: this.xp,
      xpNeeded: xpForLevel(this.level),
      level: this.level,
      exhausted: this.player.exhausted,
      abilityLabel: this.player.character === 'hunter' ? 'BOW' : 'DODGE',
      abilityCooldown: this.player.character === 'hunter' ? this.player.attackCooldown : this.player.dashCooldown,
      abilityCooldownMax: this.player.character === 'hunter' ? CONFIG.attack.cooldown : cooldownMax,
      arrows: this.player.character === 'hunter' ? this.player.arrows : -1,
      endless: this.endless,
      bossActive: Boolean(boss),
      bossHp: boss?.hp ?? 0,
      bossMaxHp: boss?.maxHp ?? 1,
      characterName: CONFIG.characters[this.player.character].name,
      character: this.player.character,
      objective,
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
      screen: this.screens.activeScreen,
      day: this.day,
      phaseRemaining: this.phaseTimer,
      paused: this.paused,
      deathCause: this.phase === 'game-over' ? this.deathCause : null,
      level: this.level,
      xp: this.xp,
      xpNeeded: xpForLevel(this.level),
      character: this.player.character,
      characterModel: this.player.characterModel,
      cameraAngle: this.progress.cameraAngle,
      cameraFov: this.camera.fov,
      cameraOffset: this.cameraRig.getOffset(),
      perks: { ...this.perks },
      arrows: this.player.arrows,
      activeArrows: this.arrows.map((arrow) => ({
        damage: arrow.damage,
        speed: arrow.velocity.length(),
      })),
      player: {
        position: {
          x: this.player.group.position.x,
          y: this.player.group.position.y,
          z: this.player.group.position.z,
        },
        facing: { x: this.player.facing.x, y: this.player.facing.y },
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
        bowDraw: this.player.bowDraw,
      },
      fire: { fuel: this.campfire.fuel, burning: this.campfire.burning },
      infected: {
        active: this.countAlive(),
        kills: this.kills,
        nightKills: this.nightKills,
        nearest: this.nearestInfectedPosition(),
        boss: this.bossAlive(),
        enemies: this.infected
          .filter((e) => e.alive)
          .map((e) => ({ kind: e.kind, hp: e.hp, x: e.group.position.x, z: e.group.position.z })),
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
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.rng = createSeededRandom(value);
        this.beginRun(false);
      },
      setState: (name: string) => {
        if (name === 'active-play') this.beginRun(false);
        else if (name === 'menu') this.showMenu();
        else if (name === 'night') {
          this.beginRun(false);
          this.startNight();
        } else if (name === 'dawn') {
          this.beginRun(false);
          this.startDawn();
        } else if (name === 'boss') {
          this.beginRun(false);
          this.day = CONFIG.victoryNights;
          this.startNight();
        } else if (name === 'levelup') {
          this.beginRun(false);
          this.level += 1;
          this.showLevelUp();
        } else if (name === 'game-over') this.triggerGameOver();
        else if (name === 'victory') {
          if (this.screens.activeScreen !== 'none') this.beginRun(false);
          this.day = CONFIG.victoryNights;
          this.phase = 'victory';
          this.score += 250;
          this.saveBestScore();
          this.screens.showVictory(this.statSummary(), this.checkUnlocks());
        } else console.warn(`Unknown test state: ${name}`);
      },
      setPausedForScreenshot: (paused: boolean) => { this.pausedForScreenshot = paused; },
      setReducedMotion: (enabled: boolean) => { this.reducedMotion = enabled; },
      hideDebugUi: (hidden: boolean) => { this.debugTools.setHidden(hidden); },
      spawnEnemy: (kind, x, z) => this.spawnEnemy(kind, x, z),
      grantProgress: (nights, level) => {
        this.progress.nightsSurvived = Math.max(this.progress.nightsSurvived, nights);
        this.progress.maxLevel = Math.max(this.progress.maxLevel, level);
        saveProgress(this.progress);
        this.screens.setProgress(this.progress);
      },
      setPhaseTimer: (seconds) => { this.phaseTimer = seconds; },
      damageBoss: (amount) => {
        for (const enemy of this.infected) {
          if (enemy.alive && enemy.kind === 'boss' && enemy.takeDamage(amount, 0, 0, 0)) {
            this.onEnemyKilled(enemy, '#ffb347');
          }
        }
      },
      setArrows: (count) => { this.player.arrows = Math.min(this.player.arrowsMax, Math.max(0, count)); },
      giveWood: (count) => { this.player.wood = Math.min(CONFIG.resource.woodCarryLimit, this.player.wood + count); },
    };
  }

  private readBestScore(): number {
    return this.progress.bestScore;
  }

  private saveBestScore(): void {
    if (this.score <= this.bestScore) return;
    this.bestScore = this.score;
    this.progress.bestScore = this.bestScore;
    saveProgress(this.progress);
    this.screens.setBestScore(this.bestScore);
  }

  private getElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing element: ${selector}`);
    return element;
  }

  private readonly onWindowBlur = () => {
    this.cancelBowDraw();
    if (this.screens.activeScreen === 'none' && !this.paused) this.openPause();
  };

  private readonly onVisibilityChange = () => {
    if (document.hidden) this.onWindowBlur();
  };

  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    this.showWebglError('The graphics context was lost. Wait for recovery or reload the page.');
  };

  private readonly onContextRestored = () => {
    document.getElementById('webgl-error')?.classList.remove('active');
  };

  private showWebglError(message: string): void {
    const panel = document.getElementById('webgl-error');
    const text = document.getElementById('webgl-error-message');
    if (text) text.textContent = message;
    panel?.classList.add('active');
  }

  private bestScore = this.readBestScore();
}
