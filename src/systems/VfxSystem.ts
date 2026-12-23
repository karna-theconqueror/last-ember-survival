import * as THREE from 'three';

type RingEffect = {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
};

type Spark = {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
  color: THREE.Color;
};

export class VfxSystem {
  private readonly group = new THREE.Group();
  private readonly rings: RingEffect[] = [];
  private readonly sparks: Spark[] = [];
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly ringGeo = new THREE.RingGeometry(0.75, 1, 28);
  private readonly sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  private readonly sparkMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < 10; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: '#ffd07a',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.ringGeo, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, material, life: 0, maxLife: 0.3, startScale: 0.4, endScale: 2 });
    }

    const sparkCount = 48;
    this.sparkMesh = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, sparkCount);
    this.sparkMesh.frustumCulled = false;
    for (let i = 0; i < sparkCount; i += 1) {
      this.sparks.push({
        position: new THREE.Vector3(0, -20, 0),
        velocity: new THREE.Vector3(),
        life: 0,
        maxLife: 0.4,
        color: new THREE.Color('#ffffff'),
      });
      this.dummy.position.set(0, -20, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
      this.sparkMesh.setColorAt(i, new THREE.Color('#ffffff'));
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.sparkMesh);
    scene.add(this.group);
  }

  ring(x: number, z: number, color: string, startScale = 0.4, endScale = 2.6, duration = 0.32): void {
    const slot = this.rings.find((entry) => entry.life <= 0) ?? this.rings[0];
    slot.life = duration;
    slot.maxLife = duration;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.material.color.set(color);
    slot.mesh.position.set(x, 0.09, z);
    slot.mesh.scale.setScalar(startScale);
    slot.mesh.visible = true;
  }

  burst(x: number, y: number, z: number, color: string, count = 8, power = 3.5): void {
    const tint = new THREE.Color(color);
    let spawned = 0;
    for (let i = 0; i < this.sparks.length; i += 1) {
      const spark = this.sparks[i];
      if (spark.life > 0) continue;
      const angle = Math.random() * Math.PI * 2;
      const speed = power * (0.45 + Math.random() * 0.75);
      spark.position.set(x, y, z);
      spark.velocity.set(Math.cos(angle) * speed, 1.2 + Math.random() * 2.8, Math.sin(angle) * speed);
      spark.maxLife = 0.28 + Math.random() * 0.28;
      spark.life = spark.maxLife;
      spark.color.copy(tint);
      this.sparkMesh.setColorAt(i, tint);
      spawned += 1;
      if (spawned >= count) break;
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  clear(): void {
    for (const ring of this.rings) {
      ring.life = 0;
      ring.mesh.visible = false;
    }
    for (const spark of this.sparks) spark.life = 0;
  }

  update(delta: number): void {
    for (const ring of this.rings) {
      if (ring.life <= 0) continue;
      ring.life -= delta;
      if (ring.life <= 0) {
        ring.mesh.visible = false;
        continue;
      }
      const t = 1 - ring.life / ring.maxLife;
      ring.mesh.scale.setScalar(THREE.MathUtils.lerp(ring.startScale, ring.endScale, t));
      ring.material.opacity = (1 - t) * 0.6;
    }

    let dirty = false;
    for (let i = 0; i < this.sparks.length; i += 1) {
      const spark = this.sparks[i];
      if (spark.life <= 0) continue;
      dirty = true;
      spark.life -= delta;
      spark.velocity.y -= 9 * delta;
      spark.position.addScaledVector(spark.velocity, delta);
      if (spark.position.y < 0.05) {
        spark.position.y = 0.05;
        spark.velocity.multiplyScalar(0.4);
      }
      const scale = Math.max(0.001, spark.life / spark.maxLife);
      this.dummy.position.copy(spark.position);
      this.dummy.scale.setScalar(scale);
      this.dummy.rotation.set(spark.life * 6, spark.life * 4, 0);
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
      if (spark.life <= 0) {
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
      }
    }
    if (dirty) this.sparkMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.ringGeo.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    for (const ring of this.rings) ring.material.dispose();
  }
}
