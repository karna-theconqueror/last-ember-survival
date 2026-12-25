import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { EnvironmentAssets } from '../assets/EnvironmentAssets';

const EMBER_COUNT = 64;
const SMOKE_COUNT = 28;

export class Campfire {
  readonly group = new THREE.Group();
  fuel = CONFIG.fire.startFuel;

  private readonly flameGroup = new THREE.Group();
  private readonly flames: THREE.Mesh[] = [];
  private readonly flameMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly logMat: THREE.MeshStandardMaterial;
  private readonly light: THREE.PointLight;
  private readonly glowRing: THREE.Mesh;
  private readonly glowMaterial: THREE.MeshBasicMaterial;
  private readonly embers: THREE.Points;
  private readonly emberPositions: Float32Array;
  private readonly emberSpeeds: Float32Array;
  private readonly emberLives: Float32Array;
  private readonly smoke: THREE.Points;
  private readonly smokePositions: Float32Array;
  private readonly smokeLives: Float32Array;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  constructor() {
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#7f8079', roughness: 0.95 });
    const logMat = new THREE.MeshStandardMaterial({ color: '#5b3a22', roughness: 0.92 });
    const charMat = new THREE.MeshStandardMaterial({ color: '#241d18', roughness: 1 });
    this.stoneMat = stoneMat;
    this.logMat = logMat;
    this.materials.push(stoneMat, logMat, charMat);

    const stoneGeo = new THREE.DodecahedronGeometry(0.28, 0);
    this.geometries.push(stoneGeo);
    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * Math.PI * 2;
      const stone = new THREE.Mesh(stoneGeo, stoneMat);
      stone.position.set(Math.cos(angle) * 1.05, 0.14, Math.sin(angle) * 1.05);
      stone.scale.set(1.1, 0.7 + (i % 3) * 0.12, 0.95);
      stone.rotation.set(i * 0.4, angle, i * 0.2);
      stone.castShadow = true;
      stone.receiveShadow = true;
      this.group.add(stone);
    }

    const ash = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.92, 0.06, 16), charMat);
    ash.position.y = 0.03;
    ash.receiveShadow = true;
    this.group.add(ash);
    this.geometries.push(ash.geometry);

    const logGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.55, 7);
    this.geometries.push(logGeo);
    for (let i = 0; i < 4; i += 1) {
      const log = new THREE.Mesh(logGeo, i % 2 === 0 ? logMat : charMat);
      log.rotation.z = Math.PI / 2 - 0.28;
      log.rotation.y = (i * Math.PI) / 4;
      log.position.y = 0.18 + (i % 2) * 0.1;
      log.castShadow = true;
      this.group.add(log);
    }

    // Layered additive flame billboards with a turbulent procedural alpha silhouette.
    const flameTexture = this.createFlameTexture();
    this.textures.push(flameTexture);
    const flameGeo = new THREE.PlaneGeometry(0.95, 1.55);
    this.geometries.push(flameGeo);
    const flameSpecs = [
      { color: '#ff5c17', scale: 1.1, y: 0.72 },
      { color: '#ff8f24', scale: 0.92, y: 0.68 },
      { color: '#ffbc3c', scale: 0.75, y: 0.6 },
      { color: '#ffe082', scale: 0.58, y: 0.5 },
      { color: '#fff4c4', scale: 0.42, y: 0.42 },
    ];
    flameSpecs.forEach((spec, i) => {
      const mat = new THREE.MeshBasicMaterial({
        map: flameTexture,
        color: spec.color,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const flame = new THREE.Mesh(flameGeo, mat);
      flame.position.y = spec.y;
      flame.scale.setScalar(spec.scale);
      flame.rotation.y = (i / flameSpecs.length) * Math.PI;
      this.materials.push(mat);
      this.flameMaterials.push(mat);
      this.flames.push(flame);
      this.flameGroup.add(flame);
    });
    this.group.add(this.flameGroup);

    this.light = new THREE.PointLight('#ff9d43', 30, 19, 1.6);
    this.light.position.set(0, 1.5, 0);
    this.light.castShadow = false;
    this.group.add(this.light);

    this.glowMaterial = new THREE.MeshBasicMaterial({
      color: '#ff9b45',
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.glowRing = new THREE.Mesh(
      new THREE.RingGeometry(CONFIG.fire.burnRadius - 0.14, CONFIG.fire.burnRadius, 48),
      this.glowMaterial,
    );
    this.glowRing.rotation.x = -Math.PI / 2;
    this.glowRing.position.y = 0.035;
    this.group.add(this.glowRing);
    this.geometries.push(this.glowRing.geometry);
    this.materials.push(this.glowMaterial);

    this.emberPositions = new Float32Array(EMBER_COUNT * 3);
    this.emberSpeeds = new Float32Array(EMBER_COUNT);
    this.emberLives = new Float32Array(EMBER_COUNT);
    for (let i = 0; i < EMBER_COUNT; i += 1) {
      this.emberLives[i] = (i / EMBER_COUNT) * 2.4;
      this.emberSpeeds[i] = 0.7 + (i % 5) * 0.18;
      this.emberPositions[i * 3 + 1] = -10;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(this.emberPositions, 3));
    const emberMat = new THREE.PointsMaterial({
      color: '#ffc46b',
      size: 0.11,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.embers = new THREE.Points(emberGeo, emberMat);
    this.group.add(this.embers);
    this.geometries.push(emberGeo);
    this.materials.push(emberMat);

    // Soft rising smoke puffs using a procedural radial alpha sprite.
    const smokeCanvas = document.createElement('canvas');
    smokeCanvas.width = 64;
    smokeCanvas.height = 64;
    const sctx = smokeCanvas.getContext('2d');
    if (sctx) {
      const grad = sctx.createRadialGradient(32, 32, 2, 32, 32, 32);
      grad.addColorStop(0, 'rgba(180, 190, 210, 0.55)');
      grad.addColorStop(0.55, 'rgba(140, 150, 175, 0.2)');
      grad.addColorStop(1, 'rgba(120, 130, 150, 0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 64, 64);
    }
    const smokeTexture = new THREE.CanvasTexture(smokeCanvas);
    this.smokePositions = new Float32Array(SMOKE_COUNT * 3);
    this.smokeLives = new Float32Array(SMOKE_COUNT);
    for (let i = 0; i < SMOKE_COUNT; i += 1) {
      this.smokeLives[i] = (i / SMOKE_COUNT) * 3.6;
      this.smokePositions[i * 3 + 1] = -20;
    }
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePositions, 3));
    const smokeMat = new THREE.PointsMaterial({
      color: '#b7bed2', map: smokeTexture, size: 1.1,
      transparent: true, opacity: 0.28, depthWrite: false,
    });
    this.smoke = new THREE.Points(smokeGeo, smokeMat);
    this.group.add(this.smoke);
    this.geometries.push(smokeGeo);
    this.textures.push(smokeTexture);
    this.materials.push(smokeMat);
  }

  private createFlameTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create flame texture.');
    const image = ctx.createImageData(128, 256);
    for (let y = 0; y < 256; y += 1) {
      const v = 1 - y / 256; // 0 bottom -> 1 tip
      for (let x = 0; x < 128; x += 1) {
        const u = (x / 128 - 0.5) * 2;
        const sway = Math.sin(v * 9) * 0.11 * v + Math.sin(v * 21 + 1.3) * 0.045 * v;
        const width = Math.pow(1 - v, 0.72) * (0.85 + Math.sin(v * 15) * 0.09);
        const dist = Math.abs(u - sway) / Math.max(0.001, width);
        const noise = 0.5 + 0.5 * Math.sin(x * 0.31 + y * 0.17) * Math.cos(y * 0.11 - x * 0.09);
        const alpha = THREE.MathUtils.clamp((1 - dist) * 1.6 - v * 0.25 - noise * 0.18, 0, 1);
        const core = THREE.MathUtils.clamp(1 - dist * 1.25 - v * 0.5, 0, 1);
        const idx = (y * 128 + x) * 4;
        image.data[idx] = 255;
        image.data[idx + 1] = Math.floor(110 + core * 140);
        image.data[idx + 2] = Math.floor(25 + core * 120);
        image.data[idx + 3] = Math.floor(alpha * 255);
      }
    }
    ctx.putImageData(image, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /** Upgrade stone ring and logs with real CC0 PBR maps when environment assets load. */
  applyEnvironment(assets: EnvironmentAssets): void {
    const rockDiff = assets.getTexture('mossy_rock_diffuse');
    const rockNorm = assets.getTexture('mossy_rock_nor_gl');
    const barkDiff = assets.getTexture('knotted_pine_bark_diffuse');
    const barkNorm = assets.getTexture('knotted_pine_bark_nor_gl');
    if (rockDiff) {
      this.stoneMat.map = rockDiff;
      this.stoneMat.normalMap = rockNorm;
      this.stoneMat.color.set('#c8c8c0');
      this.stoneMat.needsUpdate = true;
    }
    if (barkDiff) {
      this.logMat.map = barkDiff;
      this.logMat.normalMap = barkNorm;
      this.logMat.color.set('#b79a80');
      this.logMat.needsUpdate = true;
    }
  }

  setQuality(quality: 'low' | 'medium' | 'high' | 'ultra'): void {
    this.light.castShadow = quality === 'high' || quality === 'ultra';
    if (this.light.castShadow) {
      this.light.shadow.mapSize.set(quality === 'ultra' ? 1024 : 512, quality === 'ultra' ? 1024 : 512);
      this.light.shadow.bias = -0.002;
    }
  }

  get burning(): boolean {
    return this.fuel > 0;
  }

  get lightStrength(): number {
    return THREE.MathUtils.clamp(this.fuel / CONFIG.fire.fuelMax, 0, 1);
  }

  reset(): void {
    this.fuel = CONFIG.fire.startFuel;
  }

  addFuel(amount: number): void {
    this.fuel = Math.min(CONFIG.fire.fuelMax, this.fuel + amount);
  }

  update(delta: number, elapsed: number, isNight: boolean, consumeFuel = true, burnMultiplier = 1): void {
    if (consumeFuel) {
      const burnRate = (isNight ? CONFIG.fire.nightBurn : CONFIG.fire.dayBurn) * burnMultiplier;
      this.fuel = Math.max(0, this.fuel - burnRate * delta);
    }
    const power = this.lightStrength;

    const flicker = 0.85 + Math.sin(elapsed * 17) * 0.09 + Math.sin(elapsed * 31) * 0.06;
    this.light.intensity = power > 0 ? (16 + 36 * power) * flicker : 0;
    this.light.distance = 10 + 14 * power;
    this.flameGroup.visible = this.fuel > 0;
    this.glowRing.visible = this.fuel >= CONFIG.fire.minFuelForLight;

    this.flameGroup.scale.set(
      0.35 + power * 0.7,
      (0.25 + power * 0.85) * (0.92 + Math.sin(elapsed * 13) * 0.08),
      0.35 + power * 0.7,
    );
    this.flameGroup.rotation.y = elapsed * 0.9;
    for (let i = 0; i < this.flames.length; i += 1) {
      const flick = Math.sin(elapsed * (9 + i * 1.7) + i * 2.1);
      this.flames[i].position.x = flick * 0.055;
      this.flames[i].position.z = Math.cos(elapsed * 7 + i * 1.7) * 0.055;
      this.flames[i].rotation.z = flick * 0.12;
      this.flames[i].scale.y = (0.88 + flick * 0.16) * (0.5 + power * 0.55);
      this.flameMaterials[i].opacity = (0.45 + power * 0.4) * (1 - i * 0.06);
    }
    this.glowMaterial.opacity = 0.12 + power * 0.16 + Math.sin(elapsed * 3) * 0.02;

    const active = this.fuel > 0 ? 1 : 0.2;
    for (let i = 0; i < EMBER_COUNT; i += 1) {
      this.emberLives[i] -= delta * this.emberSpeeds[i];
      if (this.emberLives[i] <= 0) {
        this.emberLives[i] = 1.6 + (i % 6) * 0.22;
        const angle = (i * 2.399) % (Math.PI * 2);
        const r = 0.15 + (i % 4) * 0.08;
        this.emberPositions[i * 3] = Math.cos(angle) * r;
        this.emberPositions[i * 3 + 1] = 0.45;
        this.emberPositions[i * 3 + 2] = Math.sin(angle) * r;
      } else {
        this.emberPositions[i * 3 + 1] += delta * (1.1 + (i % 3) * 0.35) * active;
        this.emberPositions[i * 3] += Math.sin(elapsed * 3 + i) * delta * 0.22;
        this.emberPositions[i * 3 + 2] += Math.cos(elapsed * 2.5 + i) * delta * 0.22;
      }
    }
    this.embers.geometry.attributes.position.needsUpdate = true;

    for (let i = 0; i < SMOKE_COUNT; i += 1) {
      this.smokeLives[i] -= delta;
      if (this.smokeLives[i] <= 0) {
        this.smokeLives[i] = 2.8 + (i % 4) * 0.35;
        this.smokePositions[i * 3] = Math.sin(elapsed + i) * 0.18;
        this.smokePositions[i * 3 + 1] = 1.0;
        this.smokePositions[i * 3 + 2] = Math.cos(elapsed + i) * 0.18;
      } else {
        this.smokePositions[i * 3 + 1] += delta * 0.85;
        this.smokePositions[i * 3] += Math.sin(elapsed * 0.8 + i) * delta * 0.25;
        this.smokePositions[i * 3 + 2] -= delta * 0.12;
      }
    }
    this.smoke.geometry.attributes.position.needsUpdate = true;
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
  }
}
