import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

export type RigKind = 'male' | 'female';

export type ClipName =
  | 'idle' | 'walk' | 'run' | 'attack' | 'axe' | 'bow' | 'hurt' | 'death'
  | 'dodge' | 'eat' | 'zombieIdle' | 'zombieWalk' | 'zombieAttack';

const CLIP_MAP: Record<ClipName, string> = {
  idle: 'Idle_No_Loop',
  walk: 'Walk_Carry_Loop',
  run: 'Walk_Carry_Loop',
  attack: 'Sword_Regular_A',
  axe: 'TreeChopping_Loop',
  bow: 'OverhandThrow',
  hurt: 'Hit_Knockback',
  death: 'LayToIdle',
  dodge: 'Shield_Dash',
  eat: 'Consume',
  zombieIdle: 'Zombie_Idle_Loop',
  zombieWalk: 'Zombie_Walk_Fwd_Loop',
  zombieAttack: 'Zombie_Scratch',
};

export class CharacterAssets {
  private readonly loader = new GLTFLoader();
  private readonly maleScene = new THREE.Group();
  private readonly femaleScene = new THREE.Group();
  private readonly clips = new Map<string, THREE.AnimationClip>();
  ready = false;
  error: string | null = null;

  constructor() {
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  async load(): Promise<void> {
    const base = import.meta.env.BASE_URL;
    try {
      const [male, female, animations] = await Promise.all([
        this.loader.loadAsync(`${base}assets/characters/survivor-male.glb`),
        this.loader.loadAsync(`${base}assets/characters/survivor-female.glb`),
        this.loader.loadAsync(`${base}assets/characters/animations.glb`),
      ]);
      this.maleScene.add(male.scene);
      this.femaleScene.add(female.scene);
      for (const clip of animations.animations) this.clips.set(clip.name, clip);
      this.ready = this.clips.size > 0;
      if (!this.ready) this.error = 'Animation GLB contained no clips.';
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
      console.error('[Last Ember] Failed to load CC0 character GLBs:', this.error);
    }
  }

  createRig(kind: RigKind, tintHex?: number): THREE.Group {
    const source = kind === 'female' ? this.femaleScene : this.maleScene;
    const root = cloneSkeleton(source) as THREE.Group;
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
    const clip = this.clips.get(CLIP_MAP[name]);
    return clip ?? null;
  }

  play(
    mixer: THREE.AnimationMixer,
    current: { name: ClipName | null; action: THREE.AnimationAction | null },
    name: ClipName,
    options: { fade?: number; loop?: boolean; timeScale?: number; reverse?: boolean } = {},
  ): THREE.AnimationAction | null {
    if (current.name === name && current.action) return current.action;
    const clip = this.getClip(name);
    if (!clip) return null;
    const action = mixer.clipAction(clip);
    action.reset();
    action.setLoop(options.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = options.loop === false;
    action.timeScale = (options.reverse ? -1 : 1) * (options.timeScale ?? 1);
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
