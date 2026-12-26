import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../game/config';
import type { EnvironmentAssets } from '../assets/EnvironmentAssets';
import { amazonHeight } from '../systems/AmazonTerrain';

export type ResourceKind = 'wood' | 'berries' | 'stone' | 'fiber';

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const result = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!result) throw new Error('Failed to build resource geometry');
  return result;
}

function transform(geometry: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  geometry.rotateY(ry);
  geometry.translate(x, y, z);
  return geometry;
}

const woodLogParts: THREE.BufferGeometry[] = [];
const woodEndParts: THREE.BufferGeometry[] = [];
for (let i = 0; i < 3; i += 1) {
  const x = (i - 1) * 0.12;
  const y = 0.16 + i * 0.06;
  const z = (i - 1) * 0.15;
  const ry = (i * Math.PI) / 3;
  const log = new THREE.CylinderGeometry(0.15, 0.16, 1.15, 8);
  log.rotateZ(Math.PI / 2);
  woodLogParts.push(transform(log, x, y, z, ry));
  const end = new THREE.CircleGeometry(0.15, 8);
  end.rotateY(Math.PI / 2);
  woodEndParts.push(transform(end, 0.58 + x, y, z, ry));
}

const berryLeafParts = [
  transform(new THREE.IcosahedronGeometry(0.58, 1), 0, 0.45, 0).scale(1.15, 0.85, 1.05),
  transform(new THREE.IcosahedronGeometry(0.58, 1), 0.38, 0.3, -0.22).scale(0.62, 0.62, 0.62),
];
const berryOffsets = [
  [-0.3, 0.62, 0.32],
  [0.14, 0.8, 0.25],
  [0.42, 0.48, 0.14],
  [-0.08, 0.52, -0.38],
  [0.22, 0.68, -0.26],
];
const berryFruitParts = berryOffsets.map(([bx, by, bz]) =>
  transform(new THREE.SphereGeometry(0.11, 7, 6), bx, by, bz),
);

const stoneParts = [
  transform(new THREE.DodecahedronGeometry(0.32, 1), 0, 0.22, 0),
  transform(new THREE.DodecahedronGeometry(0.20, 0), 0.30, 0.14, 0.12),
  transform(new THREE.DodecahedronGeometry(0.18, 0), -0.26, 0.13, -0.14),
];
const fiberParts: THREE.BufferGeometry[] = [];
for (let i = 0; i < 7; i += 1) {
  const a = (i / 7) * Math.PI * 2;
  const stalk = new THREE.CylinderGeometry(0.018, 0.032, 0.9 + (i % 3) * 0.18, 5);
  stalk.rotateZ(Math.sin(a) * 0.22);
  stalk.rotateX(Math.cos(a) * 0.22);
  fiberParts.push(transform(stalk, Math.cos(a) * 0.18, 0.45, Math.sin(a) * 0.18));
}

const shared = {
  woodBark: merged(woodLogParts),
  woodCut: merged(woodEndParts),
  berryLeaves: merged(berryLeafParts),
  berryFruits: merged(berryFruitParts),
  stone: merged(stoneParts),
  fiber: merged(fiberParts),
  ring: new THREE.RingGeometry(0.62, 0.7, 24),
  bark: new THREE.MeshStandardMaterial({ color: '#745032', roughness: 0.92 }),
  cut: new THREE.MeshStandardMaterial({ color: '#c8a06c', roughness: 0.85, side: THREE.DoubleSide }),
  leaf: new THREE.MeshStandardMaterial({ color: '#3f6a3b', roughness: 0.9, flatShading: true }),
  fruit: new THREE.MeshStandardMaterial({ color: '#d8464e', roughness: 0.4, emissive: '#4a0e13', emissiveIntensity: 0.45 }),
  stoneMat: new THREE.MeshStandardMaterial({ color: '#8c8d84', roughness: 0.95 }),
  fiberMat: new THREE.MeshStandardMaterial({ color: '#6f8c4a', roughness: 0.9, side: THREE.DoubleSide }),
  woodRing: new THREE.MeshBasicMaterial({ color: '#e0b06a', transparent: true, opacity: 0.4, side: THREE.DoubleSide }),
  berryRing: new THREE.MeshBasicMaterial({ color: '#e96b70', transparent: true, opacity: 0.4, side: THREE.DoubleSide }),
  stoneRing: new THREE.MeshBasicMaterial({ color: '#b8c4c8', transparent: true, opacity: 0.4, side: THREE.DoubleSide }),
  fiberRing: new THREE.MeshBasicMaterial({ color: '#9fbf72', transparent: true, opacity: 0.4, side: THREE.DoubleSide }),
};

/** Swap flat resource colours for the same CC0 PBR maps used by the forest. */
export function applyResourceTextures(assets: EnvironmentAssets): void {
  const bark = assets.getTexture('knotted_pine_bark_diffuse');
  const barkNormal = assets.getTexture('knotted_pine_bark_nor_gl');
  if (bark) {
    shared.bark.map = bark;
    shared.bark.normalMap = barkNormal;
    shared.bark.color.set('#c7ad94');
    shared.bark.needsUpdate = true;
  }
  const leaves = assets.getTexture('leafy_grass_diffuse');
  const leavesNormal = assets.getTexture('leafy_grass_mask');
  if (leaves) {
    shared.leaf.map = leaves;
    shared.leaf.bumpMap = leavesNormal;
    shared.leaf.color.set('#7ea06e');
    shared.leaf.flatShading = false;
    shared.leaf.needsUpdate = true;
    shared.fiberMat.map = leaves;
    shared.fiberMat.color.set('#8ba974');
    shared.fiberMat.needsUpdate = true;
  }
  const rock = assets.getTexture('mossy_rock_diffuse');
  const rockNorm = assets.getTexture('mossy_rock_nor_gl');
  if (rock) {
    shared.stoneMat.map = rock;
    shared.stoneMat.normalMap = rockNorm;
    shared.stoneMat.color.set('#c0c2b8');
    shared.stoneMat.needsUpdate = true;
  }
}

export class ResourceNode {
  readonly group = new THREE.Group();
  readonly kind: ResourceKind;
  active = true;
  respawnTimer = 0;
  amount: number;

  private readonly bobPart = new THREE.Group();
  private readonly phase: number;

  constructor(kind: ResourceKind, x: number, z: number, phase: number) {
    this.kind = kind;
    this.amount = kind === 'wood' ? CONFIG.resource.woodPerLog
      : kind === 'berries' ? CONFIG.resource.berriesPerBush
      : kind === 'stone' ? 2 : 2;
    this.phase = phase;
    this.group.position.set(x, amazonHeight(x, z), z);
    this.group.add(this.bobPart);

    if (kind === 'wood') {
      const logs = new THREE.Mesh(shared.woodBark, shared.bark);
      logs.castShadow = true;
      logs.receiveShadow = true;
      this.bobPart.add(logs);
      const ends = new THREE.Mesh(shared.woodCut, shared.cut);
      this.bobPart.add(ends);
    } else {
      const leaves = new THREE.Mesh(shared.berryLeaves, shared.leaf);
      leaves.castShadow = true;
      leaves.receiveShadow = true;
      this.bobPart.add(leaves);
      const fruits = new THREE.Mesh(shared.berryFruits, shared.fruit);
      this.bobPart.add(fruits);
    }

    const ringMat = kind === 'wood' ? shared.woodRing
      : kind === 'berries' ? shared.berryRing
      : kind === 'stone' ? shared.stoneRing : shared.fiberRing;
    const ring = new THREE.Mesh(shared.ring, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    this.group.add(ring);
  }

  collect(): void {
    this.active = false;
    this.respawnTimer = this.kind === 'wood' ? CONFIG.resource.woodRespawn
      : this.kind === 'berries' ? CONFIG.resource.berryRespawn : 11;
    this.group.visible = false;
  }

  relocate(x: number, z: number): void {
    this.group.position.set(x, amazonHeight(x, z), z);
  }

  update(delta: number, elapsed: number, allowRespawn: boolean, onRespawn?: (node: ResourceNode) => void): void {
    if (!this.active) {
      if (allowRespawn) {
        this.respawnTimer -= delta;
        if (this.respawnTimer <= 0) {
          this.active = true;
          this.group.visible = true;
          onRespawn?.(this);
        }
      }
      return;
    }
    this.bobPart.position.y = Math.sin(elapsed * 2.2 + this.phase) * 0.04;
    this.group.rotation.y = Math.sin(elapsed * 0.4 + this.phase) * 0.05;
  }

  dispose(): void {
    // Shared geometry and materials live for the page lifetime.
  }
}
