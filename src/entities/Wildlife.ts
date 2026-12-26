import * as THREE from 'three';
import type { EnvironmentAssets } from '../assets/EnvironmentAssets';
import type { World } from '../systems/World';
import { amazonHeight } from '../systems/AmazonTerrain';

type Animal = {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  kind: 'Macaw' | 'Capybara' | 'Caiman' | 'Butterfly';
  orbit: number;
  radius: number;
  speed: number;
  y: number;
  baseX: number;
  baseZ: number;
  phase: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  deathTimer: number;
  hitFlash: number;
  attackCooldown: number;
  flee: number;
};

/** Ambient Amazon wildlife: macaws, morpho butterflies, capybaras and river caimans. */
export class Wildlife {
  readonly group = new THREE.Group();
  private readonly animals: Animal[] = [];

  constructor(private readonly assets: EnvironmentAssets, private readonly world: World) {}

  spawn(): void {
    const source = this.assets.getModel('wildlife');
    if (!source) return;
    const specs: Array<{ kind: Animal['kind']; count: number; clip: string }> = [
      { kind: 'Macaw', count: 3, clip: 'Macaw_Fly' },
      { kind: 'Butterfly', count: 6, clip: 'Butterfly_Fly' },
      { kind: 'Capybara', count: 3, clip: 'Capybara_Walk' },
      { kind: 'Caiman', count: 2, clip: 'Caiman_Swim' },
    ];
    let seed = 1;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    for (const spec of specs) {
      const template = source.getObjectByName(spec.kind);
      if (!template) continue;
      const clips = this.assets.getWildlifeAnimation(spec.clip);
      for (let i = 0; i < spec.count; i += 1) {
        const root = template.clone(true);
        const mixer = new THREE.AnimationMixer(root);
        for (const clip of clips) mixer.clipAction(clip).play();
        root.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });

        let baseX = 0;
        let baseZ = 0;
        let y = 0;
        let radius = 0;
        let speed = 0.2;
        if (spec.kind === 'Macaw') {
          radius = 13 + rnd() * 8;
          y = 8 + rnd() * 4;
          speed = 0.22 + rnd() * 0.14;
          root.scale.setScalar(1.65);
        } else if (spec.kind === 'Butterfly') {
          radius = 4 + rnd() * 11;
          y = 0.9 + rnd() * 1.5;
          speed = 0.35 + rnd() * 0.3;
          root.scale.setScalar(0.85);
        } else {
          baseZ = spec.kind === 'Caiman' ? -4 + i * 9 : 0 + i * 14 + rnd() * 3;
          const bankOffset = spec.kind === 'Caiman' ? 0 : -this.world.riverWidth * 0.5 - 1.5;
          baseX = this.world.riverCenterX(baseZ) + bankOffset;
          y = spec.kind === 'Caiman' ? -0.06 : 0;
          speed = 0.8 + rnd() * 0.5;
          root.scale.setScalar(spec.kind === 'Caiman' ? 1.6 : 1.45);
        }
        root.position.set(baseX, y + amazonHeight(baseX, baseZ), baseZ);
        this.group.add(root);
        this.animals.push({
          root, mixer, kind: spec.kind, orbit: rnd() * Math.PI * 2,
          radius, speed, y, baseX, baseZ, phase: rnd() * Math.PI * 2,
          hp: spec.kind === 'Caiman' ? 65 : spec.kind === 'Capybara' ? 35 : 20,
          maxHp: spec.kind === 'Caiman' ? 65 : spec.kind === 'Capybara' ? 35 : 20,
          alive: true, deathTimer: 0, hitFlash: 0, attackCooldown: 0, flee: 0,
        });
      }
    }
  }

  update(delta: number, elapsed: number): void {
    for (const a of this.animals) {
      a.mixer.update(delta);
      if (a.kind === 'Macaw' || a.kind === 'Butterfly') {
        a.orbit += delta * a.speed;
        const x = Math.cos(a.orbit) * a.radius;
        const z = Math.sin(a.orbit) * a.radius;
        a.root.position.set(x, a.y + amazonHeight(x, z) + Math.sin(elapsed * 2 + a.phase) * 0.35, z);
        a.root.rotation.y = -a.orbit + Math.PI / 2;
        a.root.rotation.z = a.kind === 'Macaw' ? -0.18 : 0;
      } else {
        const drift = Math.sin(elapsed * a.speed * 0.35 + a.phase) * 7;
        const z = a.baseZ + drift;
        const x = this.world.riverCenterX(z) + (a.kind === 'Caiman' ? 0 : -this.world.riverWidth * 0.5 - 1.7);
        const dx = x - a.root.position.x;
        const dz = z - a.root.position.z;
        a.root.position.set(x, a.y + amazonHeight(x, z) + (a.kind === 'Caiman' ? Math.sin(elapsed * 2 + a.phase) * 0.03 : 0), z);
        if (dx * dx + dz * dz > 0.0001) a.root.rotation.y = Math.atan2(dx, dz);
      }
    }
  }

  dispose(): void {
    this.group.clear();
  }
}
