import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export type EnvModel = 'fern' | 'grass' | 'jungle' | 'log' | 'rocks' | 'stump' | 'wildlife';

const MODEL_FILES: Record<EnvModel, string> = {
  fern: 'fern.glb',
  grass: 'grass.glb',
  jungle: '../amazon/jungle.glb',
  log: 'log.glb',
  rocks: 'rocks.glb',
  stump: 'stump.glb',
  wildlife: '../amazon/wildlife.glb',
};

const TEXTURE_FILES = [
  'forest_ground_04_diffuse', 'forest_ground_04_nor_gl', 'forest_ground_04_rough',
  'brown_mud_leaves_01_diffuse', 'brown_mud_leaves_01_nor_gl',
  'knotted_pine_bark_diffuse', 'knotted_pine_bark_nor_gl',
  'mossy_rock_diffuse', 'mossy_rock_nor_gl',
  'oak_wood_planks_diffuse', 'oak_wood_planks_nor_gl',
  'leafy_grass_diffuse', 'leafy_grass_mask',
  'pine_branch', 'jungle_leaves', 'palm_frond',
] as const;

export type EnvTexture = (typeof TEXTURE_FILES)[number];

/** CC0 Poly Haven photogrammetry props and PBR surface maps, compressed for the web. */
export class EnvironmentAssets {
  private readonly gltfLoader = new GLTFLoader();
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly models = new Map<EnvModel, THREE.Group>();
  private readonly animations = new Map<string, THREE.AnimationClip>();
  private readonly textures = new Map<string, THREE.Texture>();
  ready = false;
  error: string | null = null;

  constructor() {
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }

  async load(): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const cache = import.meta.env.DEV ? `?v=${Date.now()}` : '';
    try {
      const [models, textures] = await Promise.all([
        Promise.all((Object.keys(MODEL_FILES) as EnvModel[]).map(async (key) => {
          const gltf = await this.gltfLoader.loadAsync(`${base}assets/env/${MODEL_FILES[key]}${cache}`);
          if (key === 'wildlife') {
            for (const clip of gltf.animations) this.animations.set(clip.name, clip);
          }
          return [key, gltf.scene] as const;
        })),
        Promise.all(TEXTURE_FILES.map(async (name) => {
          const tex = await this.textureLoader.loadAsync(`${base}assets/textures/${name}.webp${cache}`);
          const srgb = /diffuse/.test(name);
          tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.anisotropy = 4;
          return [name, tex] as const;
        })),
      ]);
      for (const [key, scene] of models) this.models.set(key, scene);
      for (const [name, tex] of textures) this.textures.set(name, tex);
      this.ready = this.models.size === 7 && this.textures.size === TEXTURE_FILES.length
        && this.animations.size >= 6;
      if (!this.ready) this.error = 'Environment models or PBR textures missing.';
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
      console.error('[Last Ember] Failed to load CC0 environment assets:', this.error);
    }
  }

  getModel(name: EnvModel): THREE.Group | null {
    return this.models.get(name) ?? null;
  }

  /** First mesh inside a prop model, useful for instancing a single photogrammetry cluster. */
  getMeshes(name: EnvModel): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    this.models.get(name)?.traverse((object) => {
      if (object instanceof THREE.Mesh) out.push(object);
    });
    return out;
  }

  getTexture(name: EnvTexture): THREE.Texture | null {
    return this.textures.get(name) ?? null;
  }

  getWildlifeAnimation(prefix: string): THREE.AnimationClip[] {
    return [...this.animations.entries()]
      .filter(([name]) => name.startsWith(prefix))
      .map(([, clip]) => clip);
  }
}
