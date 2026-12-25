import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/** Bloom is enabled only on High quality so mid-range phones keep their frame budget. */
export class RenderPipeline {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private bloomEnabled = false;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    this.composer = new EffectComposer(renderer);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
    this.composer.addPass(new RenderPass(scene, camera));
    // Bloom mips run at half resolution while the base scene stays crisp.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.36, 0.45, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  setQuality(quality: 'low' | 'medium' | 'high' | 'ultra'): void {
    this.bloomEnabled = quality === 'high' || quality === 'ultra';
  }

  resize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.bloom.setSize(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
  }

  render(): void {
    if (this.bloomEnabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
