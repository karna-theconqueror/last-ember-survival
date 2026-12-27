import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { CircleObstacle } from '../entities/Player';
import type { EnvironmentAssets, EnvTexture } from '../assets/EnvironmentAssets';
import { AMAZON_SIZE, RIVER_HALF_WIDTH, amazonHeight, isAmazonRiver, riverX } from './AmazonTerrain';

const DAY_SKY = new THREE.Color('#7db8e8');
const NIGHT_SKY = new THREE.Color('#121529');
const DAY_FOG = new THREE.Color('#9ebfd2');
const NIGHT_FOG = new THREE.Color('#181d33');
const DAY_SUN = new THREE.Color('#fff5d6');
const NIGHT_MOON = new THREE.Color('#a4b9ff');
const DAY_HEMI_SKY = new THREE.Color('#cdeaff');
const NIGHT_HEMI_SKY = new THREE.Color('#464b80');
const DAY_HEMI_GROUND = new THREE.Color('#45523a');
const NIGHT_HEMI_GROUND = new THREE.Color('#1c1c36');

/** Independent seeded RNG so phasing in CC0 props never changes the baseline world layout. */
function createLocalRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class World {
  readonly group = new THREE.Group();
  readonly obstacles: CircleObstacle[] = [];

  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private readonly fog: THREE.Fog;
  private readonly stars: THREE.Points;
  private readonly starMaterial: THREE.PointsMaterial;
  private readonly moon: THREE.Mesh;
  private readonly moonMaterial: THREE.MeshBasicMaterial;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly rain: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private rainActive = false;
  private lightningTimer = 6;
  private lightningFlash = 0;
  private currentNightFactor = 0;
  private readonly innerTrees: Array<{
    x: number;
    z: number;
    scale: number;
    trunkMat: THREE.MeshStandardMaterial;
    canopyMat: THREE.MeshStandardMaterial;
    fadeMaterials?: THREE.MeshStandardMaterial[];
    opacity: number;
    group?: THREE.Group;
  }> = [];
  private readonly biomeGroup = new THREE.Group();
  private readonly userForestGroup = new THREE.Group();
  private readonly disposables: Array<THREE.BufferGeometry | THREE.Material | THREE.Texture> = [];
  private readonly treePoint = new THREE.Vector3();
  private readonly targetPoint = new THREE.Vector3();
  private env: EnvironmentAssets | null = null;
  private readonly pbrMaterials = {
    ground: null as THREE.MeshStandardMaterial | null,
    dirt: null as THREE.MeshStandardMaterial | null,
    trunk: null as THREE.MeshStandardMaterial | null,
    foliage: null as THREE.MeshStandardMaterial | null,
    foliageTop: null as THREE.MeshStandardMaterial | null,
    rock: null as THREE.MeshStandardMaterial | null,
    wood: null as THREE.MeshStandardMaterial | null,
    darkWood: null as THREE.MeshStandardMaterial | null,
    roof: null as THREE.MeshStandardMaterial | null,
    post: null as THREE.MeshStandardMaterial | null,
  };
  private readonly legacyForest: THREE.Object3D[] = [];
  private readonly legacyGrass: THREE.Object3D[] = [];
  private readonly legacyRocks: THREE.Object3D[] = [];
  private readonly windObjects: Array<{ mesh: THREE.Object3D; phase: number; amp: number; shake?: number }> = [];
  private cabin: THREE.Group | null = null;
  private tower: THREE.Group | null = null;
  private cabinStage = 0;
  private cabinLight: THREE.PointLight | null = null;
  private waterMaterial: THREE.ShaderMaterial | null = null;
  private readonly fruitTrees: Array<{ x: number; z: number; group: THREE.Group }> = [];
  private readonly choppableTrees: Array<{ x: number; z: number; cooldown: number }> = [];

  constructor(private readonly scene: THREE.Scene, rng: () => number) {
    this.fog = new THREE.Fog(DAY_FOG.clone(), 26, 68);
    scene.background = DAY_SKY.clone();
    scene.fog = this.fog;

    this.hemi = new THREE.HemisphereLight(DAY_HEMI_SKY.clone(), DAY_HEMI_GROUND.clone(), 1.5);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(DAY_SUN.clone(), 2.4);
    this.sun.position.set(-14, 20, 10);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 65;
    this.sun.shadow.camera.left = -26;
    this.sun.shadow.camera.right = 26;
    this.sun.shadow.camera.top = 26;
    this.sun.shadow.camera.bottom = -26;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.radius = 3;
    scene.add(this.sun);

    // Moon and stars positioned in the third-person camera's forward sky.
    const starCount = 240;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const angle = -Math.PI * 0.15 - rng() * Math.PI * 0.7;
      const radius = 65 + rng() * 25;
      starPositions[i * 3] = Math.cos(angle) * radius;
      starPositions[i * 3 + 1] = 12 + rng() * 28;
      starPositions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starMaterial = new THREE.PointsMaterial({
      color: '#eef2ff', size: 0.42, transparent: true, opacity: 0, depthWrite: false, fog: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMaterial);
    scene.add(this.stars);

    this.moonMaterial = new THREE.MeshBasicMaterial({
      color: '#eef2ff', transparent: true, opacity: 0, fog: false,
    });
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(2.6, 20, 14), this.moonMaterial);
    this.moon.position.set(-10, 15, -65);
    scene.add(this.moon);
    this.disposables.push(starGeo, this.starMaterial, this.moon.geometry, this.moonMaterial);

    // Atmospheric sky dome: horizon haze, deep zenith and a soft sun/moon halo.
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#3a6ea8') },
        uHorizon: { value: new THREE.Color('#b4c9d2') },
        uSunDir: { value: new THREE.Vector3(-0.5, 0.55, 0.4).normalize() },
        uSunColor: { value: new THREE.Color('#ffdfab') },
        uHalo: { value: 0.55 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uHalo;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 1.15 + 0.08, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.72));
          float sun = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sun, 18.0) * uHalo * 0.7;
          col += uSunColor * pow(sun, 220.0) * uHalo * 1.4;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(96, 24, 16), this.skyMaterial);
    sky.frustumCulled = false;
    scene.add(sky);
    this.disposables.push(sky.geometry, this.skyMaterial);

    // Rain streaks (hidden unless storm weather is active).
    const drops = 340;
    this.rainPositions = new Float32Array(drops * 2 * 3);
    for (let i = 0; i < drops; i += 1) {
      const x = (rng() - 0.5) * 34;
      const y = rng() * 16;
      const z = (rng() - 0.5) * 34;
      this.rainPositions[i * 6] = x;
      this.rainPositions[i * 6 + 1] = y;
      this.rainPositions[i * 6 + 2] = z;
      this.rainPositions[i * 6 + 3] = x - 0.08;
      this.rainPositions[i * 6 + 4] = y - 0.65;
      this.rainPositions[i * 6 + 5] = z;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: '#a7bdd4', transparent: true, opacity: 0.34, depthWrite: false,
    });
    this.rain = new THREE.LineSegments(rainGeo, rainMat);
    this.rain.visible = false;
    this.rain.frustumCulled = false;
    scene.add(this.rain);
    this.disposables.push(rainGeo, rainMat);

    this.createGround(rng);
    this.createForest(rng);
    this.createInnerProps(rng);
    this.createStructures(rng);
    this.createPerimeter(rng);

    this.group.add(this.biomeGroup, this.userForestGroup);
    scene.add(this.group);
  }

  setNightFactor(factor: number): void {
    const t = THREE.MathUtils.clamp(factor, 0, 1);
    this.currentNightFactor = t;
    (this.scene.background as THREE.Color).copy(DAY_SKY).lerp(NIGHT_SKY, t);
    this.fog.color.copy(DAY_FOG).lerp(NIGHT_FOG, t);
    this.fog.near = 22 - t * 10;
    this.fog.far = 115 - t * 45;
    this.skyMaterial.uniforms.uZenith.value.set('#3a6ea8').lerp(new THREE.Color('#080b1c'), t);
    this.skyMaterial.uniforms.uHorizon.value.set('#b4c9d2').lerp(new THREE.Color('#1d233c'), t);
    this.skyMaterial.uniforms.uSunDir.value.set(-14 + t * 8, 20 - t * 2, 10 - t * 20).normalize();
    this.skyMaterial.uniforms.uSunColor.value.set('#ffdfab').lerp(new THREE.Color('#9fb6ee'), t);
    this.skyMaterial.uniforms.uHalo.value = 0.55 - t * 0.2 + this.lightningFlash * 2;
    this.sun.color.copy(DAY_SUN).lerp(NIGHT_MOON, t);
    this.sun.intensity = 2.4 - t * 1.3 + this.lightningFlash * 3.2;
    this.sun.position.set(-14 + t * 8, 20 - t * 2, 10 - t * 20);
    this.hemi.color.copy(DAY_HEMI_SKY).lerp(NIGHT_HEMI_SKY, t);
    this.hemi.groundColor.copy(DAY_HEMI_GROUND).lerp(NIGHT_HEMI_GROUND, t);
    this.hemi.intensity = 1.5 - t * 0.55;
    this.starMaterial.opacity = Math.max(0, (t - 0.3) / 0.7) * 0.9;
    this.moonMaterial.opacity = Math.max(0, (t - 0.25) / 0.75) * 0.95;
    if (this.waterMaterial) {
      const u = this.waterMaterial.uniforms;
      u.uFogColor.value.copy(this.fog.color);
      u.uFogNear.value = this.fog.near;
      u.uFogFar.value = this.fog.far;
      if (u.uNight) u.uNight.value = t;
    }
  }

  setWeather(active: boolean): void {
    this.rainActive = active;
    this.rain.visible = active;
    if (this.pbrMaterials.ground) {
      this.pbrMaterials.ground.roughness = active ? 0.62 : 0.92;
      this.pbrMaterials.ground.metalness = active ? 0.06 : 0;
      this.pbrMaterials.ground.color.set(active ? '#b7c4c0' : '#ffffff');
      this.pbrMaterials.ground.needsUpdate = true;
    }
  }

  /** Animate rain streaks and occasional storm lightning around the player. */
  updateWeather(delta: number, elapsed: number, playerPos: THREE.Vector3): void {
    if (!this.rainActive) return;
    const arr = this.rainPositions;
    const count = arr.length / 6;
    for (let i = 0; i < count; i += 1) {
      const o = i * 6;
      const fall = delta * (16 + (i % 5) * 1.4);
      arr[o + 1] -= fall;
      arr[o + 4] -= fall;
      if (arr[o + 1] < 0) {
        const x = Math.sin(i * 12.9898 + elapsed) * 15;
        const z = Math.cos(i * 78.233 + elapsed) * 15;
        const y = 12 + (i % 7) * 0.8;
        arr[o] = x; arr[o + 1] = y; arr[o + 2] = z;
        arr[o + 3] = x - 0.08; arr[o + 4] = y - 0.65; arr[o + 5] = z;
      }
    }
    this.rain.geometry.attributes.position.needsUpdate = true;
    this.rain.position.x = playerPos.x;
    this.rain.position.z = playerPos.z;

    this.lightningTimer -= delta;
    if (this.lightningTimer <= 0) {
      this.lightningTimer = 7 + Math.random() * 10;
      this.lightningFlash = 1;
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - delta * 4.5);
    this.setNightFactor(this.currentNightFactor);
  }

  /** Upgrade procedural placeholders to real CC0 Poly Haven PBR models & maps once loaded. */
  applyEnvironment(assets: EnvironmentAssets): void {
    this.env = assets;
    const tex = (name: EnvTexture, rx = 1, ry = 1): THREE.Texture | null => {
      const source = assets.getTexture(name);
      if (!source) return null;
      const copy = source.clone();
      copy.repeat.set(rx, ry);
      copy.needsUpdate = true;
      this.disposables.push(copy);
      return copy;
    };
    const applyPbr = (
      mat: THREE.MeshStandardMaterial | null,
      diff: EnvTexture,
      normal?: EnvTexture,
      rx = 1,
      ry = 1,
      tint?: string,
    ) => {
      if (!mat) return;
      mat.map = tex(diff, rx, ry);
      if (normal) mat.normalMap = tex(normal, rx, ry);
      mat.normalScale.set(0.85, 0.85);
      mat.flatShading = false;
      mat.roughness = 0.92;
      if (tint) mat.color.set(tint);
      mat.needsUpdate = true;
    };

    const dirtAlpha = this.pbrMaterials.dirt?.map ?? null;
    applyPbr(this.pbrMaterials.ground, 'brown_mud_leaves_01_diffuse', 'brown_mud_leaves_01_nor_gl', 80, 80);
    applyPbr(this.pbrMaterials.dirt, 'forest_ground_04_diffuse', 'forest_ground_04_nor_gl', 5, 5);
    if (this.pbrMaterials.dirt && dirtAlpha) {
      this.pbrMaterials.dirt.alphaMap = dirtAlpha;
      this.pbrMaterials.dirt.needsUpdate = true;
    }
    applyPbr(this.pbrMaterials.trunk, 'knotted_pine_bark_diffuse', 'knotted_pine_bark_nor_gl', 1, 3);
    applyPbr(this.pbrMaterials.rock, 'mossy_rock_diffuse', 'mossy_rock_nor_gl', 1.5, 1.5);
    applyPbr(this.pbrMaterials.wood, 'oak_wood_planks_diffuse', 'oak_wood_planks_nor_gl', 2, 2, '#c2a682');
    applyPbr(this.pbrMaterials.darkWood, 'oak_wood_planks_diffuse', 'oak_wood_planks_nor_gl', 1.5, 2, '#6b5240');
    applyPbr(this.pbrMaterials.roof, 'oak_wood_planks_diffuse', 'oak_wood_planks_nor_gl', 3, 3, '#4a443e');
    applyPbr(this.pbrMaterials.post, 'oak_wood_planks_diffuse', 'oak_wood_planks_nor_gl', 1, 2, '#9c7f62');

    if (assets.getForestLayout().length > 100) {
      // User-supplied .blend forest replaces the procedural biome entirely.
      this.replaceStructures(assets);
      this.applyUserForest(assets);
      return;
    }
    this.replaceForest(assets);
    const grass = this.extractMeshes('grass', 0.55);
    const fern = this.extractMeshes('fern', 0.55);
    if (grass.length || fern.length) this.replaceGrass(grass, fern);
    const rocks = this.extractMeshes('rocks', 1.0);
    if (rocks.length) this.replaceRocks(rocks);
    this.scatterForestFloor();
    this.replaceStructures(assets);
  }

  /** Kit meshes from the .blend have no UV layer; generate bark-cylindrical or planar UVs. */
  private ensureKitUVs(geo: THREE.BufferGeometry, cylindrical: boolean): void {
    if (geo.attributes.uv) return;
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (cylindrical) {
        uv[i * 2] = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
        uv[i * 2 + 1] = y * 0.35;
      } else {
        const nx = Math.abs(nor?.getX(i) ?? 0);
        const ny = Math.abs(nor?.getY(i) ?? 0);
        const nz = Math.abs(nor?.getZ(i) ?? 0);
        if (ny >= nx && ny >= nz) {
          uv[i * 2] = x * 0.45;
          uv[i * 2 + 1] = z * 0.45;
        } else if (nx > nz) {
          uv[i * 2] = z * 0.45;
          uv[i * 2 + 1] = y * 0.45;
        } else {
          uv[i * 2] = x * 0.45;
          uv[i * 2 + 1] = y * 0.45;
        }
      }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }

  /** Insert the user's Blender .blend layout as compact GPU instances. */
  applyUserForest(assets: EnvironmentAssets): void {
    const layout = assets.getForestLayout();
    const templates = assets.getModel('blendTemplates');
    if (!layout.length || !templates) return;
    this.biomeGroup.visible = false;
    for (const o of [...this.legacyForest, ...this.legacyGrass, ...this.legacyRocks]) o.visible = false;
    for (const tree of this.innerTrees) {
      const holder = tree as typeof tree & { group?: THREE.Group };
      for (const child of [...(holder.group?.children ?? [])]) {
        if ((child as THREE.Mesh).isMesh) child.visible = false;
      }
    }

    // Displace the ground to match the generator's river valley and hills.
    const ground = this.group.children.find((o) => o instanceof THREE.Mesh && o.geometry instanceof THREE.PlaneGeometry && o.rotation.x < -1) as THREE.Mesh | undefined;
    if (ground) {
      // Mesh already has rotation.x = -PI/2: local +Z becomes world +Y, local Y becomes world -Z.
      const geo = new THREE.PlaneGeometry(AMAZON_SIZE + 80, AMAZON_SIZE + 80, 132, 132);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        pos.setZ(i, amazonHeight(pos.getX(i), -pos.getY(i)));
      }
      geo.computeVertexNormals();
      ground.geometry.dispose();
      ground.geometry = geo;
      this.disposables.push(geo);
      // Hide the old flat clearing decal; the displaced PBR terrain replaces it.
      for (const o of this.group.children) {
        if (o instanceof THREE.Mesh && o.geometry instanceof THREE.CircleGeometry) o.visible = false;
      }
    }

    // Group placements by unique mesh name for one InstancedMesh per template.
    const buckets = new Map<string, Array<[number, number, number, number, number, number]>>();
    for (const entry of layout) {
      const [name, x, y, z, rot, scale] = entry;
      if (Math.hypot(x, y) < 9.0) continue; // keep the campfire clearing open
      if (y > 3 && Math.abs(x) < 11 && Math.hypot(x, y) < 32) continue; // clear default camera view
      if (isAmazonRiver(x, y, 3.0)) continue; // keep our river channel & banks clear of .blend plants
      if (!buckets.has(name)) buckets.set(name, []);
      buckets.get(name)!.push([x, y, z, rot, scale, 0]);
    }

    // The generator's river valley leaves the central clearing bare; fringe it with
    // the same Amazon assets so the player spawns inside dense jungle.
    const names = [...buckets.keys()];
    const trees = names.filter((n) => /Kapok|Canopy|Under|Palm/.test(n));
    const floor = names.filter((n) => /Fern|Broad|Bush|Grass|Litter/.test(n));
    const fringeRng = createLocalRng(77123);
    for (let i = 0; i < 380; i += 1) {
      const angle = fringeRng() * Math.PI * 2;
      const radius = 16 + Math.sqrt(fringeRng()) * 54;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (z > 4 && Math.abs(x) < 10) continue; // keep the default camera corridor clear
      if (isAmazonRiver(x, z, 1.5)) continue;
      const isTree = i % 3 === 0;
      const pool = isTree ? trees : floor;
      if (!pool.length) continue;
      const name = pool[Math.floor(fringeRng() * pool.length)];
      if (!buckets.has(name)) buckets.set(name, []);
      buckets.get(name)!.push([x, z, amazonHeight(x, z), fringeRng() * Math.PI * 2, 0.75 + fringeRng() * 0.65, 0]);
    }
    // Frame the campfire clearing with tall kapok/canopy/palm trees from the .blend kit.
    const heroNames = ['K08_Kapok0', 'K00_Canopy0', 'K01_Canopy1', 'K04_Canopy3', 'K10_Palm0'];
    for (let i = 0; i < 28; i += 1) {
      const angle = (i / 28) * Math.PI * 2 + 0.25;
      const radius = 19 + (i % 4) * 5 + fringeRng() * 4;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (z > 3 && Math.abs(x) < 11) continue;
      if (isAmazonRiver(x, z, 2)) continue;
      const name = heroNames[i % heroNames.length];
      if (!buckets.has(name)) buckets.set(name, []);
      buckets.get(name)!.push([x, z, amazonHeight(x, z), fringeRng() * Math.PI * 2, 0.8 + fringeRng() * 0.45, 0]);
    }
    const dummy = new THREE.Object3D();
    const tex = (t: EnvTexture | null, rx: number, ry: number) => {
      const src = t ? assets.getTexture(t) : null;
      if (!src) return null;
      const copy = src.clone();
      copy.repeat.set(rx, ry);
      copy.needsUpdate = true;
      this.disposables.push(copy);
      return copy;
    };
    const makeKitMaterial = (srcMat: THREE.Material) => {
      const matName = srcMat.name;
      const isBark = /Bark/i.test(matName);
      const isLeaf = /Leaf/i.test(matName);
      const material = new THREE.MeshStandardMaterial({
        color: (srcMat as THREE.MeshStandardMaterial).color.clone(),
        roughness: isBark ? 0.94 : isLeaf ? 0.78 : 0.85,
        metalness: 0, side: THREE.DoubleSide,
      });
      if (isBark) {
        material.map = tex('knotted_pine_bark_diffuse', 1.2, 0.5);
        material.normalMap = tex('knotted_pine_bark_nor_gl', 1.2, 0.5);
        material.color.set('#e8dcc8');
        material.emissive.set('#1c160f'); material.emissiveIntensity = 0.25;
      } else if (isLeaf) {
        material.map = tex('leafy_grass_diffuse', 2.5, 2.5);
        material.bumpMap = tex('leafy_grass_mask', 2.5, 2.5); material.bumpScale = 0.12;
        material.color.set(/Light/i.test(matName) ? '#c9e8b2' : '#9cd18c');
        material.emissive.set(/Light/i.test(matName) ? '#20361a' : '#152b14');
        material.emissiveIntensity = 0.28;
      } else if (/DeadLeaf/i.test(matName)) {
        material.map = tex('forest_leaves_03_diffuse', 3, 3);
        material.normalMap = tex('forest_leaves_03_nor_gl', 3, 3);
      } else if (/Flower|MacawRed/i.test(matName)) {
        material.bumpMap = tex('leafy_grass_mask', 3, 3); material.bumpScale = 0.05;
      }
      material.needsUpdate = true;
      this.disposables.push(material);
      return { material, isLeaf, isBark };
    };

    templates.updateMatrixWorld(true);
    const rootInv = templates.matrixWorld.clone().invert();
    for (const [name, list] of buckets) {
      const node = templates.getObjectByName(name);
      if (!node) continue;
      const parts: THREE.Mesh[] = [];
      node.traverse((o) => { if (o instanceof THREE.Mesh) parts.push(o); });
      if (!parts.length) continue;
      const tint = new THREE.Color();
      const colorRng = createLocalRng(name.length * 7919 + list.length);
      for (const part of parts) {
        const srcMat = Array.isArray(part.material) ? part.material[0] : part.material;
        if (!srcMat) continue;
        const { material, isLeaf, isBark } = makeKitMaterial(srcMat);
        const geometry = part.geometry.clone();
        // Meshopt-decoded attributes are quantized Int16; convert to Float32 before transforming.
        for (const attrName of ['position', 'normal']) {
          const attr = geometry.attributes[attrName];
          if (!attr) continue;
          const floats = new Float32Array(attr.count * attr.itemSize);
          const get = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, k: number) =>
            k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : k === 2 ? a.getZ(i) : a.getW(i);
          for (let i = 0; i < attr.count; i += 1) {
            for (let k = 0; k < attr.itemSize; k += 1) floats[i * attr.itemSize + k] = get(attr, i, k);
          }
          geometry.setAttribute(attrName, new THREE.BufferAttribute(floats, attr.itemSize));
        }
        const localMatrix = rootInv.clone().multiply(part.matrixWorld);
        geometry.applyMatrix4(localMatrix);
        this.disposables.push(geometry);
        this.ensureKitUVs(geometry, isBark);
        const inst = new THREE.InstancedMesh(geometry, material, list.length);
        inst.castShadow = list.length < 600 && geometry.attributes.position.count < 2500;
        inst.receiveShadow = true;
        list.forEach((e, i) => {
          const [x, y, z, rot, scale] = e;
          const h = amazonHeight(x, y);
          const isBird = /Macaw|Morpho/.test(name);
          const lift = name.startsWith('Lily') ? -0.12 - h : isBird ? z : 0;
          dummy.position.set(x, h + lift, y);
          dummy.rotation.set(0, rot, 0);
          const detailScale = /Broad|BankBroad|^B4$/.test(name) ? 0.58
            : /Bush|^B3$/.test(name) ? 0.8 : 1;
          dummy.scale.setScalar(scale * detailScale);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          if (isLeaf) {
            tint.setHSL(0.3 + colorRng() * 0.07, 0.15 + colorRng() * 0.2, 0.78 + colorRng() * 0.24);
            inst.setColorAt(i, tint);
          }
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        this.userForestGroup.add(inst);
      }
    }

    // Organic reed & grass fringe along both riverbanks to soften the water edge.
    const reeds = ['P00_Grass0', 'P01_Grass1', 'P02_Grass2', 'B0', 'B1', 'P03_Fern0'];
    const reedRng = createLocalRng(99173);
    for (const reedName of reeds) {
      const node = templates.getObjectByName(reedName);
      if (!node) continue;
      const part = node instanceof THREE.Mesh ? node : node.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh);
      if (!part) continue;
      const srcMat = Array.isArray(part.material) ? part.material[0] : part.material;
      if (!srcMat) continue;
      const { material, isBark } = makeKitMaterial(srcMat);
      const geometry = part.geometry.clone();
      geometry.applyMatrix4(rootInv.clone().multiply(part.matrixWorld));
      this.ensureKitUVs(geometry, isBark);
      this.disposables.push(geometry);
      const count = 70;
      const inst = new THREE.InstancedMesh(geometry, material, count);
      for (let i = 0; i < count; i += 1) {
        const z = -AMAZON_SIZE * 0.42 + reedRng() * AMAZON_SIZE * 0.84;
        const side = i % 2 ? 1 : -1;
        const x = riverX(z) + side * (RIVER_HALF_WIDTH + 0.2 + reedRng() * 2.2);
        dummy.position.set(x, amazonHeight(x, z) - 0.05, z);
        dummy.rotation.set(0, reedRng() * Math.PI * 2, 0);
        dummy.scale.setScalar(0.85 + reedRng() * 0.8);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.userForestGroup.add(inst);
    }

    // Wide animated river following the script's river_x(y) curve.
    const segments = 90;
    const half = RIVER_HALF_WIDTH;
    const zMin = -AMAZON_SIZE * 0.5;
    const zMax = AMAZON_SIZE * 0.5;
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const z = zMin + t * (zMax - zMin);
      const cx = riverX(z);
      positions.push(cx - half, -0.18, z, cx + half, -0.18, z);
      uvs.push(0, t * 30, 1, t * 30);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color('#0c261f') },
        uShallow: { value: new THREE.Color('#1e4c3d') },
        uFoam: { value: new THREE.Color('#a9c8b8') },
        uFogColor: { value: this.fog.color.clone() },
        uFogNear: { value: this.fog.near },
        uFogFar: { value: this.fog.far },
        uNight: { value: this.currentNightFactor },
      },
      vertexShader: `
        varying vec2 vUv; varying float vFogDepth; varying vec3 vWorld;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          vec4 mv = viewMatrix * wp;
          vFogDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime,uFogNear,uFogFar,uNight; uniform vec3 uDeep,uShallow,uFoam,uFogColor;
        varying vec2 vUv; varying float vFogDepth; varying vec3 vWorld;
        void main() {
          float w1 = sin(vUv.y*9.0 - uTime*2.2 + sin(vUv.x*6.0+uTime)*1.2);
          float w2 = sin(vUv.y*21.0 - uTime*3.4 + vUv.x*11.0);
          float w3 = sin(vWorld.x*1.7 + vWorld.z*1.1 - uTime*1.6);
          float ripple = 0.5 + 0.28*w1 + 0.18*w2 + 0.10*w3;
          float edge = min(vUv.x, 1.0-vUv.x);
          vec3 col = mix(uDeep, uShallow, ripple*(1.0-edge*0.45));
          float foam = smoothstep(0.07,0.01,edge)*(0.18+0.10*sin(vUv.y*22.0-uTime*2.0));
          col = mix(col, uFoam, clamp(foam,0.0,0.22));
          vec3 viewDir = normalize(cameraPosition - vWorld);
          float fresnel = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 4.0);
          vec3 sky = mix(uFogColor, vec3(0.40, 0.52, 0.56), 0.3);
          col = mix(col, sky, fresnel * 0.22);
          col *= (1.0 - uNight * 0.55);
          gl_FragColor = vec4(mix(col,uFogColor*(1.0-uNight*0.4),smoothstep(uFogNear,uFogFar,vFogDepth)), 0.94);
        }
      `,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.userForestGroup.add(new THREE.Mesh(geo, waterMat));
    this.waterMaterial = waterMat;
    this.disposables.push(geo, waterMat);
    if (this.cabin) this.cabin.position.y = amazonHeight(this.cabin.position.x, this.cabin.position.z);
    if (this.tower) this.tower.position.y = amazonHeight(this.tower.position.x, this.tower.position.z);

  }

  private replaceStructures(assets: EnvironmentAssets): void {
    const model = assets.getModel('structures');
    if (!model) return;
    const swap = (host: THREE.Group | null, name: string, scale: number) => {
      const template = model.getObjectByName(name);
      if (!host || !template) return;
      for (const child of [...host.children]) {
        if (child.userData.blenderStructure) host.remove(child);
        else if (!child.userData.cabinStageAdd) child.visible = false;
      }
      const clone = template.clone(true);
      clone.userData.blenderStructure = true;
      clone.scale.setScalar(scale);
      clone.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
      host.add(clone);
    };
    swap(this.cabin, 'Cabin', 0.95);
    swap(this.tower, 'Watchtower', 0.95);
  }

  /** Extract every mesh of a PH prop, normalised to a target height with its origin at ground centre. */
  private extractMeshes(name: 'grass' | 'fern' | 'rocks' | 'stump' | 'log', targetHeight: number) {
    const model = this.env?.getModel(name);
    if (!model) return [];
    model.updateMatrixWorld(true);
    const out: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> = [];
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry.clone();
      // Keep rotation/scale of the node but discard its translation so variants align.
      const local = new THREE.Matrix4().extractRotation(object.matrixWorld);
      const scale = new THREE.Vector3();
      object.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
      local.scale(scale);
      geometry.applyMatrix4(local);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox;
      if (!box) return;
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      geometry.translate(-center.x, -box.min.y, -center.z);
      if (size.y > 0.001) geometry.scale(targetHeight / size.y, targetHeight / size.y, targetHeight / size.y);
      const material = (Array.isArray(object.material) ? object.material[0] : object.material).clone();
      material.side = THREE.DoubleSide;
      this.disposables.push(geometry, material);
      out.push({ geometry, material });
    });
    return out;
  }

  /** Amazon rainforest: Blender-authored buttress trees, palms and dense undergrowth. */
  private replaceForest(assets: EnvironmentAssets): void {
    for (const obj of this.legacyForest) obj.visible = false;
    const jungle = assets.getModel('jungle');
    if (!jungle) return;
    const rng = createLocalRng(9187);
    const variants = ['JungleTree_A', 'JungleTree_B', 'JungleTree_C', 'PalmTree_A', 'PalmTree_B'];
    const undergrowth = ['Undergrowth_A', 'Undergrowth_B'];

    const placements: Array<{ x: number; z: number; scale: number; yaw: number }> = [];
    const pinePlaces: typeof placements = [];
    const silhouettes: typeof placements = [];
    for (let i = 0; i < 820; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = CONFIG.arenaRadius + 1.0 + Math.sqrt(rng()) * (CONFIG.visualForestRadius - CONFIG.arenaRadius);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (this.isInRiver(x, z, 3.5)) continue; // keep the river channel open
      const scale = 0.72 + rng() * 0.75;
      const p = { x, z, scale, yaw: rng() * Math.PI * 2 };
      if (radius > CONFIG.forestRadius + 6) {
        silhouettes.push(p);
      } else if (x < -3) {
        pinePlaces.push(p);
        this.obstacles.push({ x, z, radius: 0.32 * scale });
      } else {
        placements.push(p);
        this.obstacles.push({ x, z, radius: 0.38 * scale });
      }
    }
    this.instancePineBiome(assets, pinePlaces, silhouettes, rng);

    const dummy = new THREE.Object3D();
    const buckets = variants.map(() => [] as typeof placements);
    placements.forEach((p, i) => buckets[i % variants.length].push(p));
    variants.forEach((name, v) => {
      const template = jungle.getObjectByName(name);
      if (!template || !buckets[v].length) return;
      template.updateMatrixWorld(true);
      const inv = template.matrixWorld.clone().invert();
      const parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4 }> = [];
      template.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          parts.push({
            geometry: o.geometry,
            material: Array.isArray(o.material) ? o.material[0] : o.material,
            local: inv.clone().multiply(o.matrixWorld),
          });
        }
      });
      for (const part of parts) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, buckets[v].length);
        inst.castShadow = true;
        inst.receiveShadow = true;
        buckets[v].forEach((p, j) => {
          dummy.position.set(p.x, -0.25, p.z);
          dummy.rotation.set(0, p.yaw, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          inst.setMatrixAt(j, dummy.matrix.clone().multiply(part.local));
        });
        inst.instanceMatrix.needsUpdate = true;
        this.biomeGroup.add(inst);
        if (part.material.alphaTest > 0) this.windObjects.push({ mesh: inst, phase: v * 1.4, amp: 0.005 });
      }
    });

    // Landmark inner rainforest trees with per-tree fade materials for camera occlusion.
    for (const tree of this.innerTrees) {
      const holder = tree as typeof tree & { group?: THREE.Group };
      if (!holder.group) continue;
      for (const child of [...holder.group.children]) {
        if (child.userData.legacyCanopy) holder.group.remove(child);
      }
      const template = jungle.getObjectByName(
        tree.x < -3 ? 'Undergrowth_A' : variants[Math.floor(rng() * 3)],
      );
      if (tree.x < -3) {
        // West pine biome landmark: reuse the tall dark pine silhouette template.
        const pine = this.makePineParts(assets);
        const fade: THREE.MeshStandardMaterial[] = [];
        for (const part of pine) {
          const mat = part.material.clone() as THREE.MeshStandardMaterial;
          const mesh = new THREE.Mesh(part.geometry, mat);
          mesh.userData.legacyCanopy = true;
          mesh.castShadow = true;
          holder.group.add(mesh);
          fade.push(mat);
          this.disposables.push(mat);
        }
        tree.fadeMaterials = fade;
        this.windObjects.push({ mesh: holder.group, phase: rng() * 6, amp: 0.012 });
        continue;
      }
      if (!template) continue;
      const clone = template.clone(true);
      const fadeMats: THREE.MeshStandardMaterial[] = [];
      clone.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const mat = (Array.isArray(o.material) ? o.material[0] : o.material).clone() as THREE.MeshStandardMaterial;
          o.material = mat;
          o.castShadow = true;
          fadeMats.push(mat);
          this.disposables.push(mat);
        }
      });
      clone.userData.legacyCanopy = true;
      clone.scale.setScalar(0.9 + rng() * 0.25);
      holder.group.add(clone);
      tree.fadeMaterials = fadeMats;
      this.windObjects.push({ mesh: holder.group, phase: rng() * 6, amp: 0.014 });
    }

    // Dense rainforest floor undergrowth
    const underPlaces: Array<{ x: number; z: number; scale: number; yaw: number }> = [];
    for (let i = 0; i < 260; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = 8.5 + rng() * (CONFIG.arenaRadius + 15);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (Math.hypot(x, z) < 7.5 || this.isInRiver(x, z, 2.8)) continue;
      underPlaces.push({ x, z, scale: 0.55 + rng() * 0.55, yaw: rng() * Math.PI * 2 });
    }
    const uBuckets = undergrowth.map(() => [] as typeof underPlaces);
    underPlaces.forEach((p, i) => uBuckets[i % undergrowth.length].push(p));
    undergrowth.forEach((name, v) => {
      const template = jungle.getObjectByName(name);
      if (!template || !uBuckets[v].length) return;
      template.updateMatrixWorld(true);
      const inv = template.matrixWorld.clone().invert();
      template.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const local = inv.clone().multiply(o.matrixWorld);
        const inst = new THREE.InstancedMesh(o.geometry, o.material, uBuckets[v].length);
        inst.receiveShadow = true;
        uBuckets[v].forEach((p, j) => {
          dummy.position.set(p.x, -0.04, p.z);
          dummy.rotation.set(0, p.yaw, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          inst.setMatrixAt(j, dummy.matrix.clone().multiply(local));
        });
        inst.instanceMatrix.needsUpdate = true;
        this.biomeGroup.add(inst);
      });
    });

    for (const tree of this.innerTrees) this.choppableTrees.push({ x: tree.x, z: tree.z, cooldown: 0 });
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2 + 0.13;
      const r = CONFIG.arenaRadius + 1.4;
      this.choppableTrees.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, cooldown: 0 });
    }
    this.createRiver(assets);
  }

  /** Winding Amazon river from the user's amazon_forest.py generator. */
  riverCenterX(z: number): number {
    return riverX(z);
  }

  get riverWidth(): number {
    return RIVER_HALF_WIDTH * 2;
  }

  isInRiver(x: number, z: number, extra = 0): boolean {
    return isAmazonRiver(x, z, extra);
  }

  groundHeight(x: number, z: number): number {
    return amazonHeight(x, z);
  }

  private createRiver(assets: EnvironmentAssets): void {
    const segments = 72;
    const zMin = -46;
    const zMax = 46;
    const half = this.riverWidth * 0.5;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const z = zMin + t * (zMax - zMin);
      const cx = this.riverCenterX(z);
      positions.push(cx - half, 0.055, z, cx + half, 0.055, z);
      uvs.push(0, t * 14, 1, t * 14);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color('#143b33') },
        uShallow: { value: new THREE.Color('#2c6b59') },
        uFoam: { value: new THREE.Color('#9fc4b5') },
        uFogColor: { value: this.fog.color.clone() },
        uFogNear: { value: this.fog.near },
        uFogFar: { value: this.fog.far },
      },
      vertexShader: `
        varying vec2 vUv;
        varying float vFogDepth;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vFogDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uDeep, uShallow, uFoam, uFogColor;
        uniform float uFogNear, uFogFar;
        varying vec2 vUv;
        varying float vFogDepth;
        void main() {
          float w1 = sin(vUv.y * 9.0 - uTime * 2.2 + sin(vUv.x * 6.0 + uTime) * 1.2);
          float w2 = sin(vUv.y * 21.0 - uTime * 3.4 + vUv.x * 11.0);
          float ripple = 0.5 + 0.25 * w1 + 0.15 * w2;
          float edge = min(vUv.x, 1.0 - vUv.x);
          vec3 col = mix(uDeep, uShallow, ripple * (1.0 - edge * 0.5));
          float foam = smoothstep(0.16, 0.02, edge) * (0.45 + 0.35 * sin(vUv.y * 34.0 - uTime * 2.8));
          col = mix(col, uFoam, clamp(foam, 0.0, 0.6));
          float fog = smoothstep(uFogNear, uFogFar, vFogDepth);
          gl_FragColor = vec4(mix(col, uFogColor, fog), 0.92);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const water = new THREE.Mesh(geo, mat);
    water.receiveShadow = true;
    this.biomeGroup.add(water);
    this.waterMaterial = mat;
    this.disposables.push(geo, mat);

    // Mossy riverbank stones + lily pads (no boxy bank segments)
    const lilyMat = new THREE.MeshStandardMaterial({ color: '#3b6b3f', roughness: 0.8, side: THREE.DoubleSide });
    const lilyGeo = new THREE.CircleGeometry(0.28, 10);
    this.disposables.push(lilyMat, lilyGeo);
    const stones = assets.getMeshes('rocks');
    const rng = createLocalRng(6061);
    for (let i = 0; i < 48; i += 1) {
      const z = zMin + rng() * (zMax - zMin);
      const side = i % 2 ? 1 : -1;
      const x = this.riverCenterX(z) + side * (half + 0.25 + rng() * 0.6);
      const part = stones.length ? stones[i % stones.length] : null;
      if (part) {
        const rock = new THREE.Mesh(part.geometry, part.material);
        rock.position.set(x, -0.04, z);
        rock.rotation.y = rng() * Math.PI * 2;
        rock.scale.setScalar(0.16 + rng() * 0.16);
        rock.castShadow = true;
        rock.receiveShadow = true;
        this.biomeGroup.add(rock);
      }
      if (i % 3 === 0) {
        const pad = new THREE.Mesh(lilyGeo, lilyMat);
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(this.riverCenterX(z) + (rng() - 0.5) * (this.riverWidth - 1), 0.07, z + (rng() - 0.5));
        this.biomeGroup.add(pad);
      }
    }
  }

  /** Dark pine biome: bark-textured trunks + crossed alpha-tested needle cards. */
  private makePineParts(assets: EnvironmentAssets) {
    const trunkGeo = new THREE.CylinderGeometry(0.09, 0.28, 8.6, 7);
    trunkGeo.translate(0, 4.3, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: assets.getTexture('knotted_pine_bark_diffuse'),
      normalMap: assets.getTexture('knotted_pine_bark_nor_gl'),
      color: '#7f6c5a', roughness: 0.95,
    });
    const card = new THREE.PlaneGeometry(4.0, 6.8);
    card.translate(0, 4.8, 0);
    const cards = [0, 1, 2].map((i) => {
      const c = card.clone();
      c.rotateY((i * Math.PI) / 3);
      return c;
    });
    card.dispose();
    const canopyGeo = cards[0];
    // Merge the 3 rotated cards into one geometry for a single instanced draw call.
    const merged = new THREE.BufferGeometry();
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const c of cards) {
      const p = c.attributes.position, n = c.attributes.normal, u = c.attributes.uv;
      const base = pos.length / 3;
      for (let i = 0; i < p.count; i += 1) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        nor.push(n.getX(i), n.getY(i), n.getZ(i));
        uv.push(u.getX(i), u.getY(i));
      }
      const index = c.getIndex();
      if (index) for (let i = 0; i < index.count; i += 1) idx.push(base + index.getX(i));
      if (c !== canopyGeo) c.dispose();
    }
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    merged.setIndex(idx);
    const canopyMat = new THREE.MeshStandardMaterial({
      map: assets.getTexture('pine_branch'),
      alphaTest: 0.32, side: THREE.DoubleSide, color: '#6b8070', roughness: 0.95,
    });
    this.disposables.push(trunkGeo, trunkMat, merged, canopyMat);
    return [
      { geometry: trunkGeo, material: trunkMat as THREE.Material },
      { geometry: merged, material: canopyMat as THREE.Material },
    ];
  }

  private instancePineBiome(
    assets: EnvironmentAssets,
    pinePlaces: Array<{ x: number; z: number; scale: number; yaw: number }>,
    silhouettes: Array<{ x: number; z: number; scale: number; yaw: number }>,
    rng: () => number,
  ): void {
    const parts = this.makePineParts(assets);
    const dummy = new THREE.Object3D();
    const place = (list: typeof pinePlaces, shadows: boolean, distant = false) => {
      for (const part of parts) {
        const mat = distant ? (part.material as THREE.MeshStandardMaterial).clone() : part.material;
        if (distant) {
          (mat as THREE.MeshStandardMaterial).color.multiplyScalar(0.62);
          this.disposables.push(mat);
        }
        const inst = new THREE.InstancedMesh(part.geometry, mat, list.length);
        inst.castShadow = shadows;
        inst.receiveShadow = !distant;
        list.forEach((p, j) => {
          dummy.position.set(p.x, -0.25, p.z);
          dummy.rotation.set(0, p.yaw, 0);
          dummy.scale.setScalar(p.scale * (distant ? 1.35 : 1));
          dummy.updateMatrix();
          inst.setMatrixAt(j, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        this.biomeGroup.add(inst);
        if (!distant && part.material === parts[1].material) {
          this.windObjects.push({ mesh: inst, phase: rng() * 2, amp: 0.005 });
        }
      }
    };
    if (pinePlaces.length) place(pinePlaces, true);
    const westSil = silhouettes.filter((p) => p.x < -3);
    const eastSil = silhouettes.filter((p) => p.x >= -3);
    if (westSil.length) place(westSil, false, true);
    // Distant Amazon canopy silhouettes: simple broadleaf cards in dark green
    if (eastSil.length) {
      const card = new THREE.PlaneGeometry(6, 9);
      card.translate(0, 5.2, 0);
      const mat = new THREE.MeshStandardMaterial({
        map: assets.getTexture('jungle_leaves'), alphaTest: 0.4,
        side: THREE.DoubleSide, color: '#4b5e4c', roughness: 0.95,
      });
      const inst = new THREE.InstancedMesh(card, mat, eastSil.length);
      eastSil.forEach((p, j) => {
        dummy.position.set(p.x, -0.25, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.setScalar(p.scale * 1.3);
        dummy.updateMatrix();
        inst.setMatrixAt(j, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.biomeGroup.add(inst);
      this.disposables.push(card, mat);
    }
  }

  private replaceGrass(
    grass: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>,
    fern: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>,
  ): void {
    for (const obj of this.legacyGrass) obj.visible = false;
    const rng = createLocalRng(4271);
    const dummy = new THREE.Object3D();
    const parts = [...grass, ...fern];
    const count = 1800;
    const groups = parts.map(() => [] as number[]);
    for (let i = 0; i < count; i += 1) groups[i % parts.length].push(i);
    parts.forEach((part, v) => {
      const indices = groups[v];
      const inst = new THREE.InstancedMesh(part.geometry, part.material, indices.length);
      inst.receiveShadow = true;
      indices.forEach((_, j) => {
        const angle = rng() * Math.PI * 2;
        const radius = 2.6 + Math.sqrt(rng()) * (CONFIG.forestRadius - 3.0);
        dummy.position.set(Math.cos(angle) * radius, -0.04, Math.sin(angle) * radius);
        dummy.rotation.set((rng() - 0.5) * 0.12, rng() * Math.PI * 2, (rng() - 0.5) * 0.12);
        const s = 0.65 + rng() * 0.95;
        dummy.scale.set(s, s * (0.8 + rng() * 0.6), s);
        dummy.updateMatrix();
        inst.setMatrixAt(j, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.biomeGroup.add(inst);
      this.windObjects.push({ mesh: inst, phase: v * 1.3, amp: 0.008 });
    });
  }

  private replaceRocks(rocks: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>): void {
    for (const obj of this.legacyRocks) obj.visible = false;
    const rng = createLocalRng(7717);
    const places: Array<[number, number, number]> = [
      [-6.8, -5.2, 0.7], [7.2, -4.6, 0.85], [-10.5, 8.2, 0.9], [9.8, 9.4, 0.75],
      [3.2, -10.8, 0.65], [-2.6, 9.8, 0.6], [14, -7, 1.0], [-15, -8, 0.8],
    ];
    places.forEach(([x, z, scale], i) => {
      const part = rocks[i % rocks.length];
      const rock = new THREE.Mesh(part.geometry, part.material);
      rock.position.set(x, -0.08, z);
      rock.rotation.set(0, rng() * Math.PI * 2, 0);
      rock.scale.setScalar(scale * 1.1);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.biomeGroup.add(rock);
    });
  }

  private scatterForestFloor(): void {
    const stumps = this.extractMeshes('stump', 0.6);
    const logs = this.extractMeshes('log', 1.8);
    const rng = createLocalRng(31337);
    for (let i = 0; i < 12; i += 1) {
      const parts = i % 2 ? stumps : logs;
      if (!parts.length) continue;
      const part = parts[i % parts.length];
      const angle = rng() * Math.PI * 2;
      const radius = 6 + rng() * (CONFIG.forestRadius - 8);
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.position.set(Math.cos(angle) * radius, -0.03, Math.sin(angle) * radius);
      mesh.rotation.y = rng() * Math.PI * 2;
      mesh.scale.setScalar(0.7 + rng() * 0.6);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.biomeGroup.add(mesh);
    }
  }

  /** Gentle wind motion on foliage and ground cover; disabled by reduced-motion callers. */
  updateWind(elapsed: number, delta = 0.016): void {
    if (this.waterMaterial) this.waterMaterial.uniforms.uTime.value = elapsed;
    for (const tree of this.choppableTrees) tree.cooldown = Math.max(0, tree.cooldown - delta);
    for (let i = this.windObjects.length - 1; i >= 0; i -= 1) {
      const entry = this.windObjects[i];
      if (entry.shake !== undefined) {
        entry.shake -= delta;
        if (entry.shake <= 0) {
          entry.mesh.rotation.z = 0;
          this.windObjects.splice(i, 1);
          continue;
        }
        entry.mesh.rotation.z = Math.sin(elapsed * 22) * entry.amp * Math.min(1, entry.shake);
        continue;
      }
      if (entry.mesh instanceof THREE.InstancedMesh) {
        entry.mesh.rotation.z = Math.sin(elapsed * 0.85 + entry.phase) * entry.amp;
      } else {
        entry.mesh.rotation.z = Math.sin(elapsed * 1.1 + entry.phase) * entry.amp * 4;
      }
    }
  }

  /** Progressive home repair driven by chopping trees and depositing wood. */
  setCabinStage(stage: number): void {
    const clamped = THREE.MathUtils.clamp(Math.floor(stage), 0, 4);
    if (clamped <= this.cabinStage || !this.cabin) return;
    this.cabinStage = clamped;
    const plank = new THREE.MeshStandardMaterial({
      map: this.env?.getTexture('oak_wood_planks_diffuse') ?? null,
      normalMap: this.env?.getTexture('oak_wood_planks_nor_gl') ?? null,
      color: '#b49470', roughness: 0.9,
    });
    const stone = new THREE.MeshStandardMaterial({
      map: this.env?.getTexture('mossy_rock_diffuse') ?? null,
      color: '#9c9c94', roughness: 0.95,
    });
    this.disposables.push(plank, stone);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.userData.cabinStageAdd = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.cabin!.add(mesh);
      this.disposables.push(geo);
      return mesh;
    };
    if (clamped >= 1) {
      // Foundation + stacked chopped logs beside the entrance.
      add(new THREE.BoxGeometry(5.4, 0.35, 4.6), stone, 0, 0.17, 0);
      for (let i = 0; i < 4; i += 1) {
        const log = add(new THREE.CylinderGeometry(0.13, 0.13, 1.5, 7), plank, -2.9, 0.18 + (i % 2) * 0.22, 1.1 + Math.floor(i / 2) * 0.28);
        log.rotation.z = Math.PI / 2;
      }
    }
    if (clamped >= 2) {
      for (const x of [-1.9, 1.9]) add(new THREE.BoxGeometry(0.22, 2.9, 0.24), plank, x, 1.45, 2.13);
      add(new THREE.BoxGeometry(5.1, 0.22, 0.22), plank, 0, 2.9, 2.13);
      add(new THREE.BoxGeometry(1.3, 0.16, 0.24), plank, 0, 2.06, 2.14);
    }
    if (clamped >= 3) {
      const roof = add(new THREE.ConeGeometry(4.1, 2.2, 4), plank, 0, 3.9, 0);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.12, 1, 0.98);
      add(new THREE.BoxGeometry(0.8, 0.18, 0.8), stone, 1.2, 5.3, -0.9);
    }
    if (clamped >= 4) {
      this.cabinLight = new THREE.PointLight('#ffb15a', 14, 11, 1.8);
      this.cabinLight.position.set(0, 2.0, 2.5);
      this.cabin.add(this.cabinLight);
      add(new THREE.BoxGeometry(1.6, 0.14, 0.7), plank, 0, 0.14, 2.6);
      add(new THREE.BoxGeometry(1.8, 0.3, 0.3), plank, 0, 2.9, 2.5);
    }
  }

  get cabinRepairStage(): number {
    return this.cabinStage;
  }

  getRiverPoints(): Array<{ x: number; z: number }> {
    const out: Array<{ x: number; z: number }> = [];
    for (let z = -AMAZON_SIZE * 0.5; z <= AMAZON_SIZE * 0.5; z += 4) out.push({ x: this.riverCenterX(z), z });
    return out;
  }

  /** Point data for the top-down forest map. */
  getMapPoints(): {
    trees: Array<{ x: number; z: number; fruit: boolean }>;
    rocks: Array<{ x: number; z: number }>;
  } {
    const fruitCoords = new Set(this.fruitTrees.map((t) => `${t.x.toFixed(1)},${t.z.toFixed(1)}`));
    const trees = this.choppableTrees.map((t) => ({
      x: t.x, z: t.z, fruit: fruitCoords.has(`${t.x.toFixed(1)},${t.z.toFixed(1)}`),
    }));
    const rocks = this.obstacles
      .filter((o) => o.radius >= 0.55 && o.radius < 0.95)
      .map((o) => ({ x: o.x, z: o.z }));
    return { trees, rocks };
  }

  /** Add visible fruit clusters to a few clearing trees so harvesting reads clearly. */
  addFruitTrees(): void {
    if (this.fruitTrees.length) return;
    const fruitMat = new THREE.MeshStandardMaterial({
      color: '#b72b34', roughness: 0.42, emissive: '#3a080c', emissiveIntensity: 0.3,
    });
    const fruitGeo = new THREE.SphereGeometry(0.09, 7, 6);
    this.disposables.push(fruitMat, fruitGeo);
    for (const tree of this.innerTrees) {
      if (!tree.group || this.fruitTrees.length >= 4) continue;
      if (this.fruitTrees.length % 2 === 1) continue;
      const cluster = new THREE.Group();
      for (let i = 0; i < 9; i += 1) {
        const a = (i / 9) * Math.PI * 2;
        const r = 0.55 + (i % 3) * 0.28;
        const fruit = new THREE.Mesh(fruitGeo, fruitMat);
        fruit.position.set(Math.cos(a) * r, 2.2 + (i % 4) * 0.5, Math.sin(a) * r);
        cluster.add(fruit);
      }
      tree.group.add(cluster);
      this.fruitTrees.push({ x: tree.x, z: tree.z, group: cluster });
    }
  }

  nearestFruitTree(x: number, z: number, maxDist: number): { x: number; z: number; group: THREE.Group } | null {
    let best = null;
    let bestD = maxDist;
    for (const tree of this.fruitTrees) {
      const d = Math.hypot(tree.x - x, tree.z - z);
      if (d < bestD) { bestD = d; best = tree; }
    }
    return best;
  }

  nearestChoppableTree(x: number, z: number, maxDist: number): { x: number; z: number } | null {
    let best = null;
    let bestD = maxDist;
    for (const tree of this.choppableTrees) {
      if (tree.cooldown > 0) continue;
      const d = Math.hypot(tree.x - x, tree.z - z);
      if (d < bestD) { bestD = d; best = tree; }
    }
    return best ? { x: best.x, z: best.z } : null;
  }

  markTreeChopped(x: number, z: number): void {
    for (const tree of this.choppableTrees) {
      if (Math.hypot(tree.x - x, tree.z - z) < 0.5) {
        tree.cooldown = CONFIG.resource.woodRespawn;
        break;
      }
    }
    this.shakeTree(x, z);
  }

  /** Shake a nearby tree when the player chops it. */
  shakeTree(x: number, z: number): void {
    for (const tree of this.innerTrees) {
      if (Math.hypot(tree.x - x, tree.z - z) < 2.2 && tree.group) {
        this.windObjects.push({ mesh: tree.group, phase: 0, amp: 0.09, shake: 0.7 });
      }
    }
  }

  setQuality(quality: 'low' | 'medium' | 'high' | 'ultra'): void {
    const size = quality === 'low' ? 512 : quality === 'medium' ? 768 : quality === 'ultra' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.sun.castShadow = quality !== 'low';
  }

  /** Fade trees that sit between the camera and the player (or infected). */
  updateOcclusion(camera: THREE.Camera, targets: THREE.Vector3[], delta: number): void {
    const camX = camera.position.x;
    const camZ = camera.position.z;
    for (const tree of this.innerTrees) {
      this.treePoint.set(tree.x, 2.8 * tree.scale, tree.z);
      const treeDist = Math.hypot(tree.x - camX, tree.z - camZ);
      const treeNdc = this.treePoint.clone().project(camera);
      let occludes = false;
      for (const target of targets) {
        const targetDist = Math.hypot(target.x - camX, target.z - camZ);
        if (targetDist <= treeDist) continue;
        // Segment distance in XZ from the tree to the camera->target line.
        const vx = target.x - camX;
        const vz = target.z - camZ;
        const len2 = vx * vx + vz * vz;
        const t = len2 > 0.001 ? THREE.MathUtils.clamp(((tree.x - camX) * vx + (tree.z - camZ) * vz) / len2, 0, 1) : 0;
        const px = camX + vx * t;
        const pz = camZ + vz * t;
        const segmentDist = Math.hypot(tree.x - px, tree.z - pz);
        if (segmentDist < 2.4 + tree.scale) {
          occludes = true;
          break;
        }
        this.targetPoint.copy(target).setY(1.1).project(camera);
        if (Math.hypot(treeNdc.x - this.targetPoint.x, treeNdc.y - this.targetPoint.y) < 0.14) {
          occludes = true;
          break;
        }
      }
      const goal = occludes ? 0.14 : 1;
      tree.opacity += (goal - tree.opacity) * (1 - Math.exp(-11 * delta));
      const opacity = tree.opacity;
      for (const material of tree.fadeMaterials ?? [tree.trunkMat, tree.canopyMat]) {
        material.opacity = opacity;
        material.transparent = opacity < 0.99;
        material.depthWrite = opacity > 0.9;
      }
    }
  }

  private createGround(rng: () => number): void {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create ground texture context.');
    ctx.fillStyle = '#3b4a35';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 5200; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1 + rng() * 5;
      const shade = Math.floor(50 + rng() * 45);
      ctx.fillStyle = `rgba(${shade - 6}, ${shade + 12}, ${shade - 14}, ${0.12 + rng() * 0.18})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 700; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      ctx.strokeStyle = `rgba(120, 140, 80, ${0.08 + rng() * 0.12})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rng() - 0.5) * 8, y - 4 - rng() * 8);
      ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(10, 10);
    this.disposables.push(texture);

    const groundGeo = new THREE.PlaneGeometry(620, 620);
    const groundMat = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.95,
      metalness: 0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.group.add(ground);
    this.pbrMaterials.ground = groundMat;
    this.disposables.push(groundGeo, groundMat);

    // Worn earth clearing around the campfire
    const dirtCanvas = document.createElement('canvas');
    dirtCanvas.width = 256;
    dirtCanvas.height = 256;
    const dctx = dirtCanvas.getContext('2d');
    if (!dctx) throw new Error('Could not create clearing texture context.');
    const grad = dctx.createRadialGradient(128, 128, 12, 128, 128, 128);
    grad.addColorStop(0, 'rgba(94, 75, 52, 0.78)');
    grad.addColorStop(0.55, 'rgba(84, 74, 52, 0.52)');
    grad.addColorStop(1, 'rgba(70, 78, 52, 0)');
    dctx.fillStyle = grad;
    dctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i += 1) {
      const x = rng() * 256;
      const y = rng() * 256;
      const shade = Math.floor(60 + rng() * 50);
      dctx.fillStyle = `rgba(${shade}, ${shade - 10}, ${shade - 22}, 0.18)`;
      dctx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
    }
    // Dirt paths radiating from the campfire to the cabin, watchtower and treeline.
    dctx.lineCap = 'round';
    for (const [angle, width] of [[-2.35, 13], [-0.72, 11], [0.85, 9], [2.4, 8]] as const) {
      dctx.strokeStyle = 'rgba(118, 88, 56, 0.42)';
      dctx.lineWidth = width;
      dctx.beginPath();
      dctx.moveTo(128, 128);
      const midX = 128 + Math.cos(angle + 0.15) * 65;
      const midY = 128 + Math.sin(angle + 0.15) * 65;
      const endX = 128 + Math.cos(angle) * 130;
      const endY = 128 + Math.sin(angle) * 130;
      dctx.quadraticCurveTo(midX, midY, endX, endY);
      dctx.stroke();
    }
    const dirtTexture = new THREE.CanvasTexture(dirtCanvas);
    dirtTexture.colorSpace = THREE.SRGBColorSpace;
    const dirtGeo = new THREE.CircleGeometry(CONFIG.arenaRadius + 1.5, 48);
    const dirtMat = new THREE.MeshStandardMaterial({
      map: dirtTexture,
      transparent: true,
      roughness: 0.96,
      depthWrite: false,
    });
    const dirt = new THREE.Mesh(dirtGeo, dirtMat);
    dirt.rotation.x = -Math.PI / 2;
    dirt.position.y = 0.008;
    dirt.receiveShadow = true;
    this.group.add(dirt);
    this.pbrMaterials.dirt = dirtMat;
    this.disposables.push(dirtTexture, dirtGeo, dirtMat);
  }

  private createForest(rng: () => number): void {
    const treeCount = 260;
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 2.3, 6);
    const lowerGeo = new THREE.ConeGeometry(1.35, 3.1, 7);
    const upperGeo = new THREE.ConeGeometry(0.95, 2.6, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4b3524', roughness: 0.95, flatShading: true });
    const foliageMat = new THREE.MeshStandardMaterial({ color: '#254632', roughness: 0.94, flatShading: true });
    const foliageTopMat = new THREE.MeshStandardMaterial({ color: '#2f563a', roughness: 0.92, flatShading: true });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const lowers = new THREE.InstancedMesh(lowerGeo, foliageMat, treeCount);
    const uppers = new THREE.InstancedMesh(upperGeo, foliageTopMat, treeCount);
    trunks.castShadow = true;
    lowers.castShadow = true;
    uppers.castShadow = true;
    lowers.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < treeCount; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = CONFIG.arenaRadius + 1.5 + rng() * 24;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const scale = 0.8 + rng() * 0.95;

      dummy.position.set(x, 1.1 * scale, z);
      dummy.scale.setScalar(scale);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 2.85 * scale, z);
      dummy.updateMatrix();
      lowers.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 4.4 * scale, z);
      dummy.updateMatrix();
      uppers.setMatrixAt(i, dummy.matrix);

      tint.setHSL(0.34 + rng() * 0.06, 0.28 + rng() * 0.14, 0.16 + rng() * 0.1);
      lowers.setColorAt(i, tint);
      uppers.setColorAt(i, tint.clone().offsetHSL(0, 0, 0.03));
    }
    trunks.instanceMatrix.needsUpdate = true;
    lowers.instanceMatrix.needsUpdate = true;
    uppers.instanceMatrix.needsUpdate = true;
    if (lowers.instanceColor) lowers.instanceColor.needsUpdate = true;
    if (uppers.instanceColor) uppers.instanceColor.needsUpdate = true;

    this.group.add(trunks, lowers, uppers);
    this.legacyForest.push(trunks, lowers, uppers);
    this.pbrMaterials.trunk = trunkMat;
    this.pbrMaterials.foliage = foliageMat;
    this.pbrMaterials.foliageTop = foliageTopMat;
    this.disposables.push(
      trunkGeo, lowerGeo, upperGeo, trunkMat, foliageMat, foliageTopMat,
    );
  }

  private createInnerProps(rng: () => number): void {
    // A handful of landmark trees inside the clearing that shape movement.
    const innerTreeCount = 9;
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 2.6, 7);
    const canopyGeo = new THREE.ConeGeometry(1.5, 3.6, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#573b26', roughness: 0.94, flatShading: true });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#30593b', roughness: 0.9, flatShading: true });
    this.disposables.push(trunkGeo, canopyGeo, trunkMat, canopyMat);

    const placements: Array<[number, number]> = [
      [-9.5, -8], [9.5, -8.5], [-13, 4.5], [12.8, 5], [-5.5, 12.5], [6, 12], [-14, -2], [14.5, -1], [0, -14],
    ];
    for (let i = 0; i < innerTreeCount; i += 1) {
      const [bx, bz] = placements[i];
      const x = bx + (rng() - 0.5) * 1.2;
      const z = bz + (rng() - 0.5) * 1.2;
      const scale = 0.85 + rng() * 0.35;
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      tree.scale.setScalar(scale);
      const treeTrunkMat = trunkMat.clone();
      const treeCanopyMat = canopyMat.clone();
      this.disposables.push(treeTrunkMat, treeCanopyMat);

      const trunk = new THREE.Mesh(trunkGeo, treeTrunkMat);
      trunk.position.y = 1.3;
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      tree.add(trunk);

      const canopy = new THREE.Mesh(canopyGeo, treeCanopyMat);
      canopy.position.y = 3.7;
      canopy.castShadow = true;
      canopy.userData.legacyCanopy = true;
      tree.add(canopy);

      const canopy2 = new THREE.Mesh(canopyGeo, treeCanopyMat);
      canopy2.position.y = 5.1;
      canopy2.scale.setScalar(0.7);
      canopy2.castShadow = true;
      canopy2.userData.legacyCanopy = true;
      tree.add(canopy2);

      this.group.add(tree);
      this.obstacles.push({ x, z, radius: 0.62 * scale });
      const record = { x, z, scale, trunkMat: treeTrunkMat, canopyMat: treeCanopyMat, opacity: 1, group: tree };
      this.innerTrees.push(record);
    }

    // Boulders
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: '#6a6e68', roughness: 0.95, flatShading: true });
    this.pbrMaterials.rock = rockMat;
    this.disposables.push(rockGeo, rockMat);
    const rockPlaces: Array<[number, number, number]> = [
      [-6.8, -5.2, 0.7], [7.2, -4.6, 0.85], [-10.5, 8.2, 0.9], [9.8, 9.4, 0.75],
      [3.2, -10.8, 0.65], [-2.6, 9.8, 0.6], [14, -7, 1.0], [-15, -8, 0.8],
    ];
    for (const [x, z, scale] of rockPlaces) {
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.position.set(x, 0.4 * scale, z);
      rock.scale.set(scale * 1.2, scale * 0.72, scale);
      rock.rotation.set(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.3);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.group.add(rock);
      this.legacyRocks.push(rock);
      this.obstacles.push({ x, z, radius: scale * 0.95 });
    }

    // Grass tufts, instanced for cheap ground detail
    const tuftCount = 900;
    const tuftGeo = new THREE.ConeGeometry(0.11, 0.42, 3);
    const tuftMat = new THREE.MeshStandardMaterial({ color: '#587446', roughness: 0.95, flatShading: true });
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tuftCount; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = 2.8 + Math.sqrt(rng()) * (CONFIG.arenaRadius - 3);
      dummy.position.set(Math.cos(angle) * radius, 0.2, Math.sin(angle) * radius);
      dummy.rotation.set((rng() - 0.5) * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.3);
      dummy.scale.set(0.7 + rng() * 0.8, 0.65 + rng() * 0.9, 0.7 + rng() * 0.8);
      dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);
    }
    tufts.instanceMatrix.needsUpdate = true;
    this.group.add(tufts);
    this.legacyGrass.push(tufts);
    this.disposables.push(tuftGeo, tuftMat);
  }

  private createStructures(rng: () => number): void {
    const wood = new THREE.MeshStandardMaterial({ color: '#5a4029', roughness: 0.92, flatShading: true });
    const darkWood = new THREE.MeshStandardMaterial({ color: '#39291c', roughness: 0.94, flatShading: true });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#2e2b2a', roughness: 0.9, flatShading: true });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#ffb85c' });
    this.pbrMaterials.wood = wood;
    this.pbrMaterials.darkWood = darkWood;
    this.pbrMaterials.roof = roofMat;
    this.disposables.push(wood, darkWood, roofMat, glowMat);

    // Wooden cabin at the north-west edge of the clearing.
    const cabin = new THREE.Group();
    cabin.position.set(-12.5, 0, -11.5);
    cabin.rotation.y = 0.45;
    const walls = new THREE.Mesh(new THREE.BoxGeometry(5, 2.9, 4.2), wood);
    walls.position.y = 1.45;
    walls.castShadow = true;
    walls.receiveShadow = true;
    cabin.add(walls);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.9, 2.1, 4), roofMat);
    roof.position.y = 3.85;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.1, 1, 0.95);
    roof.castShadow = true;
    cabin.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.0, 0.12), darkWood);
    door.position.set(0, 1.0, 2.12);
    cabin.add(door);
    for (const x of [-1.5, 1.5]) {
      const window = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.1), glowMat);
      window.position.set(x, 1.8, 2.12);
      cabin.add(window);
    }
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.8, 0.6), darkWood);
    chimney.position.set(1.2, 4.4, -0.9);
    cabin.add(chimney);
    cabin.traverse((o) => { if (o instanceof THREE.Mesh) this.disposables.push(o.geometry); });
    this.cabin = cabin;
    this.group.add(cabin);
    this.obstacles.push({ x: cabin.position.x, z: cabin.position.z, radius: 3.2 });

    // Wooden watchtower at the north-east edge.
    const tower = new THREE.Group();
    tower.position.set(14, 0, 16);
    tower.rotation.y = -0.35;
    for (const x of [-1.3, 1.3]) {
      for (const z of [-1.3, 1.3]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 6.2, 0.28), darkWood);
        leg.position.set(x, 3.1, z);
        leg.castShadow = true;
        tower.add(leg);
        this.disposables.push(leg.geometry);
      }
    }
    const platform = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.3, 3.6), wood);
    platform.position.y = 6.1;
    platform.castShadow = true;
    tower.add(platform);
    const railing = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.9, 0.16), wood);
    railing.position.set(0, 6.7, 1.72);
    tower.add(railing);
    const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(2.9, 1.6, 4), roofMat);
    towerRoof.position.y = 7.9;
    towerRoof.rotation.y = Math.PI / 4;
    towerRoof.castShadow = true;
    tower.add(towerRoof);
    const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.12, 6.1, 0.12), wood);
    ladder.position.set(0, 3.05, 1.5);
    ladder.rotation.x = -0.18;
    tower.add(ladder);
    tower.traverse((o) => { if (o instanceof THREE.Mesh) this.disposables.push(o.geometry); });
    this.tower = tower;
    this.group.add(tower);
    this.obstacles.push({ x: tower.position.x, z: tower.position.z, radius: 2.1 });
    void rng;
  }

  private createPerimeter(rng: () => number): void {
    // Broken timber palisade marks the edge of the safe clearing.
    const postGeo = new THREE.BoxGeometry(0.24, 1.45, 0.24);
    const postMat = new THREE.MeshStandardMaterial({ color: '#4f3926', roughness: 0.95 });
    this.pbrMaterials.post = postMat;
    const count = 64;
    const posts = new THREE.InstancedMesh(postGeo, postMat, count);
    posts.castShadow = true;
    posts.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const r = CONFIG.arenaRadius + 0.5 + (rng() - 0.5) * 0.25;
      dummy.position.set(Math.cos(angle) * r, 0.66, Math.sin(angle) * r);
      dummy.rotation.set(0, -angle + (rng() - 0.5) * 0.18, (rng() - 0.5) * 0.08);
      const inRiver = this.isInRiver(dummy.position.x, dummy.position.z, 1.6);
      dummy.scale.set(inRiver ? 0 : 1, inRiver ? 0 : 0.8 + rng() * 0.45, inRiver ? 0 : 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;
    this.group.add(posts);
    this.disposables.push(postGeo, postMat);
  }

  dispose(): void {
    for (const item of this.disposables) item.dispose();
    this.scene.remove(this.group, this.hemi, this.sun, this.stars, this.moon);
  }
}
