import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CharacterAssets, type ClipName } from '../assets/CharacterAssets';
import { CONFIG, type InfectedKind } from '../game/config';
import type { CircleObstacle } from './Player';
import { amazonHeight } from '../systems/AmazonTerrain';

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
  boss: { ...CONFIG.infected.boss, scale: 2.1, cloth: '#2b1c22', skin: '#6b5b56', eye: '#ff2244' },
};

function translated(geometry: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry {
  geometry.translate(x, y, z);
  return geometry;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const result = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!result) throw new Error('Failed to build infected geometry');
  return result;
}

const SHARED_GEOMETRY = {
  leg: merged([
    translated(new THREE.BoxGeometry(0.2, 0.55, 0.22), 0, -0.27, 0),
    translated(new THREE.BoxGeometry(0.23, 0.12, 0.32), 0, -0.52, 0.05),
  ]),
  arm: translated(new THREE.BoxGeometry(0.18, 0.56, 0.18), 0, -0.26, 0.1),
  upper: {
    shambler: merged([translated(new THREE.BoxGeometry(0.56, 0.72, 0.36), 0, 0.36, 0)]),
    runner: merged([translated(new THREE.BoxGeometry(0.5, 0.68, 0.34), 0, 0.34, 0)]),
    brute: merged([
      translated(new THREE.BoxGeometry(0.76, 0.72, 0.36), 0, 0.36, 0),
      translated(new THREE.BoxGeometry(0.94, 0.24, 0.44), 0, 0.62, 0),
    ]),
    boss: merged([
      translated(new THREE.BoxGeometry(0.9, 0.85, 0.46), 0, 0.42, 0),
      translated(new THREE.BoxGeometry(1.25, 0.28, 0.56), 0, 0.72, 0),
      translated(new THREE.ConeGeometry(0.1, 0.35, 5), -0.28, 1.12, 0.05),
      translated(new THREE.ConeGeometry(0.1, 0.35, 5), 0.28, 1.12, 0.05),
    ]),
  },
  head: new THREE.SphereGeometry(0.19, 8, 6),
  eyes: merged([
    translated(new THREE.BoxGeometry(0.07, 0.05, 0.04), -0.09, 0.92, 0.3),
    translated(new THREE.BoxGeometry(0.07, 0.05, 0.04), 0.09, 0.92, 0.3),
  ]),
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
  spawnTimer = 0;
  slamWindupTimer = 0;
  slamStarted = false;
  slamReady = false;
  slamCooldown = CONFIG.boss.slamCooldown;

  private readonly lower = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly clothMaterial: THREE.MeshStandardMaterial;
  private readonly skinMaterial: THREE.MeshStandardMaterial;
  private readonly eyeMaterial: THREE.MeshBasicMaterial;
  private readonly knockback = new THREE.Vector3();
  private readonly phase: number;
  private readonly scale: number;
  private readonly broad: number;
  private distanceWalked = 0;
  private animSpeed = 0;
  private yaw = 0;
  private assets: CharacterAssets | null = null;
  private glbRig: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private clipCurrent: { name: ClipName | null; action: THREE.AnimationAction | null } = {
    name: null, action: null,
  };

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
    this.broad = kind === 'brute' || kind === 'boss' ? 1.35 : 1;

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

    this.group.add(this.lower);
    this.lower.position.y = 0.55;
    this.leftLeg.position.set(0.16, 0, 0);
    this.rightLeg.position.set(-0.16, 0, 0);
    this.lower.add(this.leftLeg, this.rightLeg);
    for (const leg of [this.leftLeg, this.rightLeg]) {
      const mesh = new THREE.Mesh(SHARED_GEOMETRY.leg, this.clothMaterial);
      mesh.castShadow = true;
      leg.add(mesh);
    }

    this.upper.position.y = 0.55;
    this.group.add(this.upper);
    const torso = new THREE.Mesh(SHARED_GEOMETRY.upper[kind], this.clothMaterial);
    torso.castShadow = true;
    this.upper.add(torso);

    // Arms pivot at shoulders on the torso.
    this.leftArm.position.set(0.36 * this.broad, 0.56, 0.06);
    this.rightArm.position.set(-0.36 * this.broad, 0.56, 0.06);
    this.upper.add(this.leftArm, this.rightArm);
    for (const arm of [this.leftArm, this.rightArm]) {
      const mesh = new THREE.Mesh(SHARED_GEOMETRY.arm, this.clothMaterial);
      mesh.castShadow = true;
      arm.add(mesh);
    }

    const head = new THREE.Mesh(SHARED_GEOMETRY.head, this.skinMaterial);
    head.position.set(0, 0.92, 0.12);
    head.scale.set(1, 0.85, 0.8);
    head.castShadow = true;
    this.upper.add(head);

    const eyes = new THREE.Mesh(SHARED_GEOMETRY.eyes, this.eyeMaterial);
    this.upper.add(eyes);

    this.group.scale.setScalar(this.scale);
    this.group.visible = false;
  }

  attachAssets(assets: CharacterAssets): void {
    this.assets = assets;
    if (!assets.ready) return;
    const models: Record<InfectedKind, 'malePeasant' | 'femalePeasant' | 'maleRanger'> = {
      shambler: 'malePeasant', runner: 'femalePeasant', brute: 'maleRanger', boss: 'maleRanger',
    };
    const tints: Record<InfectedKind, number> = {
      shambler: 0x9aa884, runner: 0xc49a80, brute: 0x7b7078, boss: 0x8c2b35,
    };
    const rig = assets.createRig(models[this.kind], tints[this.kind]);
    rig.scale.setScalar(1.05);
    // Quaternius rigs face +Z, matching the group's movement direction.
    if (this.kind === 'boss') {
      rig.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const mat of materials) {
            if (mat instanceof THREE.MeshStandardMaterial) {
              mat.emissive.set('#9e1018');
              mat.emissiveIntensity = 0.55;
            }
          }
        }
      });
    }
    this.group.add(rig);
    this.glbRig = rig;
    this.lower.visible = false;
    this.upper.visible = false;
    this.mixer = new THREE.AnimationMixer(rig);
    this.clipCurrent = { name: null, action: null };
  }

  spawn(
    x: number,
    z: number,
    scaling: { hp: number; speed: number; damage: number } = { hp: 1, speed: 1, damage: 1 },
  ): void {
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
    this.slamWindupTimer = 0;
    this.slamStarted = false;
    this.slamReady = false;
    this.slamCooldown = CONFIG.boss.slamCooldown;
    this.dawnBurning = false;
    this.distanceWalked = 0;
    this.animSpeed = 0;
    this.spawnTimer = CONFIG.animation.infectedSpawnDuration;
    this.knockback.set(0, 0, 0);
    this.group.position.set(x, 0, z);
    this.group.rotation.set(0, 0, 0);
    this.group.scale.setScalar(this.scale * 0.15);
    this.mixer?.stopAllAction();
    this.clipCurrent = { name: null, action: null };
    this.group.visible = true;
    this.clothMaterial.emissive.set('#000000');
    this.skinMaterial.emissive.set('#000000');
    this.eyeMaterial.color.set(spec.eye);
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

  consumeSlamStarted(): boolean {
    if (!this.slamStarted) return false;
    this.slamStarted = false;
    return true;
  }

  consumeSlamReady(): boolean {
    if (!this.slamReady) return false;
    this.slamReady = false;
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
      this.deathTimer = CONFIG.animation.infectedDeathDuration;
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
  ): void {
    const pos = this.group.position;
    this.mixer?.update(delta);

    if (this.dying) {
      if (this.assets && this.mixer) this.assets.play(this.mixer, this.clipCurrent, 'death', { loop: false, reverse: true, fade: 0.12 });
      if (this.kind === 'boss' && this.glbRig) this.pulseBossCracks(elapsed);
      this.deathTimer = Math.max(0, this.deathTimer - delta);
      pos.addScaledVector(this.knockback, delta);
      this.knockback.multiplyScalar(Math.max(0, 1 - delta * 7));
      const t = 1 - this.deathTimer / CONFIG.animation.infectedDeathDuration;
      this.group.scale.setScalar(this.scale * (1 - t * 0.45));
      this.group.rotation.x = -t * 1.1;
      this.group.rotation.z = (this.phase % 2 === 0 ? 1 : -1) * t * 0.4;
      pos.y = -t * 0.25;
      if (this.deathTimer <= 0) this.group.visible = false;
      return;
    }
    if (!this.alive) return;

    this.hitFlash = Math.max(0, this.hitFlash - delta);
    this.spawnTimer = Math.max(0, this.spawnTimer - delta);
    if (this.windupTimer <= 0) {
      this.attackCooldown = Math.max(0, this.attackCooldown - delta);
    }
    if (burnedByFire) this.burnTime += delta;
    else this.burnTime = Math.max(0, this.burnTime - delta * 1.5);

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
    } else if (withinAttackRange && this.attackCooldown <= 0 && this.spawnTimer <= 0) {
      this.windupTimer = CONFIG.infected.windupDuration;
      this.windupStarted = true;
    }

    if (this.kind === 'boss') {
      this.slamCooldown = Math.max(0, this.slamCooldown - delta);
      if (this.slamWindupTimer > 0) {
        this.slamWindupTimer = Math.max(0, this.slamWindupTimer - delta);
        if (this.slamWindupTimer === 0) {
          this.slamReady = true;
          this.slamCooldown = CONFIG.boss.slamCooldown;
        }
      } else if (distance < CONFIG.boss.slamRadius && this.slamCooldown <= 0 && this.spawnTimer <= 0) {
        this.slamWindupTimer = CONFIG.boss.slamWindup;
        this.slamStarted = true;
      }
    }

    let moved = 0;
    if (!withinAttackRange && this.windupTimer <= 0 && this.spawnTimer <= 0) {
      const slow = burnedByFire ? CONFIG.infected.burnSlow : 1;
      const stepX = (dx / distance) * this.speed * slow + this.knockback.x;
      const stepZ = (dz / distance) * this.speed * slow + this.knockback.z;
      pos.x += stepX * delta;
      pos.z += stepZ * delta;
      moved = Math.hypot(stepX, stepZ) * delta;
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

    // Smooth turn toward the player.
    const targetYaw = Math.atan2(dx, dz);
    const diff = Math.atan2(Math.sin(targetYaw - this.yaw), Math.cos(targetYaw - this.yaw));
    this.yaw += diff * (1 - Math.exp(-CONFIG.animation.turnRate * 0.7 * delta));
    this.group.rotation.y = this.yaw;

    // Spawn rise, distance-driven walk cycle and attack wind-up.
    const spawnProgress = 1 - this.spawnTimer / CONFIG.animation.infectedSpawnDuration;
    this.group.position.y = amazonHeight(this.group.position.x, this.group.position.z);
    this.group.scale.setScalar(this.scale * (0.15 + 0.85 * THREE.MathUtils.smoothstep(spawnProgress, 0, 1)));
    const rise = this.spawnTimer > 0 ? -(1 - spawnProgress) * 0.65 : 0;

    this.distanceWalked += moved;
    const stride = Math.sin(this.distanceWalked * CONFIG.animation.strideFrequency + this.phase);
    const strideAmp = Math.min(1, moved / Math.max(0.001, this.speed * delta)) * 0.6;
    this.leftLeg.rotation.x = stride * strideAmp;
    this.rightLeg.rotation.x = -stride * strideAmp;
    this.upper.rotation.z = stride * strideAmp * 0.22;
    this.upper.rotation.x = this.kind === 'runner' ? 0.32 : this.kind === 'brute' ? 0.16 : 0.22;
    this.leftArm.rotation.x = (this.kind === 'runner' ? -0.6 : -0.3) - stride * strideAmp * 0.3;
    this.rightArm.rotation.x = (this.kind === 'runner' ? -0.6 : -0.3) + stride * strideAmp * 0.3;
    pos.y = rise + Math.abs(stride) * strideAmp * 0.05;

    if (this.slamWindupTimer > 0) {
      const windup = 1 - this.slamWindupTimer / CONFIG.boss.slamWindup;
      this.leftArm.rotation.x = -2.2 - windup * 0.7;
      this.rightArm.rotation.x = -2.2 - windup * 0.7;
      this.leftArm.rotation.z = 0.3 * windup;
      this.rightArm.rotation.z = -0.3 * windup;
      this.upper.rotation.x = -0.4 * windup;
      this.eyeMaterial.color.set('#ffdd55');
    } else if (this.windupTimer > 0) {
      const windup = 1 - this.windupTimer / CONFIG.infected.windupDuration;
      this.leftArm.rotation.x = -1.3 - windup * 0.9;
      this.rightArm.rotation.x = -1.3 - windup * 0.9;
      this.leftArm.rotation.z = 0.18 * windup;
      this.rightArm.rotation.z = -0.18 * windup;
      this.upper.rotation.x = -0.35 * windup;
      this.eyeMaterial.color.set('#ffe89e');
    } else {
      this.leftArm.rotation.z = 0;
      this.rightArm.rotation.z = 0;
      this.eyeMaterial.color.set(ARCHETYPES[this.kind].eye);
    }

    const burning = this.burnTime > 0.05 || this.dawnBurning;
    if (this.hitFlash > 0) {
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

    if (this.assets && this.mixer) {
      const clip: ClipName = this.windupTimer > 0 || this.slamWindupTimer > 0
        ? 'zombieAttack'
        : moved > 0.001 ? 'zombieWalk' : 'zombieIdle';
      const rawSpeed = moved > 0.001 ? moved / Math.max(0.001, delta) : 0;
      this.animSpeed += (rawSpeed - this.animSpeed) * (1 - Math.exp(-CONFIG.animation.locomotionSpeedLerp * delta));
      this.assets.play(this.mixer, this.clipCurrent, clip, {
        fade: clip === 'zombieAttack' ? 0.1 : 0.25,
        speed: clip === 'zombieWalk' ? this.animSpeed : undefined,
        refSpeed: this.speed,
      });
      if (this.kind === 'boss') this.pulseBossCracks(elapsed);
    }
  }

  private pulseBossCracks(elapsed: number): void {
    if (!this.glbRig) return;
    const pulse = 0.35 + Math.sin(elapsed * 5) * 0.25 + (this.slamWindupTimer > 0 ? 0.6 : 0);
    this.glbRig.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const mat of materials) {
          if (mat instanceof THREE.MeshStandardMaterial) mat.emissiveIntensity = pulse;
        }
      }
    });
  }

  dispose(): void {
    this.clothMaterial.dispose();
    this.skinMaterial.dispose();
    this.eyeMaterial.dispose();
  }
}
