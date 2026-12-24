import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { CircleObstacle } from '../entities/Player';

const DAY_SKY = new THREE.Color('#7db8e8');
const NIGHT_SKY = new THREE.Color('#1c1b3a');
const DAY_FOG = new THREE.Color('#a8d4ef');
const NIGHT_FOG = new THREE.Color('#2d2c55');
const DAY_SUN = new THREE.Color('#fff5d6');
const NIGHT_MOON = new THREE.Color('#a4b9ff');
const DAY_HEMI_SKY = new THREE.Color('#cdeaff');
const NIGHT_HEMI_SKY = new THREE.Color('#464b80');
const DAY_HEMI_GROUND = new THREE.Color('#45523a');
const NIGHT_HEMI_GROUND = new THREE.Color('#1c1c36');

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
  private readonly innerTrees: Array<{
    x: number;
    z: number;
    scale: number;
    trunkMat: THREE.MeshStandardMaterial;
    canopyMat: THREE.MeshStandardMaterial;
    opacity: number;
  }> = [];
  private readonly disposables: Array<THREE.BufferGeometry | THREE.Material | THREE.Texture> = [];
  private readonly treePoint = new THREE.Vector3();
  private readonly targetPoint = new THREE.Vector3();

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

    this.createGround(rng);
    this.createForest(rng);
    this.createInnerProps(rng);
    this.createStructures(rng);
    this.createPerimeter(rng);

    scene.add(this.group);
  }

  setNightFactor(factor: number): void {
    const t = THREE.MathUtils.clamp(factor, 0, 1);
    (this.scene.background as THREE.Color).copy(DAY_SKY).lerp(NIGHT_SKY, t);
    this.fog.color.copy(DAY_FOG).lerp(NIGHT_FOG, t);
    this.fog.near = 24 - t * 8;
    this.fog.far = 72 - t * 18;
    this.sun.color.copy(DAY_SUN).lerp(NIGHT_MOON, t);
    this.sun.intensity = 2.4 - t * 1.25;
    this.sun.position.set(-14 + t * 8, 20 - t * 2, 10 - t * 20);
    this.hemi.color.copy(DAY_HEMI_SKY).lerp(NIGHT_HEMI_SKY, t);
    this.hemi.groundColor.copy(DAY_HEMI_GROUND).lerp(NIGHT_HEMI_GROUND, t);
    this.hemi.intensity = 1.5 - t * 0.55;
    this.starMaterial.opacity = Math.max(0, (t - 0.3) / 0.7) * 0.9;
    this.moonMaterial.opacity = Math.max(0, (t - 0.25) / 0.75) * 0.95;
  }

  setQuality(quality: 'low' | 'medium' | 'high'): void {
    const size = quality === 'low' ? 512 : quality === 'medium' ? 768 : 1024;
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
      for (const material of [tree.trunkMat, tree.canopyMat]) {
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

    const groundGeo = new THREE.PlaneGeometry(110, 110);
    const groundMat = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.95,
      metalness: 0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.group.add(ground);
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
      tree.add(canopy);

      const canopy2 = new THREE.Mesh(canopyGeo, treeCanopyMat);
      canopy2.position.y = 5.1;
      canopy2.scale.setScalar(0.7);
      canopy2.castShadow = true;
      tree.add(canopy2);

      this.group.add(tree);
      this.obstacles.push({ x, z, radius: 0.62 * scale });
      this.innerTrees.push({ x, z, scale, trunkMat: treeTrunkMat, canopyMat: treeCanopyMat, opacity: 1 });
    }

    // Boulders
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: '#6a6e68', roughness: 0.95, flatShading: true });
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
    this.disposables.push(tuftGeo, tuftMat);
  }

  private createStructures(rng: () => number): void {
    const wood = new THREE.MeshStandardMaterial({ color: '#5a4029', roughness: 0.92, flatShading: true });
    const darkWood = new THREE.MeshStandardMaterial({ color: '#39291c', roughness: 0.94, flatShading: true });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#2e2b2a', roughness: 0.9, flatShading: true });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#ffb85c' });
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
    this.group.add(cabin);
    this.obstacles.push({ x: cabin.position.x, z: cabin.position.z, radius: 3.2 });

    // Wooden watchtower at the north-east edge.
    const tower = new THREE.Group();
    tower.position.set(12.5, 0, -11);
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
    this.group.add(tower);
    this.obstacles.push({ x: tower.position.x, z: tower.position.z, radius: 2.1 });
    void rng;
  }

  private createPerimeter(rng: () => number): void {
    // Broken timber palisade marks the edge of the safe clearing.
    const postGeo = new THREE.BoxGeometry(0.24, 1.45, 0.24);
    const postMat = new THREE.MeshStandardMaterial({ color: '#4f3926', roughness: 0.95 });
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
      dummy.scale.set(1, 0.8 + rng() * 0.45, 1);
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
