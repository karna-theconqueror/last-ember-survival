import { CONFIG, type CameraAngleId } from './config';

export type CharacterId = keyof typeof CONFIG.characters;
export type PerkId = keyof typeof CONFIG.perks;
export type PerkStacks = Record<PerkId, number>;

export const PERK_IDS: PerkId[] = [
  'damage', 'attackSpeed', 'maxHealth', 'maxStamina',
  'moveSpeed', 'pickupRadius', 'fireBurnSlower', 'healing',
];

export const PERK_LABELS: Record<PerkId, { title: string; detail: string }> = {
  damage: { title: 'Heavy Blows', detail: '+18% melee & arrow damage' },
  attackSpeed: { title: 'Fast Hands', detail: '+12% attack speed' },
  maxHealth: { title: 'Tough Skin', detail: '+15 max health' },
  maxStamina: { title: 'Deep Breath', detail: '+18 max stamina' },
  moveSpeed: { title: 'Fleet Foot', detail: '+8% movement speed' },
  pickupRadius: { title: 'Long Reach', detail: '+0.35 pickup radius' },
  fireBurnSlower: { title: 'Dry Kindling', detail: 'Fire burns 18% slower' },
  healing: { title: 'Field Remedies', detail: '+20% berry & fire healing' },
};

export const CHARACTER_IDS: CharacterId[] = ['scout', 'lumberjack', 'medic', 'hunter'];

export type PersistentState = {
  bestScore: number;
  nightsSurvived: number;
  maxLevel: number;
  introSeen: boolean;
  tutorialDone: boolean;
  selectedCharacter: CharacterId;
  muted: boolean;
  volume: number;
  reducedMotion: boolean;
  screenShake: boolean;
  quality: 'low' | 'medium' | 'high' | 'ultra';
  music: number;
  sfx: number;
  cameraAngle: CameraAngleId;
};

const STORAGE_KEY = 'last-ember-progress';

const DEFAULT_STATE: PersistentState = {
  bestScore: 0,
  nightsSurvived: 0,
  maxLevel: 1,
  introSeen: false,
  tutorialDone: false,
  selectedCharacter: 'scout',
  muted: false,
  volume: 0.7,
  reducedMotion: false,
  screenShake: true,
  quality: 'high',
  music: 0.6,
  sfx: 0.8,
  cameraAngle: 'default',
};

export function loadProgress(): PersistentState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<PersistentState>;
    return { ...DEFAULT_STATE, ...parsed };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveProgress(state: PersistentState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

export function xpForLevel(level: number): number {
  // XP needed to advance from `level` to `level + 1`.
  return CONFIG.progression.xpBase + CONFIG.progression.xpStep * (level - 1);
}

export function totalXpForLevel(level: number): number {
  let total = 0;
  for (let current = 1; current < level; current += 1) total += xpForLevel(current);
  return total;
}

export function emptyPerks(): PerkStacks {
  return {
    damage: 0, attackSpeed: 0, maxHealth: 0, maxStamina: 0,
    moveSpeed: 0, pickupRadius: 0, fireBurnSlower: 0, healing: 0,
  };
}

export function characterUnlocked(id: CharacterId, progress: PersistentState): boolean {
  const spec = CONFIG.characters[id];
  return progress.nightsSurvived >= spec.unlockNights && progress.maxLevel >= spec.unlockLevel;
}

export function characterUnlockHint(id: CharacterId): string {
  const spec = CONFIG.characters[id];
  const parts: string[] = [];
  if (spec.unlockNights > 0) parts.push(`Survive ${spec.unlockNights} night${spec.unlockNights > 1 ? 's' : ''}`);
  if (spec.unlockLevel > 1) parts.push(`Reach level ${spec.unlockLevel}`);
  return parts.join(' and ');
}

export function drawPerkChoices(current: PerkStacks, rng: () => number): PerkId[] {
  const pool = PERK_IDS.filter((id) => current[id] < CONFIG.progression.perkMaxStacks);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}
