import type { CameraAngleId } from './config';
import type { CharacterId, PerkStacks } from './progression';

export type GamePhase = 'menu' | 'day' | 'night' | 'dawn' | 'game-over' | 'victory';
export type DeathCause = 'infected' | 'starvation' | 'cold' | 'boss';

export type GameDiagnostics = {
  frame: number;
  elapsed: number;
  score: number;
  bestScore: number;
  complete: boolean;
  phase: GamePhase;
  screen: string;
  day: number;
  phaseRemaining: number;
  paused: boolean;
  deathCause: DeathCause | null;
  level: number;
  xp: number;
  xpNeeded: number;
  character: CharacterId;
  characterModel: string;
  cameraAngle: CameraAngleId;
  cameraFov: number;
  cameraOffset: [number, number, number];
  perks: PerkStacks;
  arrows: number;
  activeArrows: Array<{ damage: number; speed: number }>;
  player: {
    position: { x: number; y: number; z: number };
    facing: { x: number; y: number };
    speed: number;
    health: number;
    hunger: number;
    stamina: number;
    wood: number;
    berries: number;
    exhausted: boolean;
    attackCooldown: number;
    swingTimer: number;
    swingHitPending: boolean;
    bowDraw: number;
  };
  fire: { fuel: number; burning: boolean };
  infected: {
    active: number;
    kills: number;
    nightKills: number;
    nearest: { x: number; z: number } | null;
    boss: boolean;
    enemies: Array<{ kind: string; hp: number; x: number; z: number }>;
  };
  renderer: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
  canvas: {
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dpr: number;
  };
};

export type GameTestHooks = {
  seed: (value: number) => void;
  setState: (name: string) => void;
  setPausedForScreenshot: (paused: boolean) => void;
  setReducedMotion: (enabled: boolean) => void;
  hideDebugUi: (hidden: boolean) => void;
  spawnEnemy: (kind: 'shambler' | 'runner' | 'brute' | 'boss', x: number, z: number) => void;
  grantProgress: (nights: number, level: number) => void;
  setPhaseTimer: (seconds: number) => void;
  damageBoss: (amount: number) => void;
  setArrows: (count: number) => void;
  giveWood: (count: number) => void;
};
