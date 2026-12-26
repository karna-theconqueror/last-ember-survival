import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

export type RigModel = 'maleRanger' | 'malePeasant' | 'femaleRanger' | 'femalePeasant';

export type ClipName =
  | 'idle' | 'walk' | 'run' | 'attack' | 'axe' | 'bow' | 'hurt' | 'death'
  | 'dodge' | 'eat' | 'pick' | 'build' | 'swim' | 'swimIdle'
  | 'zombieIdle' | 'zombieWalk' | 'zombieAttack';

export type RigOptions = {
  /** Keep the hunter's dark hood; unhooded survivors get a real face and hair. */
  hood?: boolean;
  /** Which base head/hair set from heads.glb to attach when unhooded. */
  head?: 'male' | 'female';
  hair?: string;
  beard?: string;
  /** Recoloured jacket texture atlas (green ranger fabric -> brown or red). */
  jacket?: 'brown' | 'red';
  /** Tint applied to the peasant outfit meshes (cream blouse -> red/brown jacket). */
  outfitTint?: number;
  backpack?: boolean;
  heartBadge?: boolean;
};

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
  pick: 'PickUp_Table',
  build: 'TreeChopping_Loop',
  swim: 'Swim_Fwd_Loop',
  swimIdle: 'Swim_Idle_Loop',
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
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly models = new Map<RigModel, THREE.Group>();
  private readonly heads = new Map<string, THREE.Object3D>();
  private readonly jacketTextures = new Map<'brown' | 'red', THREE.Texture>();
  private readonly textures = new Map<string, THREE.Texture>();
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
      const surfaceNames = [
        'brown_leather_diffuse', 'brown_leather_nor_gl',
        'poly_wool_herringbone_nor_gl', 'forest_leaves_03_diffuse',
      ];
      const [anim, headGltf, brown, red, surfaces] = await Promise.all([
        this.loader.loadAsync(`${base}assets/characters/animations.glb${cache}`),
        this.loader.loadAsync(`${base}assets/characters/heads.glb${cache}`),
        this.textureLoader.loadAsync(`${base}assets/characters/textures/brown.webp${cache}`),
        this.textureLoader.loadAsync(`${base}assets/characters/textures/red.webp${cache}`),
        Promise.all(surfaceNames.map(async (name) => {
          const t = await this.textureLoader.loadAsync(`${base}assets/textures/${name}.webp${cache}`);
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = name.includes('nor_gl') ? THREE.NoColorSpace : THREE.SRGBColorSpace;
          return [name, t] as const;
        })),
      ]);
      for (const [name, t] of surfaces) this.textures.set(name, t);
      this.jacketTextures.set('brown', brown);
      this.jacketTextures.set('red', red);
      headGltf.scene.traverse((object) => {
        if (object.name) this.heads.set(object.name, object);
      });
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
      this.ready = this.models.size === 4 && this.clips.size > 0 && this.heads.size > 0;
      if (!this.ready) this.error = 'Clothed character GLBs, heads or animation clips missing.';
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
      console.error('[Last Ember] Failed to load CC0 character GLBs:', this.error);
    }
  }

  createRig(model: RigModel, tintHex?: number, options: RigOptions = {}): THREE.Group {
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
      root.updateMatrixWorld(true);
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
              const skeleton = new THREE.Skeleton(bones);
              // Reuse the outfit's original inverse binds: both packs share the same
              // 65-joint rest pose, so vertex skinning deforms exactly as authored.
              skeleton.boneInverses = object.skeleton.boneInverses.slice();
              bound.bind(skeleton, object.bindMatrix);
              root.add(bound);
            }
          }
        });
      }
    }

    if (isPeasant) this.attachHands(root, prefix);

    const hood = root.getObjectByName(`${prefix}Head_Hood`);
    if (hood) hood.visible = options.hood !== false;

    root.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const isPeasantOutfit = /_(Peasant)_/.test(object.name) || /^(Male|Female)_Peasant_/.test(object.name);
        const isRangerBase = object.name.startsWith(prefix);
        const jacket = options.jacket && isRangerBase ? this.jacketTextures.get(options.jacket) : null;
        const localTint = options.outfitTint !== undefined && isPeasantOutfit
          ? options.outfitTint : (tintHex ?? 0xffffff);
        const isLeatherPart = /Belts|Boots|Bracer|Knee|Pouch|Feet/i.test(object.name);
        const wool = this.textures.get('poly_wool_herringbone_nor_gl');
        const leather = this.textures.get('brown_leather_diffuse');
        const leatherNor = this.textures.get('brown_leather_nor_gl');
        const tinted = materials.map((mat) => {
          const copy = mat.clone() as THREE.MeshStandardMaterial;
          if ('color' in copy) copy.color.multiply(new THREE.Color(localTint));
          if (jacket && 'map' in copy) copy.map = jacket;
          if ((isRangerBase || isPeasantOutfit) && copy instanceof THREE.MeshStandardMaterial) {
            copy.roughness = isLeatherPart ? 0.72 : 0.88;
            if (isLeatherPart && leather) {
              copy.bumpMap = leather;
              copy.bumpScale = 0.015;
              copy.normalMap = leatherNor ?? null;
              copy.normalScale.set(0.5, 0.5);
            } else if (wool) {
              copy.normalMap = wool;
              copy.normalScale.set(0.35, 0.35);
            }
            copy.needsUpdate = true;
          } else if (copy instanceof THREE.MeshStandardMaterial) {
            copy.roughness = /Eyes/i.test(object.name) ? 0.18 : /Head/i.test(object.name) ? 0.68 : 0.78;
          }
          return copy;
        });
        object.material = Array.isArray(object.material) ? tinted : tinted[0];
      }
    });

    if (options.hood === false && options.head) {
      this.attachHead(root, options);
    }
    root.updateMatrixWorld(true);
    if (options.backpack) this.attachBackpack(root);
    if (options.heartBadge) this.attachHeartBadge(root);
    return root;
  }

  /** Peasant sleeves stop at the forearm; restore the matching sculpted hands from the base rig. */
  private attachHands(root: THREE.Group, prefix: string): void {
    const rangerArms = root.getObjectByName(`${prefix}Arms`);
    if (!(rangerArms instanceof THREE.SkinnedMesh)) return;
    const bones = rangerArms.skeleton.bones;
    const handJoints = new Set<number>();
    bones.forEach((bone, i) => {
      if (/^(lowerarm_|hand_|index_|middle_|ring_|pinky_|thumb_)/.test(bone.name)) handJoints.add(i);
    });
    const geo = rangerArms.geometry;
    const idx = geo.index;
    const skin = geo.attributes.skinIndex;
    if (!idx || !skin) return;
    const kept: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      if (handJoints.has(skin.getX(a)) && handJoints.has(skin.getX(b)) && handJoints.has(skin.getX(c))) {
        kept.push(a, b, c);
      }
    }
    if (!kept.length) return;
    const used = new Map<number, number>();
    const remap: number[] = [];
    for (const src of kept) {
      let dst = used.get(src);
      if (dst === undefined) { dst = used.size; used.set(src, dst); remap.push(src); }
    }
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) {
      const attr = geo.attributes[name];
      if (!attr) continue;
      const arr = new Float32Array(remap.length * attr.itemSize);
      const component = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, v: number, k: number) =>
        k === 0 ? a.getX(v) : k === 1 ? a.getY(v) : k === 2 ? a.getZ(v) : a.getW(v);
      for (let i = 0; i < remap.length; i++) {
        for (let k = 0; k < attr.itemSize; k++) arr[i * attr.itemSize + k] = component(attr, remap[i], k);
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, attr.itemSize));
    }
    out.setIndex(kept.map((src) => used.get(src)!));
    const hands = rangerArms.clone();
    hands.geometry = out;
    hands.visible = true;
    hands.material = new THREE.MeshStandardMaterial({ color: '#a87a52', roughness: 0.88 });
    root.add(hands);
  }

  /** Attach the CC0 Quaternius face, eyes, brows and hairstyle to the Head bone. */
  private attachHead(root: THREE.Group, options: RigOptions): void {
    const headBone = root.getObjectByName('Head');
    if (!headBone) return;
    const prefix = options.head === 'female' ? 'Female_' : 'Male_';
    const names = [
      `${prefix}Head`, `${prefix}Eyes`, `${prefix}Eyebrows`,
      options.hair, options.beard,
    ].filter((n): n is string => Boolean(n));
    for (const name of names) {
      const template = this.heads.get(name);
      if (!template) continue;
      const mesh = template.clone(true) as THREE.Mesh;
      mesh.name = name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Dark brown hair on Scout / Medic rather than the default black hair texture.
      if (
        (name.includes('Hair') || name.includes('Beard')) &&
        mesh.material instanceof THREE.MeshStandardMaterial &&
        mesh.material.map
      ) {
        const tintedHair = mesh.material.clone();
        tintedHair.color.multiply(new THREE.Color('#7d4d2e'));
        mesh.material = tintedHair;
      }
      headBone.add(mesh);
    }
  }

  /** Place an accessory defined in rig-local rest coordinates onto a named bone. */
  private attachAtRigPoint(root: THREE.Group, boneName: string, accessory: THREE.Object3D, point: THREE.Vector3): void {
    const bone = root.getObjectByName(boneName);
    if (!bone) return;
    root.updateMatrixWorld(true);
    const rigToBone = bone.matrixWorld.clone().invert().multiply(root.matrixWorld);
    accessory.position.copy(point).applyMatrix4(rigToBone);
    accessory.quaternion.copy(bone.getWorldQuaternion(new THREE.Quaternion()).invert());
    bone.add(accessory);
  }

  private attachBackpack(root: THREE.Group): void {
    const pack = new THREE.Group();
    pack.name = 'Scout_Backpack';
    const leather = new THREE.MeshStandardMaterial({
      color: '#6d4a30', roughness: 0.72,
      map: this.textures.get('brown_leather_diffuse') ?? null,
      normalMap: this.textures.get('brown_leather_nor_gl') ?? null,
      normalScale: new THREE.Vector2(0.6, 0.6),
    });
    const canvas = new THREE.MeshStandardMaterial({
      color: '#8a6c44', roughness: 0.9,
      normalMap: this.textures.get('poly_wool_herringbone_nor_gl') ?? null,
      normalScale: new THREE.Vector2(0.4, 0.4),
    });
    const bedroll = new THREE.MeshStandardMaterial({ color: '#9a8358', roughness: 0.95 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.36, 0.17), canvas);
    body.castShadow = true;
    pack.add(body);
    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.10, 0.19), leather);
    flap.position.set(0, 0.14, 0);
    pack.add(flap);
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.14, 0.07), leather);
    pocket.position.set(0, -0.09, -0.11);
    pack.add(pocket);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.32, 10), bedroll);
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, 0.21, 0);
    roll.castShadow = true;
    pack.add(roll);
    for (const x of [-0.11, 0.11]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.40, 0.19), leather);
      strap.position.set(x, 0, 0.01);
      pack.add(strap);
    }
    this.attachAtRigPoint(root, 'spine_03', pack, new THREE.Vector3(0, 1.24, -0.24));
  }

  private attachHeartBadge(root: THREE.Group): void {
    const badge = new THREE.Group();
    badge.name = 'Medic_HeartBadge';
    const patchMat = new THREE.MeshStandardMaterial({ color: '#f4f2ec', roughness: 0.8 });
    const heartMat = new THREE.MeshStandardMaterial({ color: '#d63b3b', roughness: 0.55 });
    const patch = new THREE.Mesh(new THREE.CircleGeometry(0.062, 20), patchMat);
    badge.add(patch);

    const heart = new THREE.Shape();
    heart.moveTo(0, -0.038);
    heart.bezierCurveTo(-0.052, -0.004, -0.052, 0.042, -0.021, 0.042);
    heart.bezierCurveTo(-0.006, 0.042, 0, 0.026, 0, 0.026);
    heart.bezierCurveTo(0, 0.026, 0.006, 0.042, 0.021, 0.042);
    heart.bezierCurveTo(0.052, 0.042, 0.052, -0.004, 0, -0.038);
    const heartMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(heart, {
      depth: 0.008, bevelEnabled: false, curveSegments: 8,
    }), heartMat);
    heartMesh.position.z = 0.003;
    badge.add(heartMesh);
    // Rig faces +Z, so the badge faces forward (+Z) and tilts slightly with the chest.
    badge.rotation.y = 0;
    this.attachAtRigPoint(root, 'spine_03', badge, new THREE.Vector3(0.105, 1.39, 0.185));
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
