/** Port of the terrain height & river functions from Downloads/amazon_forest.py. */
import * as THREE from 'three';

export const AMAZON_SIZE = 360;
export const RIVER_HALF_WIDTH = 7.5;

export function riverX(z: number): number {
  return 34 * Math.sin(z / 62) + 13 * Math.sin(z / 27 + 1.3) + 14;
}

// Smooth deterministic pseudo-noise matching the broad hills of the Blender script.
function noise2(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

function smoothNoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = noise2(ix, iz), b = noise2(ix + 1, iz);
  const c = noise2(ix, iz + 1), d = noise2(ix + 1, iz + 1);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, u), THREE.MathUtils.lerp(c, d, u), v);
}

function rawHeight(x: number, z: number): number {
  const d = Math.abs(x - riverX(z));
  const hills = smoothNoise(x / 75, z / 75) * 7 + smoothNoise(x / 17, z / 17) * 1.2;
  let t = THREE.MathUtils.clamp((d - RIVER_HALF_WIDTH * 0.7) / 22, 0, 1);
  t = t * t * (3 - 2 * t);
  return -3.0 * (1 - t) + Math.max(4.0 + hills, 0.8) * t;
}

let blendData: { grid: number; radius: number; heights: number[] } | null = null;

export function setBlendTerrain(data: { grid: number; radius: number; heights: number[] }): void {
  blendData = data;
}

function blendSample(x: number, z: number): number | null {
  if (!blendData) return null;
  const { grid: G, radius: R, heights } = blendData;
  const fx = THREE.MathUtils.clamp((x + R) / (2 * R) * G, 0, G - 0.001);
  const fz = THREE.MathUtils.clamp((z + R) / (2 * R) * G, 0, G - 0.001);
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const at = (a: number, b: number) => heights[b * (G + 1) + a] ?? 0;
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(at(i, j), at(i + 1, j), u),
    THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), u),
    v,
  );
}

/** Height from the loaded .blend terrain, flattened at campfire and carved for the river. */
export function amazonHeight(x: number, z: number): number {
  const base = blendSample(x, z) ?? rawHeight(x, z) * THREE.MathUtils.smoothstep(Math.hypot(x, z), 18, 34);
  const flat = blendData ? THREE.MathUtils.smoothstep(Math.hypot(x, z), 14, 28) : 1;
  const d = Math.abs(x - riverX(z));
  const carve = 1 - THREE.MathUtils.smoothstep(d, RIVER_HALF_WIDTH * 0.35, RIVER_HALF_WIDTH + 0.4);
  return base * flat - carve * 2.1;
}

export function isAmazonRiver(x: number, z: number, extra = 0): boolean {
  return Math.abs(x - riverX(z)) < RIVER_HALF_WIDTH + extra && Math.abs(z) < AMAZON_SIZE * 0.5;
}
