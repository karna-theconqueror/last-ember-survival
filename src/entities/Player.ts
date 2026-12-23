import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { InputController } from '../core/InputController';

export type CircleObstacle = { x: number; z: number; radius: number };

export class Player {
  readonly group = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  readonly facing = new THREE.Vector2(0, 1);

  health = CONFIG.player.healthMax;
  hunger = CONFIG.player.hungerMax;
  stamina = CONFIG.player.staminaMax;
  exhausted = false;
  wood = 0;
  berries = 0;

  dashTimer = 0;
  dashCooldown = 0;
  invulnTimer = 0;
  attackCooldown = 0;
  swingTimer = 0;
  hurtFlash = 0;
  isMoving = false;

  private readonly move = new THREE.Vector2();
  private readonly targetVelocity = new THREE.Vector3();
  private readonly dashDir = new THREE.Vector2(0, 1);
  private readonly materialCache: THREE.MeshStandardMaterial[] = [];
  private readonly batPivot = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly bodyRoot = new THREE.Group();

  constructor() {
    const mat = (color: string, roughness = 0.78, metalness = 0.04) => {
      const material = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.materialCache.push(material);
      return material;
    };

    const jacket = mat('#c98a42');
    const pants = mat('#394038');
    const skin = mat('#d8a47e');
    const dark = mat('#272b2a');
    const pack = mat('#5b4b35');
    const hat = mat('#3f4a3c');
    const batWood = mat('#8b5a34', 0.65);
    const metal = mat('#9aa8a6', 0.38, 0.6);

    this.group.add(this.bodyRoot);

    // Boots and legs
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.48, 0.24), pants);
      leg.position.set(side * 0.17, 0.32, 0);
      leg.castShadow = true;
      this.bodyRoot.add(leg);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.34), dark);
      boot.position.set(side * 0.17, 0.08, 0.04);
      boot.castShadow = true;
      this.bodyRoot.add(boot);
    }

    // Torso, backpack, scarf
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.42), jacket);
    torso.position.y = 0.92;
    torso.castShadow = true;
    this.bodyRoot.add(torso);

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.58, 0.28), pack);
    backpack.position.set(0, 0.96, -0.33);
    backpack.castShadow = true;
    this.bodyRoot.add(backpack);

    const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.56, 8), mat('#8a6b46'));
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, 1.29, -0.34);
    bedroll.castShadow = true;
    this.bodyRoot.add(bedroll);

    const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.13, 0.46), mat('#a63d33'));
    scarf.position.y = 1.27;
    this.bodyRoot.add(scarf);

    // Head + cap
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skin);
    head.position.y = 1.5;
    head.castShadow = true;
    this.bodyRoot.add(head);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.16, 12), hat);
    cap.position.y = 1.68;
    cap.castShadow = true;
    this.bodyRoot.add(cap);

    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.24), hat);
    brim.position.set(0, 1.62, 0.2);
    this.bodyRoot.add(brim);

    // Left arm
    this.leftArm.position.set(-0.43, 1.18, 0);
    this.bodyRoot.add(this.leftArm);
    const leftSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.52, 0.2), jacket);
    leftSleeve.position.y = -0.24;
    leftSleeve.castShadow = true;
    this.leftArm.add(leftSleeve);

    // Right arm + bat pivot
    this.batPivot.position.set(0.43, 1.18, 0);
    this.bodyRoot.add(this.batPivot);
    const rightSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.46, 0.2), jacket);
    rightSleeve.position.y = -0.21;
    rightSleeve.castShadow = true;
    this.batPivot.add(rightSleeve);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), skin);
    hand.position.set(0, -0.46, 0.02);
    this.batPivot.add(hand);

    const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.035, 1.15, 8), batWood);
    bat.position.set(0, -0.42, 0.55);
    bat.rotation.x = Math.PI / 2;
    bat.castShadow = true;
    this.batPivot.add(bat);

    const batTip = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.055, 0.28, 8), metal);
    batTip.position.set(0, -0.42, 1.06);
    batTip.rotation.x = Math.PI / 2;
    this.batPivot.add(batTip);

    // Ground contact shadow disc for readability in dark scenes
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 24),
      new THREE.MeshBasicMaterial({ color: '#0d130e', transparent: true, opacity: 0.35, depthWrite: false }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.025;
    this.group.add(disc);
  }

  reset(): void {
    this.health = CONFIG.player.healthMax;
    this.hunger = CONFIG.player.hungerMax;
    this.stamina = CONFIG.player.staminaMax;
    this.exhausted = false;
    this.wood = 0;
    this.berries = 0;
    this.velocity.set(0, 0, 0);
    this.facing.set(0, 1);
    this.group.position.set(0, 0, 3.2);
    this.group.rotation.y = Math.PI;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.invulnTimer = 0;
    this.attackCooldown = 0;
    this.swingTimer = 0;
    this.hurtFlash = 0;
    this.isMoving = false;
    this.bodyRoot.visible = true;
  }

  tryDash(move: THREE.Vector2): boolean {
    if (
      this.dashCooldown > 0 ||
      this.dashTimer > 0 ||
      this.stamina < CONFIG.player.dashStaminaCost
    ) {
      return false;
    }
    this.dashDir.copy(move);
    if (this.dashDir.lengthSq() < 0.01) this.dashDir.copy(this.facing);
    else this.dashDir.normalize();
    this.dashTimer = CONFIG.player.dashDuration;
    this.dashCooldown = CONFIG.player.dashCooldown;
    this.invulnTimer = Math.max(this.invulnTimer, CONFIG.player.dashInvuln);
    this.stamina = Math.max(0, this.stamina - CONFIG.player.dashStaminaCost);
    if (this.stamina <= 0) this.exhausted = true;
    return true;
  }

  tryAttack(): boolean {
    if (this.attackCooldown > 0) return false;
    this.attackCooldown = CONFIG.attack.cooldown;
    this.swingTimer = CONFIG.attack.swingDuration;
    return true;
  }

  eat(): boolean {
    if (this.berries <= 0 || (this.hunger >= CONFIG.player.hungerMax && this.health >= CONFIG.player.healthMax)) {
      return false;
    }
    this.berries -= 1;
    this.hunger = Math.min(CONFIG.player.hungerMax, this.hunger + CONFIG.resource.eatHunger);
    this.health = Math.min(CONFIG.player.healthMax, this.health + CONFIG.resource.eatHealth);
    return true;
  }

  takeDamage(amount: number): boolean {
    if (this.invulnTimer > 0 || this.health <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.invulnTimer = CONFIG.player.hitInvuln;
    this.hurtFlash = 0.45;
    return true;
  }

  update(
    delta: number,
    elapsed: number,
    input: InputController,
    aim: THREE.Vector2,
    obstacles: CircleObstacle[],
  ): void {
    this.dashCooldown = Math.max(0, this.dashCooldown - delta);
    this.dashTimer = Math.max(0, this.dashTimer - delta);
    this.invulnTimer = Math.max(0, this.invulnTimer - delta);
    this.attackCooldown = Math.max(0, this.attackCooldown - delta);
    this.swingTimer = Math.max(0, this.swingTimer - delta);
    this.hurtFlash = Math.max(0, this.hurtFlash - delta);

    // Facing follows mouse/movement aim so melee strikes go where the player looks.
    if (aim.lengthSq() > 0.01) {
      this.facing.copy(aim).normalize();
      this.group.rotation.y = Math.atan2(this.facing.x, this.facing.y);
    }

    input.readMovement(this.move);
    if (this.exhausted && this.stamina >= CONFIG.player.staminaRecoverThreshold) {
      this.exhausted = false;
    }
    const wantsSprint =
      !this.exhausted && input.isSprintHeld() && this.move.lengthSq() > 0.05 && this.stamina > 1;
    const sprintFactor =
      wantsSprint && this.dashTimer <= 0 ? CONFIG.player.sprintSpeed / CONFIG.player.speed : 1;

    if (wantsSprint && this.dashTimer <= 0) {
      this.stamina = Math.max(0, this.stamina - CONFIG.player.staminaDrain * delta);
      if (this.stamina <= 0) this.exhausted = true;
    } else {
      this.stamina = Math.min(
        CONFIG.player.staminaMax,
        this.stamina + CONFIG.player.staminaRegen * delta,
      );
    }

    if (this.dashTimer > 0) {
      this.targetVelocity.set(this.dashDir.x, 0, this.dashDir.y).multiplyScalar(CONFIG.player.dashSpeed);
    } else {
      this.targetVelocity
        .set(this.move.x, 0, this.move.y)
        .multiplyScalar(CONFIG.player.speed * sprintFactor);
    }

    const smoothing = 1 - Math.exp(-CONFIG.player.acceleration * delta);
    this.velocity.lerp(this.targetVelocity, smoothing);
    this.group.position.addScaledVector(this.velocity, delta);

    // Arena boundary + circular obstacle resolution
    const pos = this.group.position;
    const maxR = CONFIG.arenaRadius - CONFIG.player.radius;
    const distFromCenter = Math.hypot(pos.x, pos.z);
    if (distFromCenter > maxR) {
      const scale = maxR / distFromCenter;
      pos.x *= scale;
      pos.z *= scale;
    }
    for (const obstacle of obstacles) {
      const dx = pos.x - obstacle.x;
      const dz = pos.z - obstacle.z;
      const minDist = obstacle.radius + CONFIG.player.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDist * minDist && d2 > 0.00001) {
        const d = Math.sqrt(d2);
        const push = (minDist - d) / d;
        pos.x += dx * push;
        pos.z += dz * push;
      }
    }

    this.isMoving = this.velocity.lengthSq() > 0.4;

    // Procedural movement + swing + hit flash animation
    const stride = this.isMoving ? Math.sin(elapsed * (wantsSprint ? 14 : 10)) : 0;
    this.bodyRoot.position.y = Math.abs(stride) * 0.045;
    this.leftArm.rotation.x = -stride * 0.45;

    if (this.swingTimer > 0) {
      const t = 1 - this.swingTimer / CONFIG.attack.swingDuration;
      // Wind up right, sweep across front, recover
      this.batPivot.rotation.y = -1.35 + Math.sin(t * Math.PI) * 2.5;
      this.batPivot.rotation.x = -0.35 - Math.sin(t * Math.PI) * 0.45;
      this.bodyRoot.rotation.y = -Math.sin(t * Math.PI) * 0.28;
    } else {
      this.batPivot.rotation.y *= Math.max(0, 1 - delta * 12);
      this.batPivot.rotation.x *= Math.max(0, 1 - delta * 12);
      this.bodyRoot.rotation.y *= Math.max(0, 1 - delta * 12);
    }

    const flash = this.hurtFlash > 0 && Math.floor(elapsed * 22) % 2 === 0;
    this.bodyRoot.visible = !flash;
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    for (const material of this.materialCache) material.dispose();
  }
}
