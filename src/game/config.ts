export const CONFIG = {
  arenaRadius: 19.5,
  dayDuration: 32,
  nightDuration: 28,
  victoryNights: 3,
  dawnBurnDuration: 3.2,

  player: {
    radius: 0.52,
    speed: 6.5,
    sprintSpeed: 9.4,
    acceleration: 15,
    staminaMax: 100,
    staminaDrain: 26,
    staminaRegen: 20,
    staminaRecoverThreshold: 25,
    dashStaminaCost: 18,
    dashSpeed: 16,
    dashDuration: 0.17,
    dashCooldown: 1.05,
    dashInvuln: 0.24,
    hitInvuln: 0.5,
    healthMax: 100,
    hungerMax: 100,
    hungerDrain: 0.62,
    starvationDamage: 2.2,
  },

  attack: {
    cooldown: 0.42,
    swingDuration: 0.24,
    range: 2.85,
    halfAngle: 1.02,
    damage: 30,
    knockback: 7.5,
  },

  fire: {
    fuelMax: 100,
    startFuel: 78,
    dayBurn: 0.32,
    nightBurn: 1.05,
    woodFuel: 22,
    feedInterval: 0.42,
    feedRadius: 2.9,
    burnRadius: 4.1,
    burnDamage: 18,
    minFuelForLight: 8,
  },

  resource: {
    woodPerLog: 1,
    berriesPerBush: 2,
    maxWoodOnGround: 12,
    maxBushes: 8,
    respawnInterval: 3.4,
    pickupRadius: 1.15,
    eatHunger: 26,
    eatHealth: 10,
  },

  infected: {
    shambler: { hp: 62, speed: 2.35, damage: 10, radius: 0.55, score: 10 },
    runner: { hp: 38, speed: 4.35, damage: 7, radius: 0.45, score: 15 },
    brute: { hp: 165, speed: 1.75, damage: 19, radius: 0.85, score: 30 },
    attackRange: 1.55,
    attackCooldown: 0.95,
    maxActive: 18,
    burnSlow: 0.55,
  },
};

export type InfectedKind = 'shambler' | 'runner' | 'brute';
