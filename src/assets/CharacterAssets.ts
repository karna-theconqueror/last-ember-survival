import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

export type RigModel = 'maleRanger' | 'malePeasant' | 'femaleRanger' | 'femalePeasant';

export type ClipName =
  | 'idle' | 'walk' | 'run' | 'attack' | 'axe' | 'bow' | 'hurt' | 'death'
  | 'dodge' | 'eat' | 'zombieIdle' | 'zombieWalk' | 'zombieAttack';

const CLIP_MAP: Record<ClipName, string> = {
  idle: 'Idle_Loop',
  walk: 'Walk_Loop',
  run: 'Sprint_Loop',
  attack: 'Sword_Regular_A',
  axe: 'TreeChopping_Loop',
  bow: 'Pistol_Shoot',
  hurt: 'Hit_Chest',
  death: 'Death01',
  dodge: 'Roll',
  eat: 'Consume',
  zombieIdle: 'Zombie_Idle_Loop',
  zombieWalk: 'Zombie_Walk_Fwd_Loop',
  zombieAttack: 'Zombie_Scratch',
};

const MODEL_FILES: Record<RigModel, string> = {
  maleRanger: 'male_ranger.glb',
  malePeasant: 'male_peasant.glb',
  femaleRanger: 'female_ranger.glb',
  femalePeasant: 'female_peasant.glb',
};

export class CharacterAssets {
  private readonly loader = new GLTFLoader();
  private readonly models = new Map<RigModel, THREE.Group>();
  private readonly clips = new Map<string, THREE.AnimationClip>();
  ready = false;
  error: string | null = null;

  constructor() {
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  async load(): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const cache = import.meta.env.DEV ? `?v=${Date.now()}` : '';
    try {
      const entries = await Promise.all(
        (Object.keys(MODEL_FILES) as RigModel[]).map(async (key) => {
          const gltf = await this.loader.loadAsync(`${base}assets/characters/${MODEL_FILES[key]}${cache}`);
          return [key, gltf.scene] as const;
        }),
      );
      for (const [key, scene] of entries) this.models.set(key, scene);
      const anim = await this.loader.loadAsync(`${base}assets/characters/animations.glb${cache}`);
      // Merged animation packs suffix duplicate joint names (root_1, pelvis_1, ...);
      // map those tracks back to the canonical joint names of the character rig.
      const rig = this.models.get('maleRanger');
      const boneNames = new Set<string>();
      rig?.traverse((object) => { if (object.name) boneNames.add(object.name); });
      for (const clip of anim.animations) {
        for (const track of clip.tracks) {
          const dot = track.name.indexOf('.');
          if (dot < 0) continue;
          const node = track.name.slice(0, dot);
          if (boneNames.has(node)) continue;
          const canonical = node.replace(/_\d+$/, '');
          if (boneNames.has(canonical)) track.name = `${canonical}.${track.name.slice(dot + 1)}`;
        }
        this.clips.set(clip.name, clip);
      }
      this.ready = this.models.size === 4 && this.clips.size > 0;
      if (!this.ready) this.error = 'Clothed character GLBs or animation clips missing.';
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
      console.error('[Last Ember] Failed to load CC0 character GLBs:', this.error);
    }
  }

  createRig(model: RigModel, tintHex?: number): THREE.Group {
    const isPeasant = model === 'malePeasant' || model === 'femalePeasant';
    const baseModel: RigModel = isPeasant
      ? model === 'malePeasant' ? 'maleRanger' : 'femaleRanger'
      : model;
    const source = this.models.get(baseModel);
    if (!source) throw new Error(`Character model not loaded: ${baseModel}`);
    const root = cloneSkeleton(source) as THREE.Group;
    const prefix = baseModel === 'maleRanger' ? 'Male_Ranger_' : 'Female_Ranger_';

    // Peasant variants reuse the fully clothed haired base body and swap the outfit parts.
    if (isPeasant) {
      root.traverse((object) => {
        if (object.name.startsWith(prefix) && object.name !== `${prefix}Head_Hood`) object.visible = false;
      });
      const outfitSource = this.models.get(model);
      if (outfitSource) {
        const outfit = cloneSkeleton(outfitSource) as THREE.Group;
        outfit.traverse((object) => {
          if (object instanceof THREE.SkinnedMesh) {
            const bones = object.skeleton.bones
              .map((bone) => root.getObjectByName(bone.name))
              .filter((bone): bone is THREE.Bone => bone instanceof THREE.Bone);
            if (bones.length === object.skeleton.bones.length) {
              const bound = object.clone();
              bound.bind(new THREE.Skeleton(bones), object.bindMatrix);
              root.add(bound);
            }
          }
        });
      }
    }
    root.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
        if (tintHex !== undefined) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          const tinted = materials.map((mat) => {
            const copy = mat.clone() as THREE.MeshStandardMaterial;
            if ('color' in copy) copy.color.multiply(new THREE.Color(tintHex));
            return copy;
          });
          object.material = Array.isArray(object.material) ? tinted : tinted[0];
        }
      }
    });
    return root;
  }

  getClip(name: ClipName): THREE.AnimationClip | null {
    return this.clips.get(CLIP_MAP[name]) ?? null;
  }

  play(
    mixer: THREE.AnimationMixer,
    current: { name: ClipName | null; action: THREE.AnimationAction | null },
    name: ClipName,
    options: { fade?: number; loop?: boolean; timeScale?: number; speed?: number; refSpeed?: number; reverse?: boolean } = {},
  ): THREE.AnimationAction | null {
    if (current.name === name && current.action) {
      const scale = options.speed !== undefined && options.refSpeed
        ? THREE.MathUtils.clamp(options.speed / options.refSpeed, 0.45, 2.2)
        : 1;
      current.action.timeScale = (options.timeScale ?? 1) * scale;
      return current.action;
    }
    const clip = this.getClip(name);
    if (!clip) return null;
    const action = mixer.clipAction(clip);
    action.reset();
    action.setLoop(options.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = options.loop === false;
    const scale = options.speed !== undefined && options.refSpeed
      ? THREE.MathUtils.clamp(options.speed / options.refSpeed, 0.45, 2.2)
      : 1;
    action.timeScale = (options.reverse ? -1 : 1) * (options.timeScale ?? 1) * scale;
    if (options.reverse) action.time = clip.duration;
    action.play();
    if (current.action && current.action !== action) {
      current.action.crossFadeTo(action, options.fade ?? 0.2, false);
    }
    current.name = name;
    current.action = action;
    return action;
  }

  getHandBone(root: THREE.Object3D, side: 'l' | 'r'): THREE.Object3D | null {
    let found: THREE.Object3D | null = null;
    root.traverse((object) => {
      if (object.name === `hand_${side}`) found = object;
    });
    return found;
  }
}
