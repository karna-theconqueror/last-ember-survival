import * as THREE from 'three';

export class CameraRig {
  private readonly desiredPosition = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly shakeOffset = new THREE.Vector3();
  private shakeAmount = 0;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly offset = new THREE.Vector3(0, 14.5, 12.5),
  ) {}

  setOffset(offset: readonly [number, number, number]): void {
    this.offset.set(offset[0], offset[1], offset[2]);
  }

  getOffset(): [number, number, number] {
    return [this.offset.x, this.offset.y, this.offset.z];
  }

  snapTo(target: THREE.Vector3): void {
    this.desiredPosition.copy(target).add(this.offset);
    this.camera.position.copy(this.desiredPosition);
    this.lookTarget.copy(target).add(new THREE.Vector3(0, 0.5, -1));
    this.camera.lookAt(this.lookTarget);
    this.shakeAmount = 0;
  }

  shake(amount: number): void {
    this.shakeAmount = Math.min(0.6, Math.max(this.shakeAmount, amount));
  }

  update(delta: number, target: THREE.Vector3, lag: number, reducedMotion = false): void {
    this.desiredPosition.copy(target).add(this.offset);
    const factor = 1 - Math.exp(-delta / Math.max(0.001, lag));
    this.camera.position.lerp(this.desiredPosition, factor);
    this.lookTarget.copy(target).add(new THREE.Vector3(0, 0.5, -1));

    this.shakeAmount = Math.max(0, this.shakeAmount - delta * 2.6);
    if (this.shakeAmount > 0 && !reducedMotion) {
      this.shakeOffset.set(
        (Math.random() - 0.5) * this.shakeAmount,
        (Math.random() - 0.5) * this.shakeAmount * 0.6,
        (Math.random() - 0.5) * this.shakeAmount,
      );
      this.camera.position.add(this.shakeOffset);
    }

    this.camera.lookAt(this.lookTarget);
  }
}
