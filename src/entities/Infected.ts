import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG, type InfectedKind } from '../game/config';
import type { CircleObstacle } from './Player';

type Archetype = {
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  score: number;
  scale: number;
  cloth: string;
  skin: string;
  eye: string;
};

const ARCHETYPES: Record<InfectedKind, Archetype> = {
  shambler: { ...CONFIG.infected.shambler, scale: 1, cloth: '#4b5648', skin: '#8e9a7c', eye: '#ff5c46' },
  runner: { ...CONFIG.infected.runner, scale: 0.88, cloth: '#6b4d44', skin: '#a8927c', eye: '#ffb03a' },
  brute: { ...CONFIG.infected.brute, scale: 1.48, cloth: '#3d3a42', skin: '#7b8472', eye: '#ff3b5c' },
};

function translated(geometry: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry {
  geometry.translate(x, y, z);
  return geometry;
}

function buildLowerGeometry(): THREE.BufferGeometry {
  const parts = [
    translated(new THREE.BoxGeometry(0.2, 0.55, 0.22), -0.16, 0.28, 0),
    translated(new THREE.BoxGeometry(0.2, 0.55, 0.22), 0.16, 0.28, 0),
    translated(new THREE.BoxGeometry(0.23, 0.12, 0.32), -0.16, 0.06, 0.05),
    translated(new THREE.BoxGeometry(0.23, 0.12, 0.32), 0.16, 0.06, 0.05),
  ];
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('Failed to build infected lower geometry');
  return merged;
}

function buildUpperGeometry(kind: InfectedKind): THREE.BufferGeometry {
  const broad = kind === 'brute' ? 1.35 : 1;
  const armReach = kind === 'runner' ? 0.5 : 0.38;
  const parts = [
    translated(new THREE.BoxGeometry(0.56 * broad, 0.72, 0.36), 0, 0.36, 0),
    translated(new THREE.BoxGeometry(0.18 * broad, 0.56, 0.18), -0.36 * broad, 0.28, armReach),
    translated(new THREE.BoxGeometry(0.18 * broad, 0.56, 0.18), 0.36 * broad, 0.28, armReach),
    translated(new THREE.SphereGeometry(0.23, 10, 8), 0, 0.92, 0.08),
  ];
  if (kind === 'brute') {
    parts.push(translated(new THREE.BoxGeometry(0.94, 0.24, 0.44), 0, 0.62, 0));
  }
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('Failed to build infected upper geometry');
  return merged;
}

function buildEyeGeometry(): THREE.BufferGeometry {
  const parts = [
    translated(new THREE.BoxGeometry(0.07, 0.05, 0.04), -0.09, 0.95, 0.28),
    translated(new THREE.BoxGeometry(0.07, 0.05, 0.04), 0.09, 0.95, 0.28),
  ];
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('Failed to build infected eye geometry');
  return merged;
}

const SHARED_GEOMETRY = {
  lower: buildLowerGeometry(),
  shambler: buildUpperGeometry('shambler'),
  runner: buildUpperGeometry('runner'),
  brute: buildUpperGeometry('brute'),
  eyes: buildEyeGeometry(),
  head: new THREE.SphereGeometry(0.19, 8, 6),
};

export class Infected {
  readonly group = new THREE.Group();
  readonly kind: InfectedKind;
  readonly radius: number;
  readonly score: number;

  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  alive = true;
  dying = false;
  deathTimer = 0;
  hitFlash = 0;
  burnTime = 0;
  attackCooldown = 0;
  windupTimer = 0;
  attackReady = false;
  windupStarted = false;
  dawnBurning = false;

  private readonly lower: THREE.Mesh;
  private readonly upper: THREE.Group;
  private readonly clothMaterial: THREE.MeshStandardMaterial;
  private readonly skinMaterial: THREE.MeshStandardMaterial;
  private readonly eyeMaterial: THREE.MeshBasicMaterial;
  private readonly knockback = new THREE.Vector3();
  private readonly phase: number;
  private readonly scale: number;

  constructor(kind: InfectedKind, phaseSeed: number) {
    const spec = ARCHETYPES[kind];
    this.kind = kind;
    this.hp = spec.hp;
    this.maxHp = spec.hp;
    this.speed = spec.speed;
    this.damage = spec.damage;
    this.radius = spec.radius;
    this.score = spec.score;
    this.scale = spec.scale;
    this.phase = phaseSeed;

    this.clothMaterial = new THREE.MeshStandardMaterial({
      color: spec.cloth,
      roughness: 0.9,
      metalness: 0.02,
      emissive: '#000000',
    });
    this.skinMaterial = new THREE.MeshStandardMaterial({
      color: spec.skin,
      roughness: 0.85,
      emissive: '#000000',
    });
    this.eyeMaterial = new THREE.MeshBasicMaterial({ color: spec.eye });

    this.lower = new THREE.Mesh(SHARED_GEOMETRY.lower, this.clothMaterial);
    this.lower.castShadow = true;
    this.group.add(this.lower);

    this.upper = new THREE.Group();
    this.upper.position.y = 0.55;
    this.group.add(this.upper);

    const torso = new THREE.Mesh(SHARED_GEOMETRY[kind], this.clothMaterial);
    torso.castShadow = true;
    this.upper.add(torso);

    const eyes = new THREE.Mesh(SHARED_GEOMETRY.eyes, this.eyeMaterial);
    this.upper.add(eyes);

    // Head highlight mesh makes infected readable against dark trees at night.
    const head = new THREE.Mesh(SHARED_GEOMETRY.head, this.skinMaterial);
    head.position.set(0, 0.92, 0.16);
    head.scale.set(1, 0.85, 0.8);
    this.upper.add(head);

    this.group.scale.setScalar(this.scale);
    this.group.visible = false;
  }

  spawn(x: number, z: number, scaling: { hp: number; speed: number; damage: number } = { hp: 1, speed: 1, damage: 1 }): void {
    const spec = ARCHETYPES[this.kind];
    this.maxHp = spec.hp * scaling.hp;
    this.hp = this.maxHp;
    this.speed = spec.speed * scaling.speed;
    this.damage = spec.damage * scaling.damage;
    this.alive = true;
    this.dying = false;
    this.deathTimer = 0;
    this.hitFlash = 0;
    this.burnTime = 0;
    this.attackCooldown = 0;
    this.windupTimer = 0;
    this.attackReady = false;
    this.windupStarted = false;
    this.dawnBurning = false;
    this.knockback.set(0, 0, 0);
    this.group.position.set(x, 0, z);
    this.group.rotation.set(0, 0, 0);
    this.group.scale.setScalar(this.scale);
    this.group.visible = true;
    this.clothMaterial.emissive.set('#000000');
    this.skinMaterial.emissive.set('#000000');
    this.eyeMaterial.color.set(ARCHETYPES[this.kind].eye);
  }

  consumeWindupStarted(): boolean {
    if (!this.windupStarted) return false;
    this.windupStarted = false;
    return true;
  }

  consumeAttackReady(): boolean {
    if (!this.attackReady) return false;
    this.attackReady = false;
    return true;
  }

  takeDamage(amount: number, pushX: number, pushZ: number, pushStrength: number): boolean {
    if (!this.alive) return false;
    this.hp -= amount;
    this.hitFlash = 0.14;
    this.knockback.set(pushX, 0, pushZ).normalize().multiplyScalar(pushStrength);
    if (this.hp <= 0) {
      this.alive = false;
      this.dying = true;
      this.deathTimer = 0.5;
      this.eyeMaterial.color.set('#2b2b2b');
      return true;
    }
    return false;
  }

  update(
    delta: number,
    elapsed: number,
    target: THREE.Vector3,
    obstacles: CircleObstacle[],
    burnedByFire: boolean,
  ): boolean {
    const pos = this.group.position;

    if (this.dying) {
      this.deathTimer -= delta;
      pos.addScaledVector(this.knockback, delta);
      this.knockback.multiplyScalar(Math.max(0, 1 - delta * 7));
      const t = Math.max(0, this.deathTimer / 0.5);
      this.group.scale.setScalar(this.scale * t);
      this.group.rotation.z = (1 - t) * 0.9;
      if (this.deathTimer <= 0) this.group.visible = false;
      return false;
    }
    if (!this.alive) return false;

    this.hitFlash = Math.max(0, this.hitFlash - delta);
    if (this.windupTimer <= 0) {
      this.attackCooldown = Math.max(0, this.attackCooldown - delta);
    }

    if (burnedByFire) {
      this.burnTime += delta;
    } else {
      this.burnTime = Math.max(0, this.burnTime - delta * 1.5);
    }

    const dx = target.x - pos.x;
    const dz = target.z - pos.z;
    const distance = Math.hypot(dx, dz) || 1;
    const stopDistance = CONFIG.infected.attackRange + CONFIG.player.radius + this.radius * 0.4;
    const withinAttackRange = distance <= stopDistance;

    if (this.windupTimer > 0) {
      this.windupTimer = Math.max(0, this.windupTimer - delta);
      if (this.windupTimer === 0) {
        this.attackCooldown = CONFIG.infected.attackCooldown;
        this.attackReady = true;
      }
    } else if (withinAttackRange && this.attackCooldown <= 0) {
      this.windupTimer = CONFIG.infected.windupDuration;
      this.windupStarted = true;
    }

    if (!withinAttackRange && this.windupTimer <= 0) {
      const slow = burnedByFire ? CONFIG.infected.burnSlow : 1;
      pos.x += ((dx / distance) * this.speed * slow + this.knockback.x) * delta;
      pos.z += ((dz / distance) * this.speed * slow + this.knockback.z) * delta;
    } else {
      pos.x += this.knockback.x * delta;
      pos.z += this.knockback.z * delta;
    }
    this.knockback.multiplyScalar(Math.max(0, 1 - delta * 8));

    for (const obstacle of obstacles) {
      const ox = pos.x - obstacle.x;
      const oz = pos.z - obstacle.z;
      const minDist = obstacle.radius + this.radius;
      const d2 = ox * ox + oz * oz;
      if (d2 < minDist * minDist && d2 > 0.00001) {
        const d = Math.sqrt(d2);
        const push = (minDist - d) / d;
        pos.x += ox * push;
        pos.z += oz * push;
      }
    }

    this.group.rotation.y = Math.atan2(dx, dz);

    const gait = elapsed * (this.kind === 'runner' ? 11 : 5.5) + this.phase;
    this.upper.rotation.z = Math.sin(gait) * (this.kind === 'runner' ? 0.08 : 0.16);
    this.upper.rotation.x = this.kind === 'runner' ? 0.32 : this.kind === 'brute' ? 0.16 : 0.22;
    this.lower.rotation.x = Math.sin(gait) * 0.28;
    pos.y = Math.abs(Math.sin(gait)) * 0.05;

    if (this.windupTimer > 0) {
      const progress = 1 - this.windupTimer / CONFIG.infected.windupDuration;
      this.upper.rotation.x = -0.5 - progress * 0.4;
      this.upper.rotation.z = 0;
      this.eyeMaterial.color.set('#ffe89e');
    } else {
      this.eyeMaterial.color.set(ARCHETYPES[this.kind].eye);
    }

    const burning = this.burnTime > 0.05 || this.dawnBurning;
    const flash = this.hitFlash > 0;
    if (flash) {
      this.clothMaterial.emissive.set('#ffffff');
      this.skinMaterial.emissive.set('#ffffff');
    } else if (burning) {
      const flicker = 0.45 + Math.sin(elapsed * 24 + this.phase) * 0.2;
      this.clothMaterial.emissive.setRGB(flicker, flicker * 0.25, 0);
      this.skinMaterial.emissive.setRGB(flicker * 0.8, flicker * 0.2, 0);
    } else {
      this.clothMaterial.emissive.set('#000000');
      this.skinMaterial.emissive.set('#000000');
    }

    return withinAttackRange;
  }

  dispose(): void {
    this.clothMaterial.dispose();
    this.skinMaterial.dispose();
    this.eyeMaterial.dispose();
  }
}
