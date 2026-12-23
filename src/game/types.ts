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
  perks: PerkStacks;
  arrows: number;
  player: {
    position: { x: number; y: number; z: number };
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
  };
  fire: { fuel: number; burning: boolean };
  infected: {
    active: number;
    kills: number;
    nearest: { x: number; z: number } | null;
    boss: boolean;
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
};
