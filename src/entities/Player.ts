import * as THREE from 'three';
import { CharacterAssets, type ClipName, type RigModel } from '../assets/CharacterAssets';
import { CONFIG } from '../game/config';
import type { CharacterId, PerkStacks } from '../game/progression';
import type { InputController } from '../core/InputController';
import { amazonHeight } from '../systems/AmazonTerrain';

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
  stone = 0;
  fiber = 0;
  spear = false;
  stoneAxe = false;
  hasBow = false;

  character: CharacterId = 'scout';
  maxHealth = CONFIG.player.healthMax;
  maxStamina = CONFIG.player.staminaMax;
  speedMultiplier = 1;
  terrainFactor = 1;
  inWater = false;
  damageMultiplier = 1;
  dodgeCooldownMultiplier = 1;
  extraWood = 0;
  berryHealBonus = 0;
  fireHealPerSec = 0;
  arrowsMax = 0;
  arrows = 0;
  pickupRadiusBonus = 0;
  fireBurnMultiplier = 1;
  healingMultiplier = 1;
  bowDraw = 0;

  dashTimer = 0;
  dashCooldown = 0;
  invulnTimer = 0;
  attackCooldown = 0;
  swingTimer = 0;
  swingHitPending = false;
  hurtFlash = 0;
  isMoving = false;
  dead = false;

  private readonly move = new THREE.Vector2();
  private readonly targetVelocity = new THREE.Vector3();
  private readonly dashDir = new THREE.Vector2(0, 1);
  private readonly materialCache: THREE.MeshStandardMaterial[] = [];
  private readonly bodyRoot = new THREE.Group();
  private readonly torsoPivot = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly jacketMat: THREE.MeshStandardMaterial;
  private readonly hatMat: THREE.MeshStandardMaterial;
  private readonly packMat: THREE.MeshStandardMaterial;
  characterModel: RigModel | 'procedural' = 'procedural';
  private readonly batGroup = new THREE.Group();
  private readonly axeGroup = new THREE.Group();
  private readonly spearGroup = new THREE.Group();
  private readonly bowGroup = new THREE.Group();
  weaponKind: 'bat' | 'axe' | 'spear' | 'bow' = 'bat';
  weaponDamage = 1;
  weaponReach = 2.85;
  private assets: CharacterAssets | null = null;
  private glbRig: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private readonly locomotionPivot = new THREE.Group();
  private animSpeed = 0;
  private sprintingClip = false;
  private clipCurrent: { name: ClipName | null; action: THREE.AnimationAction | null } = {
    name: null, action: null,
  };

  private distanceWalked = 0;
  private stridePhase = 0;
  private walkBlend = 0;
  private sprintBlend = 0;
  private eatTimer = 0;
  private actionAnimTimer = 0;
  private actionAnimClip: ClipName | null = null;
  private pickupTimer = 0;
  private hurtTimer = 0;
  private deathTimer = 0;
  private yaw = Math.PI;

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
    this.jacketMat = jacket;
    this.hatMat = hat;
    this.packMat = pack;
    const batWood = mat('#8b5a34', 0.65);
    const metal = mat('#9aa8a6', 0.38, 0.6);

    this.group.add(this.bodyRoot);

    // Legs pivot at the hips (y = 0.62), upper body pivots at the same waist.
    this.leftLeg.position.set(0.17, 0.62, 0);
    this.rightLeg.position.set(-0.17, 0.62, 0);
    this.bodyRoot.add(this.leftLeg, this.rightLeg);
    for (const leg of [this.leftLeg, this.rightLeg]) {
      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.48, 0.24), pants);
      shin.position.y = -0.26;
      shin.castShadow = true;
      leg.add(shin);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.34), dark);
      boot.position.set(0, -0.54, 0.04);
      boot.castShadow = true;
      leg.add(boot);
    }

    this.torsoPivot.position.y = 0.62;
    this.bodyRoot.add(this.torsoPivot);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.42), jacket);
    torso.position.y = 0.3;
    torso.castShadow = true;
    this.torsoPivot.add(torso);

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.58, 0.28), pack);
    backpack.position.set(0, 0.34, -0.33);
    backpack.castShadow = true;
    this.torsoPivot.add(backpack);

    const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.56, 8), mat('#8a6b46'));
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, 0.67, -0.34);
    bedroll.castShadow = true;
    this.torsoPivot.add(bedroll);

    const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.13, 0.46), mat('#a63d33'));
    scarf.position.y = 0.65;
    this.torsoPivot.add(scarf);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skin);
    head.position.y = 0.88;
    head.castShadow = true;
    this.torsoPivot.add(head);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.16, 12), hat);
    cap.position.y = 1.06;
    cap.castShadow = true;
    this.torsoPivot.add(cap);

    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.24), hat);
    brim.position.set(0, 1.0, 0.2);
    this.torsoPivot.add(brim);

    // Arms pivot at the shoulders; right hand is local -X when facing +Z.
    this.leftArm.position.set(0.43, 0.56, 0);
    this.rightArm.position.set(-0.43, 0.56, 0);
    this.torsoPivot.add(this.leftArm, this.rightArm);

    const leftSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.52, 0.2), jacket);
    leftSleeve.position.y = -0.24;
    leftSleeve.castShadow = true;
    this.leftArm.add(leftSleeve);

    const rightSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.46, 0.2), jacket);
    rightSleeve.position.y = -0.21;
    rightSleeve.castShadow = true;
    this.rightArm.add(rightSleeve);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), skin);
    hand.position.set(0, -0.46, 0.02);
    this.rightArm.add(hand);

    // Weapons are built in hand-bone local space: +Y toward the wrist, -Y toward the
    // fingers (down at rest), +Z forward. Handles pass through the fist at the origin.
    this.rightArm.add(this.batGroup, this.axeGroup);
    const gripTape = mat('#3c2a1d', 0.95);

    const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.032, 0.92, 10), batWood);
    bat.position.set(0, -0.40, 0);
    bat.castShadow = true;
    this.batGroup.add(bat);
    const batGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.036, 0.22, 10), gripTape);
    batGrip.position.set(0, 0.02, 0);
    this.batGroup.add(batGrip);
    const batCap = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.062, 0.07, 10), metal);
    batCap.position.set(0, -0.86, 0);
    this.batGroup.add(batCap);
    for (const y of [-0.62, -0.74]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.018, 10), metal);
      band.position.set(0, y, 0);
      this.batGroup.add(band);
    }

    const axeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.88, 8), batWood);
    axeHandle.position.set(0, -0.36, 0);
    axeHandle.castShadow = true;
    this.axeGroup.add(axeHandle);
    const axeGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.20, 8), gripTape);
    axeGrip.position.set(0, 0.03, 0);
    this.axeGroup.add(axeGrip);
    const axeSocket = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.22, 0.12), metal);
    axeSocket.position.set(0, -0.73, 0.02);
    axeSocket.castShadow = true;
    this.axeGroup.add(axeSocket);
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, -0.14);
    bladeShape.lineTo(0.26, -0.19);
    bladeShape.quadraticCurveTo(0.35, 0, 0.26, 0.19);
    bladeShape.lineTo(0, 0.14);
    bladeShape.closePath();
    const axeBlade = new THREE.Mesh(
      new THREE.ExtrudeGeometry(bladeShape, { depth: 0.045, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 }),
      metal,
    );
    axeBlade.position.set(0, -0.73, 0.02);
    axeBlade.rotation.y = -Math.PI / 2; // blade flares toward +Z (forward)
    axeBlade.castShadow = true;
    this.axeGroup.add(axeBlade);
    this.axeGroup.visible = false;

    // Survival spear: long haft + flaked stone head, held in the right hand.
    this.rightArm.add(this.spearGroup);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.65, 7), batWood);
    shaft.position.set(0, -0.58, 0);
    shaft.castShadow = true;
    this.spearGroup.add(shaft);
    const spearWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.18, 8), gripTape);
    spearWrap.position.set(0, 0.02, 0);
    this.spearGroup.add(spearWrap);
    const spearHead = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 5), metal);
    spearHead.position.set(0, -1.50, 0);
    spearHead.rotation.x = Math.PI;
    spearHead.castShadow = true;
    this.spearGroup.add(spearHead);
    this.spearGroup.visible = false;

    // Hunter bow in the left hand: vertical limbs in the YZ plane, string behind (+Z forward).
    this.leftArm.add(this.bowGroup);
    const bowWood = mat('#6c4327', 0.7);
    const bowMat = new THREE.MeshStandardMaterial({ color: '#b9a37a', roughness: 0.85 });
    for (const dir of [1, -1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0.02),
        new THREE.Vector3(0, dir * 0.24, 0.09),
        new THREE.Vector3(0, dir * 0.48, 0.05),
        new THREE.Vector3(0, dir * 0.64, -0.06),
      ]);
      const limb = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.022, 6, false), bowWood);
      limb.castShadow = true;
      this.bowGroup.add(limb);
    }
    const bowGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.18, 8), gripTape);
    this.bowGroup.add(bowGrip);
    const bowString = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1.28, 4), bowMat);
    bowString.position.set(0, 0, -0.06);
    this.bowGroup.add(bowString);
    const arrowShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 5), bowMat);
    arrowShaft.rotation.x = Math.PI / 2;
    arrowShaft.position.set(0, 0, 0.28);
    this.bowGroup.add(arrowShaft);
    const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 5), metal);
    arrowHead.rotation.x = Math.PI / 2;
    arrowHead.position.set(0, 0, 0.67);
    this.bowGroup.add(arrowHead);
    this.bowGroup.visible = false;

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 24),
      new THREE.MeshBasicMaterial({ color: '#0d130e', transparent: true, opacity: 0.35, depthWrite: false }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.025;
    this.group.add(disc);
  }

  attachAssets(assets: CharacterAssets): void {
    this.assets = assets;
    if (assets.ready) this.rebuildGlbRig();
  }

  private rebuildGlbRig(): void {
    if (!this.assets?.ready) return;
    if (this.glbRig) this.locomotionPivot.remove(this.glbRig);
    const models: Record<CharacterId, RigModel> = {
      scout: 'maleRanger',
      lumberjack: 'malePeasant',
      medic: 'femaleRanger',
      hunter: 'femaleRanger',
    };
    const tints: Record<CharacterId, number> = {
      scout: 0xfff0dc,
      lumberjack: 0xf0c8a8,
      medic: 0xf6f6ff,
      hunter: 0xd6e8d0,
    };
    const styles: Record<CharacterId, import('../assets/CharacterAssets').RigOptions> = {
      scout: {
        hood: false, head: 'male', hair: 'Male_Hair', beard: 'Male_Beard',
        jacket: 'brown', backpack: true,
      },
      lumberjack: {
        hood: false, head: 'male', hair: 'Male_Hair', beard: 'Male_Beard',
        outfitTint: 0xa86a48,
      },
      medic: {
        hood: false, head: 'female', hair: 'Female_Hair',
        jacket: 'red', heartBadge: true,
      },
      hunter: { hood: true },
    };
    this.characterModel = models[this.character];
    const rig = this.assets.createRig(models[this.character], tints[this.character], styles[this.character]);
    rig.scale.setScalar(1.05);
    // Quaternius rigs face +Z, which already matches the game's group-local forward.
    this.locomotionPivot.rotation.set(0, 0, 0);
    this.equipWeapon(this.weaponKind, rig);
    this.locomotionPivot.add(rig);
    this.group.add(this.locomotionPivot);
    this.glbRig = rig;
    this.mixer = new THREE.AnimationMixer(rig);
    this.clipCurrent = { name: null, action: null };
    this.bodyRoot.visible = false; // Hide procedural fallback while real GLB is active.
  }

  /** Equip a weapon on the correct hand of the current GLB rig (or procedural fallback). */
  equipWeapon(kind: 'bat' | 'axe' | 'spear' | 'bow', rig?: THREE.Group | null): void {
    this.weaponKind = kind;
    this.weaponDamage = kind === 'spear' ? 1.45 : kind === 'axe' && this.character === 'lumberjack' ? 1.3 : 1;
    this.weaponReach = kind === 'spear' ? 3.5 : CONFIG.attack.range;
    const groups = {
      bat: this.batGroup, axe: this.axeGroup, spear: this.spearGroup, bow: this.bowGroup,
    };
    const targetRig = rig ?? this.glbRig;
    for (const [key, group] of Object.entries(groups) as Array<[keyof typeof groups, THREE.Group]>) {
      const active = key === kind;
      group.visible = active;
      if (group.parent) group.parent.remove(group);
      if (active) {
        const hand = targetRig
          ? this.assets?.getHandBone(targetRig, key === 'bow' ? 'l' : 'r')
          : null;
        const host = hand ?? (key === 'bow' ? this.leftArm : this.rightArm);
        host.add(group);
        const grip = CONFIG.weaponGrips[key];
        group.position.set(grip.position[0], grip.position[1], grip.position[2]);
        group.rotation.set(grip.rotation[0], grip.rotation[1], grip.rotation[2]);
        group.scale.setScalar(grip.scale);
      }
    }
  }

  setModelVisible(visible: boolean): void {
    this.locomotionPivot.visible = visible;
    this.bodyRoot.visible = visible && !this.glbRig;
  }

  /** Play a one-shot survival action clip (chopping, picking fruit, building). */
  playActionClip(clip: ClipName, duration: number): void {
    this.actionAnimClip = clip;
    this.actionAnimTimer = duration;
  }

  /** Character Select preview: keep the Idle animation playing each frame. */
  updatePreview(delta: number): void {
    this.mixer?.update(delta);
    if (this.assets && this.mixer) this.assets.play(this.mixer, this.clipCurrent, 'idle', { fade: 0.25 });
  }

  configure(character: CharacterId, perks: PerkStacks): void {
    this.character = character;
    const spec = CONFIG.characters[character];
    this.maxHealth = spec.maxHealth + perks.maxHealth * CONFIG.perks.maxHealth;
    this.maxStamina = CONFIG.player.staminaMax + perks.maxStamina * CONFIG.perks.maxStamina;
    this.speedMultiplier = spec.speedMultiplier * (1 + perks.moveSpeed * CONFIG.perks.moveSpeed);
    this.damageMultiplier = spec.damageMultiplier * (1 + perks.damage * CONFIG.perks.damage);
    this.dodgeCooldownMultiplier = spec.dodgeCooldownMultiplier;
    this.extraWood = spec.extraWood;
    this.berryHealBonus = spec.berryHealBonus;
    this.fireHealPerSec = spec.fireHealPerSec;
    this.arrowsMax = spec.arrowsMax;
    this.pickupRadiusBonus = perks.pickupRadius * CONFIG.perks.pickupRadius;
    this.fireBurnMultiplier = 1 - Math.min(0.6, perks.fireBurnSlower * CONFIG.perks.fireBurnSlower);
    this.healingMultiplier = 1 + perks.healing * CONFIG.perks.healing;

    const palette: Record<CharacterId, [string, string, string]> = {
      scout: ['#c98a42', '#3f4a3c', '#5b4b35'],
      lumberjack: ['#9c4c36', '#5b3a26', '#6b4b2f'],
      medic: ['#d8d8cc', '#d8d8cc', '#b74a44'],
      hunter: ['#4b6c48', '#334733', '#6c5838'],
    };
    const [jacket, hat, pack] = palette[character];
    this.jacketMat.color.set(jacket);
    this.hatMat.color.set(hat);
    this.packMat.color.set(pack);
    if (this.assets?.ready) this.rebuildGlbRig();
    this.equipWeapon(character === 'hunter' ? 'bow' : character === 'medic' ? 'bat' : 'axe');
  }

  reset(): void {
    this.health = this.maxHealth;
    this.hunger = CONFIG.player.hungerMax;
    this.stamina = this.maxStamina;
    this.exhausted = false;
    this.arrows = this.arrowsMax;
    this.bowDraw = 0;
    this.wood = 0;
    this.berries = 0;
    this.stone = 0;
    this.fiber = 0;
    this.inWater = false;
    this.terrainFactor = 1;
    this.velocity.set(0, 0, 0);
    this.facing.set(0, -1);
    this.group.position.set(1.4, 0, 3.6);
    this.yaw = Math.PI;
    this.group.rotation.set(0, this.yaw, 0);
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.invulnTimer = 0;
    this.attackCooldown = 0;
    this.swingTimer = 0;
    this.swingHitPending = false;
    this.hurtFlash = 0;
    this.isMoving = false;
    this.dead = false;
    this.animSpeed = 0;
    this.sprintingClip = false;
    this.distanceWalked = 0;
    this.stridePhase = 0;
    this.walkBlend = 0;
    this.sprintBlend = 0;
    this.eatTimer = 0;
    this.actionAnimTimer = 0;
    this.actionAnimClip = null;
    this.pickupTimer = 0;
    this.hurtTimer = 0;
    this.deathTimer = 0;
    this.bodyRoot.visible = !this.glbRig;
    this.bodyRoot.position.set(0, 0, 0);
    this.bodyRoot.rotation.set(0, 0, 0);
    this.torsoPivot.rotation.set(0, 0, 0);
    this.leftLeg.rotation.set(0, 0, 0);
    this.rightLeg.rotation.set(0, 0, 0);
    this.leftArm.rotation.set(0, 0, 0);
    this.rightArm.rotation.set(0, 0, 0);
  }

  tryDash(move: THREE.Vector2): boolean {
    if (this.dead || this.dashCooldown > 0 || this.dashTimer > 0 || this.stamina < CONFIG.player.dashStaminaCost) {
      return false;
    }
    this.dashDir.copy(move);
    if (this.dashDir.lengthSq() < 0.01) this.dashDir.copy(this.facing);
    else this.dashDir.normalize();
    this.dashTimer = CONFIG.player.dashDuration;
    this.dashCooldown = CONFIG.player.dashCooldown * this.dodgeCooldownMultiplier;
    this.invulnTimer = Math.max(this.invulnTimer, CONFIG.player.dashInvuln);
    this.stamina = Math.max(0, this.stamina - CONFIG.player.dashStaminaCost);
    if (this.stamina <= 0) this.exhausted = true;
    return true;
  }

  tryAttack(): boolean {
    if (this.dead || this.attackCooldown > 0) return false;
    this.attackCooldown = CONFIG.attack.cooldown;
    this.swingTimer = CONFIG.attack.swingDuration;
    this.swingHitPending = false;
    return true;
  }

  consumeSwingStrike(): boolean {
    if (!this.swingHitPending) return false;
    this.swingHitPending = false;
    return true;
  }

  triggerPickupAnim(): void {
    this.pickupTimer = CONFIG.animation.pickupDuration;
  }

  eat(): boolean {
    if (this.dead || this.berries <= 0 || (this.hunger >= CONFIG.player.hungerMax && this.health >= CONFIG.player.healthMax)) {
      return false;
    }
    this.berries -= 1;
    this.hunger = Math.min(CONFIG.player.hungerMax, this.hunger + CONFIG.resource.eatHunger);
    this.health = Math.min(
      this.maxHealth,
      this.health + (CONFIG.resource.eatHealth + this.berryHealBonus) * this.healingMultiplier,
    );
    this.eatTimer = CONFIG.animation.eatDuration;
    return true;
  }

  kill(): void {
    this.health = 0;
    if (!this.dead) {
      this.dead = true;
      this.deathTimer = CONFIG.animation.deathDuration;
    }
  }

  takeDamage(amount: number): boolean {
    if (this.dead || this.invulnTimer > 0 || this.health <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.invulnTimer = CONFIG.player.hitInvuln;
    this.hurtFlash = 0.45;
    this.hurtTimer = CONFIG.animation.hurtDuration;
    if (this.health <= 0) {
      this.dead = true;
      this.deathTimer = CONFIG.animation.deathDuration;
    }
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
    this.eatTimer = Math.max(0, this.eatTimer - delta);
    this.actionAnimTimer = Math.max(0, this.actionAnimTimer - delta);
    this.pickupTimer = Math.max(0, this.pickupTimer - delta);
    this.hurtTimer = Math.max(0, this.hurtTimer - delta);

    this.mixer?.update(delta);
    if (this.dead) {
      this.velocity.multiplyScalar(Math.max(0, 1 - delta * 10));
      this.animateDeath(delta);
      this.playGlbClip('death', { loop: false, reverse: true, fade: 0.15 });
      return;
    }

    if (aim.lengthSq() > 0.01) {
      this.facing.copy(aim).normalize();
      const targetYaw = Math.atan2(this.facing.x, this.facing.y);
      const diff = Math.atan2(Math.sin(targetYaw - this.yaw), Math.cos(targetYaw - this.yaw));
      this.yaw += diff * (1 - Math.exp(-CONFIG.animation.turnRate * delta));
      this.group.rotation.y = this.yaw;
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
        this.maxStamina,
        this.stamina + CONFIG.player.staminaRegen * delta,
      );
    }

    if (this.dashTimer > 0) {
      this.targetVelocity.set(this.dashDir.x, 0, this.dashDir.y).multiplyScalar(CONFIG.player.dashSpeed);
    } else {
      this.targetVelocity
        .set(this.move.x, 0, this.move.y)
        .multiplyScalar(CONFIG.player.speed * this.speedMultiplier * sprintFactor * this.terrainFactor);
    }

    const smoothing = 1 - Math.exp(-CONFIG.player.acceleration * delta);
    this.velocity.lerp(this.targetVelocity, smoothing);
    this.group.position.addScaledVector(this.velocity, delta);

    const pos = this.group.position;
    const maxR = CONFIG.forestRadius - CONFIG.player.radius;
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

    const groundY = amazonHeight(pos.x, pos.z);
    this.group.position.y = this.inWater
      ? -0.42 + Math.sin(elapsed * 3.2) * 0.07
      : groundY;
    this.isMoving = this.velocity.lengthSq() > 0.4;
    this.animateLocomotion(delta, elapsed, wantsSprint);
    this.animateActions(elapsed);
    this.updateGlbClip(delta, wantsSprint);
  }

  private playGlbClip(name: ClipName, options: { fade?: number; loop?: boolean; timeScale?: number; reverse?: boolean; speed?: number; refSpeed?: number } = {}): void {
    if (!this.assets || !this.mixer) return;
    this.assets.play(this.mixer, this.clipCurrent, name, options);
  }

  private updateGlbClip(delta: number, sprinting: boolean): void {
    if (!this.assets || !this.mixer) return;
    const smooth = 1 - Math.exp(-CONFIG.animation.locomotionSpeedLerp * delta);
    const rawSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.animSpeed += (rawSpeed - this.animSpeed) * smooth;
    // Smooth cadence + hysteresis prevents jitter at the walk/run boundary.
    if (sprinting && this.animSpeed > CONFIG.animation.sprintExitSpeed) this.sprintingClip = true;
    else if (!sprinting && this.animSpeed < CONFIG.animation.sprintEnterSpeed) this.sprintingClip = false;

    let pivotTargetYaw = 0;
    let pivotTargetLean = 0;
    if (this.inWater && this.dashTimer <= 0 && this.hurtTimer <= 0) {
      this.playGlbClip(this.isMoving ? 'swim' : 'swimIdle', {
        fade: 0.22,
        speed: this.isMoving ? this.animSpeed : undefined,
        refSpeed: CONFIG.animation.walkRefSpeed,
      });
      this.locomotionPivot.rotation.y += (0 - this.locomotionPivot.rotation.y) * smooth;
      this.locomotionPivot.rotation.z += (0 - this.locomotionPivot.rotation.z) * smooth;
      return;
    }
    if (this.dashTimer > 0) this.playGlbClip('dodge', { fade: 0.12, timeScale: 1.6 });
    else if (this.hurtTimer > 0) this.playGlbClip('hurt', { fade: 0.1, loop: false });
    else if (this.eatTimer > 0) this.playGlbClip('eat', { fade: 0.15 });
    else if (this.actionAnimTimer > 0 && this.actionAnimClip) {
      this.playGlbClip(this.actionAnimClip, { fade: 0.1, loop: false, timeScale: 1.15 });
    } else if (this.swingTimer > 0) {
      const weaponClip: ClipName = this.character === 'lumberjack' ? 'axe'
        : this.character === 'hunter' ? 'bow' : 'attack';
      this.playGlbClip(weaponClip, { fade: 0.06, loop: false, timeScale: 2.2 });
    } else if (this.isMoving) {
      this.playGlbClip(this.sprintingClip ? 'run' : 'walk', {
        fade: 0.18,
        speed: this.animSpeed,
        refSpeed: this.sprintingClip ? CONFIG.animation.runRefSpeed : CONFIG.animation.walkRefSpeed,
      });
    } else this.playGlbClip('idle', { fade: 0.22 });

    // Blend the rig slightly toward strafing/backward travel so feet read naturally.
    if (this.isMoving && this.swingTimer <= 0 && this.dashTimer <= 0) {
      const speed = Math.max(0.001, Math.hypot(this.velocity.x, this.velocity.z));
      const forwardDot = (this.velocity.x * this.facing.x + this.velocity.z * this.facing.y) / speed;
      const sideDot = (this.velocity.x * this.facing.y - this.velocity.z * this.facing.x) / speed;
      pivotTargetYaw = THREE.MathUtils.clamp(
        sideDot * CONFIG.animation.strafeYawMax,
        -CONFIG.animation.strafeYawMax,
        CONFIG.animation.strafeYawMax,
      ) + (forwardDot < -0.25 ? Math.sign(sideDot || 1) * 0.35 : 0);
      pivotTargetLean = -sideDot * CONFIG.animation.strafeLeanMax;
    }
    this.locomotionPivot.rotation.y += (pivotTargetYaw - this.locomotionPivot.rotation.y) * smooth;
    this.locomotionPivot.rotation.z += (pivotTargetLean - this.locomotionPivot.rotation.z) * smooth;
  }

  private animateLocomotion(delta: number, elapsed: number, sprinting: boolean): void {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const walkTarget = THREE.MathUtils.clamp(speed / CONFIG.animation.walkBlendSpeed, 0, 1);
    const sprintTarget = THREE.MathUtils.clamp(
      (speed - CONFIG.animation.walkBlendSpeed) /
        (CONFIG.animation.sprintBlendSpeed - CONFIG.animation.walkBlendSpeed),
      0,
      1,
    );
    const blend = 1 - Math.exp(-11 * delta);
    this.walkBlend += (walkTarget - this.walkBlend) * blend;
    this.sprintBlend += (sprintTarget - this.sprintBlend) * blend;

    // Stride phase accumulated from actual distance travelled: feet don't slide.
    this.distanceWalked += speed * delta;
    this.stridePhase = this.distanceWalked * CONFIG.animation.strideFrequency;

    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    const rightX = -forwardZ;
    const rightZ = forwardX;
    const forward = speed > 0.05 ? (this.velocity.x * forwardX + this.velocity.z * forwardZ) / speed : 1;
    const strafe = speed > 0.05 ? (this.velocity.x * rightX + this.velocity.z * rightZ) / speed : 0;
    const backward = forward < -0.2 ? -1 : 1;
    const phase = this.stridePhase + (backward < 0 ? Math.PI : 0);
    const swing = Math.sin(phase) * this.walkBlend;
    const amp = 0.62 + this.sprintBlend * 0.32;

    this.leftLeg.rotation.x = swing * amp + strafe * 0.16;
    this.rightLeg.rotation.x = -swing * amp - strafe * 0.16;
    this.leftLeg.rotation.z = strafe * 0.12;
    this.rightLeg.rotation.z = -strafe * 0.12;
    this.leftArm.rotation.x = -swing * (0.42 + this.sprintBlend * 0.22);
    this.leftArm.rotation.z = 0.06 + this.sprintBlend * 0.08;

    const strideBob = Math.abs(Math.sin(phase)) * this.walkBlend * (0.045 + this.sprintBlend * 0.03);
    const idleBob = Math.sin(elapsed * 2) * 0.015 * (1 - this.walkBlend);
    this.bodyRoot.position.y = strideBob + idleBob;
    this.torsoPivot.rotation.x =
      (sprinting ? 0.16 : 0.04 * this.walkBlend) + (backward < 0 ? -0.08 : 0);
    this.torsoPivot.rotation.z = -strafe * 0.08;
  }

  private animateActions(elapsed: number): void {
    // Bat swing: wind-up -> strike (damage frame) -> follow-through.
    if (this.swingTimer > 0) {
      const t = 1 - this.swingTimer / CONFIG.attack.swingDuration;
      if (t >= CONFIG.animation.swingStrikeAt && !this.swingHitPending && !this.strikeFired) {
        this.swingHitPending = true;
        this.strikeFired = true;
      }
      if (t < 0.3) {
        const p = t / 0.3;
        this.rightArm.rotation.set(-0.5 - p * 0.35, 0.5 + p * 0.7, -0.25 - p * 0.3);
        this.torsoPivot.rotation.y = -p * 0.22;
      } else if (t < 0.62) {
        const p = (t - 0.3) / 0.32;
        this.rightArm.rotation.set(-0.85 + p * 0.8, 1.2 - p * 2.5, -0.55 + p * 0.85);
        this.torsoPivot.rotation.y = -0.22 + p * 0.44;
      } else {
        const p = (t - 0.62) / 0.38;
        this.rightArm.rotation.set(-0.05 * (1 - p), -1.3 * (1 - p), 0.3 * (1 - p));
        this.torsoPivot.rotation.y = 0.22 * (1 - p);
      }
    } else {
      this.strikeFired = false;
      const relax = Math.max(0, 1 - this.eatTimer / CONFIG.animation.eatDuration);
      if (this.eatTimer > 0) {
        const p = Math.sin((1 - relax) * Math.PI);
        this.leftArm.rotation.x = -1.5 * p;
        this.leftArm.rotation.z = 0.35 * p;
        this.torsoPivot.rotation.x += 0.12 * p;
      } else {
        this.leftArm.rotation.z += (0.06 - this.leftArm.rotation.z) * relax;
      }
    }

    if (this.character === 'hunter' && this.bowDraw > 0) {
      this.leftArm.rotation.x = -1.2 - this.bowDraw * 0.25;
      this.leftArm.rotation.z = 0.25;
      this.rightArm.rotation.x = -1.1 - this.bowDraw * 0.2;
      this.torsoPivot.rotation.y = 0.25 * this.bowDraw;
    }

    // Dodge crouch, pickup bend, hurt recoil.
    const dodge = this.dashTimer > 0 ? 1 : 0;
    const pickup = this.pickupTimer > 0 ? Math.sin((this.pickupTimer / CONFIG.animation.pickupDuration) * Math.PI) : 0;
    const hurt = this.hurtTimer > 0 ? this.hurtTimer / CONFIG.animation.hurtDuration : 0;
    this.bodyRoot.position.y -= dodge * 0.2 + pickup * 0.12;
    this.torsoPivot.rotation.x += dodge * 0.35 + pickup * 0.42 - hurt * 0.25;
    this.leftLeg.rotation.x -= pickup * 0.35;
    this.rightLeg.rotation.x -= pickup * 0.35;
    this.rightArm.rotation.x += hurt * 0.5;

    const flash = this.hurtFlash > 0 && Math.floor(elapsed * 22) % 2 === 0;
    if (!this.glbRig) this.bodyRoot.visible = !flash;
  }

  private animateDeath(delta: number): void {
    this.deathTimer = Math.max(0, this.deathTimer - delta);
    const t = 1 - this.deathTimer / CONFIG.animation.deathDuration;
    this.bodyRoot.rotation.x = -Math.PI * 0.48 * t;
    this.bodyRoot.position.y = -0.1 * t;
    this.leftArm.rotation.x = -0.8 * t;
    this.rightArm.rotation.x = -0.6 * t;
    this.leftLeg.rotation.x = 0.3 * t;
    this.rightLeg.rotation.x = -0.2 * t;
    this.bodyRoot.visible = true;
  }

  private strikeFired = false;

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    for (const material of this.materialCache) material.dispose();
  }
}
