import * as THREE from 'three';
import { CONFIG } from '../game/config';

type PointerState = {
  active: boolean;
  id: number | null;
  centerX: number;
  centerY: number;
  radius: number;
};

export type InputAction = 'attack' | 'dash' | 'eat' | 'pause' | 'restart' | 'camera'
  | 'interact' | 'view' | 'map' | 'inventory' | 'cam1' | 'cam2' | 'cam3';

export class InputController {
  private readonly keys = new Set<string>();
  private readonly pointer = new THREE.Vector2();
  private readonly keyVector = new THREE.Vector2();
  private readonly pressed = new Map<InputAction, number>();
  private restartPresses = 0;
  private readonly pointerState: PointerState = {
    active: false,
    id: null,
    centerX: 0,
    centerY: 0,
    radius: 1,
  };

  private readonly mouseNdc = new THREE.Vector2();
  private mouseAimActive = false;
  private lastMouseMove = 0;
  private touchSprint = false;
  private attackHeld = false;
  private attackSuppress = false;
  private readonly attackKeys = new Set<string>();
  private cameraYaw = 0;
  private cameraYawDelta = 0;
  private cameraPitchDelta = 0;
  private cameraDrag: { id: number; x: number; y: number } | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly aimPoint = new THREE.Vector3();

  private readonly onKeyDown = (event: KeyboardEvent) => {
    // Never hijack browser shortcuts (Ctrl+W, Cmd+R, etc.) or focused UI controls.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      this.keys.clear();
      return;
    }
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('button, input, select, textarea, a')) {
      return;
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
      event.preventDefault();
    }
    if (event.repeat) return;
    this.keys.add(event.code);
    if (event.code === 'Space') {
      if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) this.press('dash', CONFIG.input.bufferSeconds);
      else this.press('attack', CONFIG.input.bufferSeconds);
    } else if (event.code === 'KeyJ' || event.code === 'KeyF') {
      this.attackKeys.add(event.code);
      this.press('attack', CONFIG.input.bufferSeconds);
      if (event.code === 'KeyF') this.press('interact');
    } else if (event.code === 'KeyQ') {
      this.press('eat');
    } else if (event.code === 'Escape' || event.code === 'KeyP') {
      this.press('pause');
    } else if (event.code === 'KeyR') {
      this.restartPresses += 1;
      this.press('restart');
    } else if (event.code === 'KeyC') {
      this.press('camera');
    } else if (event.code === 'KeyE') {
      this.press('interact');
    } else if (event.code === 'KeyV') {
      this.press('view');
    } else if (event.code === 'KeyM') {
      this.press('map');
    } else if (event.code === 'KeyI') {
      this.press('inventory');
    } else if (event.code === 'Digit1') {
      this.press('cam1');
    } else if (event.code === 'Digit2') {
      this.press('cam2');
    } else if (event.code === 'Digit3') {
      this.press('cam3');
    } else if (event.code === 'KeyX') {
      this.press('dash');
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    this.keys.delete(event.code);
    if (event.code === 'KeyJ' || event.code === 'KeyF') {
      this.attackKeys.delete(event.code);
      this.clearAttackSuppressIfReleased();
    }
  };

  private readonly onBlur = () => {
    this.keys.clear();
    this.pointer.set(0, 0);
    this.pointerState.active = false;
    this.pointerState.id = null;
    this.touchSprint = false;
    this.attackHeld = false;
    this.cameraDrag = null;
    this.cameraYawDelta = 0;
    this.cameraPitchDelta = 0;
    this.attackKeys.clear();
    this.attackSuppress = false;
    this.updateKnob();
  };

  private readonly onCanvasPointerMove = (event: PointerEvent) => {
    if (this.cameraDrag && event.pointerId === this.cameraDrag.id) {
      const dx = event.clientX - this.cameraDrag.x;
      const dy = event.clientY - this.cameraDrag.y;
      this.cameraDrag.x = event.clientX;
      this.cameraDrag.y = event.clientY;
      this.cameraYawDelta -= dx * CONFIG.camera.dragSensitivity;
      this.cameraPitchDelta += dy * CONFIG.camera.dragSensitivity * 0.6;
      return;
    }
    if (event.pointerType !== 'mouse') return;
    const rect = this.canvas.getBoundingClientRect();
    this.mouseNdc.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.mouseAimActive = true;
    this.lastMouseMove = performance.now();
  };

  private readonly onCanvasPointerDown = (event: PointerEvent) => {
    const orbitDrag = event.pointerType === 'touch' || (event.pointerType === 'mouse' && event.button === 2);
    if (orbitDrag) {
      event.preventDefault();
      this.cameraDrag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic events may not have a capturable pointer id.
      }
      return;
    }
    if (event.pointerType === 'mouse' && event.button === 0) {
      this.onCanvasPointerMove(event);
      this.attackHeld = true;
      this.press('attack', CONFIG.input.bufferSeconds);
    }
  };

  private readonly onCanvasPointerUp = (event: PointerEvent) => {
    if (this.cameraDrag && event.pointerId === this.cameraDrag.id) this.cameraDrag = null;
    this.attackHeld = false;
    this.clearAttackSuppressIfReleased();
  };

  private readonly onContextMenu = (event: MouseEvent) => event.preventDefault();

  private readonly onStickDown = (event: PointerEvent) => {
    event.preventDefault();
    const rect = this.stick.getBoundingClientRect();
    this.pointerState.active = true;
    this.pointerState.id = event.pointerId;
    this.pointerState.centerX = rect.left + rect.width / 2;
    this.pointerState.centerY = rect.top + rect.height / 2;
    this.pointerState.radius = rect.width * 0.42;
    try {
      this.stick.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic test events may not have a capturable pointer id.
    }
    this.updatePointer(event.clientX, event.clientY);
  };

  private readonly onStickMove = (event: PointerEvent) => {
    if (!this.pointerState.active || event.pointerId !== this.pointerState.id) return;
    event.preventDefault();
    this.updatePointer(event.clientX, event.clientY);
  };

  private readonly onStickUp = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerState.id) return;
    event.preventDefault();
    this.pointerState.active = false;
    this.pointerState.id = null;
    this.pointer.set(0, 0);
    this.updateKnob();
  };

  private bindActionButton(button: HTMLElement, action: InputAction): void {
    const down = (event: PointerEvent) => {
      event.preventDefault();
      if (action === 'attack') this.attackHeld = true;
      this.press(action, action === 'attack' || action === 'dash' ? CONFIG.input.bufferSeconds : 0);
    };
    const up = () => {
      if (action === 'attack') {
        this.attackHeld = false;
        this.clearAttackSuppressIfReleased();
      }
    };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('pointerleave', up);
    this.cleanups.push(() => {
      button.removeEventListener('pointerdown', down);
      button.removeEventListener('pointerup', up);
      button.removeEventListener('pointercancel', up);
      button.removeEventListener('pointerleave', up);
    });
  }

  private readonly cleanups: Array<() => void> = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly stick: HTMLElement,
    private readonly knob: HTMLElement,
    attackButton: HTMLElement,
    dashButton: HTMLElement,
    eatButton: HTMLElement,
    sprintButton: HTMLElement,
    restartButton: HTMLElement,
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('pointermove', this.onCanvasPointerMove);
    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    window.addEventListener('pointerup', this.onCanvasPointerUp);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.stick.addEventListener('pointerdown', this.onStickDown);
    this.stick.addEventListener('pointermove', this.onStickMove);
    this.stick.addEventListener('pointerup', this.onStickUp);
    this.stick.addEventListener('pointercancel', this.onStickUp);
    this.bindActionButton(attackButton, 'attack');
    this.bindActionButton(dashButton, 'dash');
    this.bindActionButton(eatButton, 'eat');
    this.bindActionButton(restartButton, 'restart');
    const sprintDown = (event: PointerEvent) => {
      event.preventDefault();
      this.touchSprint = true;
    };
    const sprintUp = () => {
      this.touchSprint = false;
    };
    sprintButton.addEventListener('pointerdown', sprintDown);
    sprintButton.addEventListener('pointerup', sprintUp);
    sprintButton.addEventListener('pointercancel', sprintUp);
    sprintButton.addEventListener('pointerleave', sprintUp);
    this.cleanups.push(() => {
      sprintButton.removeEventListener('pointerdown', sprintDown);
      sprintButton.removeEventListener('pointerup', sprintUp);
      sprintButton.removeEventListener('pointercancel', sprintUp);
      sprintButton.removeEventListener('pointerleave', sprintUp);
    });
  }

  setCameraYaw(yaw: number): void {
    this.cameraYaw = yaw;
  }

  consumeCameraDrag(): { yaw: number; pitch: number } {
    const drag = { yaw: this.cameraYawDelta, pitch: this.cameraPitchDelta };
    this.cameraYawDelta = 0;
    this.cameraPitchDelta = 0;
    return drag;
  }

  readMovement(target: THREE.Vector2): THREE.Vector2 {
    this.keyVector.set(0, 0);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.keyVector.x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.keyVector.x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.keyVector.y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.keyVector.y += 1;

    const axisX = this.keyVector.x + this.pointer.x;
    const axisY = this.keyVector.y + this.pointer.y;
    // Camera-relative world movement: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw).
    const rightX = Math.cos(this.cameraYaw);
    const rightZ = -Math.sin(this.cameraYaw);
    const forwardX = -Math.sin(this.cameraYaw);
    const forwardZ = -Math.cos(this.cameraYaw);
    target.set(rightX * axisX - forwardX * axisY, rightZ * axisX - forwardZ * axisY);
    if (target.lengthSq() > 1) target.normalize();
    return target;
  }

  isSprintHeld(): boolean {
    return this.touchSprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  isAttackHeld(): boolean {
    return !this.attackSuppress && (this.attackHeld || this.attackKeys.size > 0);
  }

  /** Ignore a held attack until the player releases it and presses again. */
  suppressAttackUntilRelease(): void {
    this.attackSuppress = this.attackHeld || this.attackKeys.size > 0;
  }

  private clearAttackSuppressIfReleased(): void {
    if (!this.attackHeld && this.attackKeys.size === 0) this.attackSuppress = false;
  }

  clearAction(action: InputAction): void {
    this.pressed.delete(action);
  }

  /** Number of R presses since the last frame (allows double-confirm within one frame). */
  consumeRestartPresses(): number {
    const count = this.restartPresses;
    this.restartPresses = 0;
    return count;
  }

  /** Clear all held keys/buttons and buffered actions (used on restart). */
  resetHeld(): void {
    this.onBlur();
    this.pressed.clear();
    this.restartPresses = 0;
  }

  /** Mouse ground aim until the mouse goes idle, then movement keys take over. */
  readAim(playerPosition: THREE.Vector3, camera: THREE.Camera, move: THREE.Vector2, target: THREE.Vector2): THREE.Vector2 {
    const mouseIdle = performance.now() - this.lastMouseMove > CONFIG.input.mouseAimIdleSeconds * 1000;
    const keySteering = this.keyVector.lengthSq() > 0.01;
    if (this.mouseAimActive && !(keySteering && mouseIdle)) {
      this.raycaster.setFromCamera(this.mouseNdc, camera);
      if (this.raycaster.ray.intersectPlane(this.groundPlane, this.aimPoint)) {
        target.set(this.aimPoint.x - playerPosition.x, this.aimPoint.z - playerPosition.z);
        if (target.lengthSq() > 0.04) {
          target.normalize();
          return target;
        }
      }
    }
    target.set(move.x, move.y);
    if (target.lengthSq() > 0.001) target.normalize();
    return target;
  }

  press(action: InputAction, bufferSeconds = Infinity): void {
    this.pressed.set(action, Math.max(this.pressed.get(action) ?? 0, bufferSeconds));
  }

  tick(delta: number): void {
    for (const [action, remaining] of this.pressed) {
      // Infinity means "stay pressed until consumed"; only timed buffers expire.
      if (!Number.isFinite(remaining)) continue;
      const next = remaining - delta;
      if (next <= 0) this.pressed.delete(action);
      else this.pressed.set(action, next);
    }
  }

  consume(action: InputAction): boolean {
    if (!this.pressed.has(action)) return false;
    this.pressed.delete(action);
    return true;
  }

  clearActions(): void {
    this.pressed.clear();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('pointermove', this.onCanvasPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    window.removeEventListener('pointerup', this.onCanvasPointerUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.stick.removeEventListener('pointerdown', this.onStickDown);
    this.stick.removeEventListener('pointermove', this.onStickMove);
    this.stick.removeEventListener('pointerup', this.onStickUp);
    this.stick.removeEventListener('pointercancel', this.onStickUp);
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
  }

  private updatePointer(clientX: number, clientY: number): void {
    const dx = clientX - this.pointerState.centerX;
    const dy = clientY - this.pointerState.centerY;
    this.pointer.set(dx / this.pointerState.radius, dy / this.pointerState.radius);
    if (this.pointer.lengthSq() > 1) this.pointer.normalize();
    this.updateKnob();
  }

  private updateKnob(): void {
    const distance = 38;
    this.knob.style.transform = `translate(calc(-50% + ${this.pointer.x * distance}px), calc(-50% + ${this.pointer.y * distance}px))`;
  }
}
