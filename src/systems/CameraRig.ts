import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { CircleObstacle } from '../entities/Player';

type ThirdPersonPreset = {
  distance: number;
  pitch: number;
  height: number;
  fov: number;
};

export class CameraRig {
  yaw = 0;
  pitch: number;
  distance: number;
  height: number;
  private currentDistance: number;
  private shakeAmount = 0;
  firstPerson = false;
  sideView = false;
  private readonly desiredPosition = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly shakeOffset = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    preset: ThirdPersonPreset = CONFIG.cameras.default,
  ) {
    this.pitch = preset.pitch;
    this.distance = preset.distance;
    this.height = preset.height;
    this.currentDistance = preset.distance;
    this.camera.fov = preset.fov;
    this.camera.updateProjectionMatrix();
  }

  setPreset(preset: ThirdPersonPreset): void {
    this.distance = preset.distance;
    this.pitch = preset.pitch;
    this.height = preset.height;
    this.camera.fov = preset.fov;
    this.camera.updateProjectionMatrix();
  }

  orbit(deltaYaw: number, deltaPitch: number): void {
    this.yaw += deltaYaw;
    while (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    while (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
    this.pitch = THREE.MathUtils.clamp(this.pitch + deltaPitch, 0.12, 1.05);
  }

  shake(amount: number): void {
    this.shakeAmount = Math.min(0.6, Math.max(this.shakeAmount, amount));
  }

  /** Horizontal direction the camera looks along (used for camera-relative movement). */
  getForward(target: THREE.Vector2): THREE.Vector2 {
    return target.set(-Math.sin(this.yaw), -Math.cos(this.yaw));
  }

  getOffset(): [number, number, number] {
    if (this.firstPerson) return [0, this.height, 0];
    const horiz = this.currentDistance * Math.cos(this.pitch);
    return [Math.sin(this.yaw) * horiz, this.height + this.currentDistance * Math.sin(this.pitch), Math.cos(this.yaw) * horiz];
  }

  snapTo(target: THREE.Vector3, obstacles: CircleObstacle[] = []): void {
    const horiz = this.distance * Math.cos(this.pitch);
    this.currentDistance = this.clearDistance(target, horiz, obstacles);
    this.computeDesired(target);
    this.camera.position.copy(this.desiredPosition);
    this.camera.lookAt(this.lookAtPoint(target));
    this.shakeAmount = 0;
  }

  update(
    delta: number,
    target: THREE.Vector3,
    obstacles: CircleObstacle[],
    lag: number,
    reducedMotion = false,
    shakeEnabled = true,
  ): void {
    if (this.firstPerson) {
      this.computeDesired(target);
      this.camera.position.copy(this.desiredPosition);
      this.camera.lookAt(this.lookAtPoint(target));
      return;
    }
    const horiz = this.distance * Math.cos(this.pitch);
    const allowed = this.clearDistance(target, horiz, obstacles);
    const factor = 1 - Math.exp(-delta / Math.max(0.001, lag));
    this.currentDistance += (allowed - this.currentDistance) * factor;
    this.computeDesired(target);
    this.camera.position.lerp(this.desiredPosition, factor);

    this.shakeAmount = Math.max(0, this.shakeAmount - delta * 2.6);
    if (this.shakeAmount > 0 && !reducedMotion && shakeEnabled) {
      this.shakeOffset.set(
        (Math.random() - 0.5) * this.shakeAmount,
        (Math.random() - 0.5) * this.shakeAmount * 0.6,
        (Math.random() - 0.5) * this.shakeAmount,
      );
      this.camera.position.add(this.shakeOffset);
    }
    this.camera.lookAt(this.lookAtPoint(target));
  }

  private computeDesired(target: THREE.Vector3): void {
    if (this.firstPerson) {
      this.desiredPosition.set(
        target.x - Math.sin(this.yaw) * 0.18,
        target.y + this.height,
        target.z - Math.cos(this.yaw) * 0.18,
      );
      return;
    }
    if (this.sideView) {
      const horiz = this.currentDistance * Math.cos(this.pitch);
      this.desiredPosition.set(
        target.x + Math.cos(this.yaw) * horiz + Math.sin(this.yaw) * 0.8,
        Math.max(CONFIG.camera.minHeight, target.y + this.height + this.currentDistance * Math.sin(this.pitch)),
        target.z - Math.sin(this.yaw) * horiz + Math.cos(this.yaw) * 0.8,
      );
      return;
    }
    const horiz = this.currentDistance * Math.cos(this.pitch);
    const vertical = this.height + this.currentDistance * Math.sin(this.pitch);
    this.desiredPosition.set(
      target.x + Math.sin(this.yaw) * horiz,
      Math.max(CONFIG.camera.minHeight, target.y + vertical),
      target.z + Math.cos(this.yaw) * horiz,
    );
  }

  private lookAtPoint(target: THREE.Vector3): THREE.Vector3 {
    if (this.firstPerson) {
      return this.lookTarget.set(
        target.x - Math.sin(this.yaw) * 10,
        target.y + this.height - 0.35,
        target.z - Math.cos(this.yaw) * 10,
      );
    }
    if (this.sideView) {
      return this.lookTarget.set(target.x, target.y + this.height, target.z);
    }
    // Look slightly ahead of the survivor so the next decision is framed.
    return this.lookTarget.set(
      target.x - Math.sin(this.yaw) * 1.2,
      target.y + this.height,
      target.z - Math.cos(this.yaw) * 1.2,
    );
  }

  private clearDistance(target: THREE.Vector3, horiz: number, obstacles: CircleObstacle[]): number {
    const dx = Math.sin(this.yaw);
    const dz = Math.cos(this.yaw);
    let allowed = horiz;
    for (const obstacle of obstacles) {
      const ox = obstacle.x - target.x;
      const oz = obstacle.z - target.z;
      const radius = obstacle.radius + CONFIG.camera.collisionPadding;
      const c = ox * ox + oz * oz - radius * radius;
      if (c <= 0) continue; // Target is already inside the obstacle's padded circle.
      const b = ox * dx + oz * dz;
      if (b <= 0) continue;
      const disc = b * b - c;
      if (disc < 0) continue;
      const hit = b - Math.sqrt(disc);
      if (hit < allowed) allowed = Math.max(0.6, hit);
    }
    return allowed;
  }
}
