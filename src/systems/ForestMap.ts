import { CONFIG } from '../game/config';

export type ForestMapState = {
  player: { x: number; z: number; facingX: number; facingZ: number; name: string };
  fireFuel: number;
  cabinStage: number;
  trees: Array<{ x: number; z: number; fruit: boolean }>;
  river: Array<{ x: number; z: number }>;
  riverWidth: number;
  animals: Array<{ x: number; z: number; kind: string }>;
  rocks: Array<{ x: number; z: number }>;
  resources: Array<{ x: number; z: number; kind: string }>;
  infected: Array<{ x: number; z: number; kind: string }>;
  nightFactor: number;
};

const RANGE = 96; // world units shown from centre to map edge
const CABIN = { x: -12.5, z: -11.5 };
const TOWER = { x: 12.5, z: -11 };

/** Top-down canvas map of the clearing, pine forest, resources, structures and infected. */
export class ForestMap {
  visible = false;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly background: HTMLCanvasElement;
  private readonly size = 360;

  constructor() {
    this.canvas = document.getElementById('forest-map') as HTMLCanvasElement | null;
    this.ctx = this.canvas?.getContext('2d') ?? null;
    this.background = this.createBackdrop();
  }

  toggle(): boolean {
    this.visible = !this.visible;
    return this.visible;
  }

  setVisible(value: boolean): void {
    this.visible = value;
  }

  private createBackdrop(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.size;
    c.height = this.size;
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    const cx = this.size / 2;
    const cy = this.size / 2;
    const scale = (this.size / 2 - 14) / RANGE;

    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, this.size / 2);
    grad.addColorStop(0, '#263229');
    grad.addColorStop(0.55, '#1a2820');
    grad.addColorStop(1, '#0f1915');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.size, this.size);

    // Deterministic dense pine canopy dots surrounding the clearing.
    let seed = 48271;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 640; i += 1) {
      const a = rnd() * Math.PI * 2;
      const r = CONFIG.arenaRadius + 0.8 + rnd() * (RANGE - CONFIG.arenaRadius - 1.5);
      const x = cx + Math.cos(a) * r * scale;
      const y = cy + Math.sin(a) * r * scale;
      const rad = 2.2 + rnd() * 2.6;
      const west = Math.cos(a) < 0;
      ctx.fillStyle = west
        ? `rgba(${16 + Math.floor(rnd() * 14)}, ${38 + Math.floor(rnd() * 20)}, ${32 + Math.floor(rnd() * 14)}, 0.85)`
        : `rgba(${22 + Math.floor(rnd() * 20)}, ${64 + Math.floor(rnd() * 28)}, ${38 + Math.floor(rnd() * 18)}, 0.85)`;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(8, 18, 12, 0.7)';
      ctx.beginPath();
      ctx.arc(x, y, rad * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }

    // Clearing + dirt paths.
    ctx.fillStyle = 'rgba(122, 92, 60, 0.28)';
    ctx.beginPath();
    ctx.arc(cx, cy, CONFIG.arenaRadius * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 178, 76, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([7, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(160, 120, 78, 0.35)';
    ctx.lineWidth = 4;
    for (const [tx, tz] of [[CABIN.x, CABIN.z], [TOWER.x, TOWER.z], [-15, 14], [15, 14]]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + tx * scale, cy + tz * scale);
      ctx.stroke();
    }

    // Fire warmth halo.
    const fireGlow = ctx.createRadialGradient(cx, cy, 2, cx, cy, CONFIG.fire.burnRadius * scale * 1.5);
    fireGlow.addColorStop(0, 'rgba(255, 145, 60, 0.38)');
    fireGlow.addColorStop(1, 'rgba(255, 145, 60, 0)');
    ctx.fillStyle = fireGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, CONFIG.fire.burnRadius * scale * 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(243, 239, 226, 0.65)';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, 14);
    ctx.fillText('S', cx, this.size - 5);
    ctx.fillText('W', 9, cy + 4);
    ctx.fillText('E', this.size - 9, cy + 4);
    return c;
  }

  update(state: ForestMapState): void {
    if (!this.visible || !this.ctx) return;
    const ctx = this.ctx;
    const cx = this.size / 2;
    const cy = this.size / 2;
    const scale = (this.size / 2 - 14) / RANGE;
    const px = (x: number) => cx + x * scale;
    const py = (z: number) => cy + z * scale;

    ctx.clearRect(0, 0, this.size, this.size);
    ctx.drawImage(this.background, 0, 0);
    if (state.nightFactor > 0.2) {
      ctx.fillStyle = `rgba(8, 12, 30, ${state.nightFactor * 0.28})`;
      ctx.fillRect(0, 0, this.size, this.size);
    }

    // Winding Amazon river
    if (state.river.length > 1) {
      ctx.beginPath();
      state.river.forEach((p, i) => {
        if (i === 0) ctx.moveTo(px(p.x), py(p.z));
        else ctx.lineTo(px(p.x), py(p.z));
      });
      ctx.strokeStyle = '#2f7d7a';
      ctx.lineWidth = state.riverWidth * scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = 'rgba(159, 196, 181, 0.5)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Rocks
    ctx.fillStyle = '#7c837d';
    for (const rock of state.rocks) {
      ctx.beginPath();
      ctx.arc(px(rock.x), py(rock.z), 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Choppable landmark & edge trees
    for (const tree of state.trees) {
      ctx.fillStyle = tree.fruit ? '#a83c40' : '#3c6b48';
      ctx.beginPath();
      ctx.arc(px(tree.x), py(tree.z), tree.fruit ? 3.8 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      if (tree.fruit) {
        ctx.fillStyle = '#e25249';
        ctx.beginPath();
        ctx.arc(px(tree.x) + 2, py(tree.z) - 2, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Ground resources
    for (const res of state.resources) {
      ctx.fillStyle = res.kind === 'wood' ? '#b8834c'
        : res.kind === 'berries' ? '#e25249'
        : res.kind === 'stone' ? '#b8c4c8' : '#9fbf72';
      const x = px(res.x);
      const y = py(res.z);
      if (res.kind === 'wood') ctx.fillRect(x - 2.5, y - 1.5, 5, 3);
      else { ctx.beginPath(); ctx.arc(x, y, 2.8, 0, Math.PI * 2); ctx.fill(); }
    }

    // Structures
    const icon = (x: number, z: number, label: string, color: string, w = 14) => {
      ctx.fillStyle = color;
      ctx.fillRect(px(x) - w / 2, py(z) - w / 2, w, w);
      ctx.strokeStyle = '#f3efe2';
      ctx.lineWidth = 1;
      ctx.strokeRect(px(x) - w / 2, py(z) - w / 2, w, w);
      ctx.fillStyle = '#f3efe2';
      ctx.font = 'bold 9px "Segoe UI", sans-serif';
      ctx.fillText(label, px(x), py(z) - w / 2 - 4);
    };
    icon(CABIN.x, CABIN.z, `CABIN ${state.cabinStage}/4`, '#c8a06c', 15);
    icon(TOWER.x, TOWER.z, 'TOWER', '#8c7a68', 12);

    // Campfire
    ctx.fillStyle = state.fireFuel > 0 ? '#ff8f3d' : '#555';
    ctx.beginPath();
    ctx.arc(cx, cy, state.fireFuel > 0 ? 5 : 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f3efe2';
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.fillText('CAMPFIRE', cx, cy + 17);

    // Wildlife (small warm-gold dots)
    ctx.fillStyle = '#d7c46b';
    for (const animal of state.animals) {
      ctx.beginPath();
      ctx.arc(px(animal.x), py(animal.z), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Infected
    for (const enemy of state.infected) {
      const boss = enemy.kind === 'boss';
      ctx.fillStyle = boss ? '#ff2244' : '#ff5c46';
      ctx.beginPath();
      ctx.arc(px(enemy.x), py(enemy.z), boss ? 6 : 2.8, 0, Math.PI * 2);
      ctx.fill();
      if (boss) {
        ctx.strokeStyle = '#ffb0a0';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // Player heading arrow
    const x = px(state.player.x);
    const y = py(state.player.z);
    const angle = Math.atan2(state.player.facingZ, state.player.facingX);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#f5b24c';
    ctx.strokeStyle = '#1a140c';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, -5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#fff1d6';
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.fillText(state.player.name, x, y - 9);
  }
}
