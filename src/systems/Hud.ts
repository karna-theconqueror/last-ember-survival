import { CONFIG } from '../game/config';
import type { CharacterId } from '../game/progression';

export type HudState = {
  phase: string;
  day: number;
  phaseRemaining: number;
  phaseDuration: number;
  score: number;
  kills: number;
  best: number;
  health: number;
  hunger: number;
  stamina: number;
  fuel: number;
  wood: number;
  berries: number;
  infectedActive: number;
  xp: number;
  xpNeeded: number;
  level: number;
  exhausted: boolean;
  abilityLabel: string;
  abilityCooldown: number;
  abilityCooldownMax: number;
  arrows: number;
  endless: boolean;
  bossActive: boolean;
  bossHp: number;
  bossMaxHp: number;
  characterName: string;
  character: CharacterId;
  objective: string;
};

export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly vignette: HTMLElement;
  private readonly nightVignette: HTMLElement;
  private lastToast = '';
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(callbacks: {
    onMute: () => void;
    onVolume: (volume: number) => void;
    onPause: () => void;
    onRestart: () => void;
    onCamera: () => void;
    onMap: () => void;
    onInventory: () => void;
  }) {
    const ids = [
      'day-value', 'phase-badge', 'phase-fill', 'phase-timer', 'wave-info',
      'score-value', 'kills-value', 'best-value', 'health-fill', 'health-num',
      'hunger-fill', 'hunger-num', 'stamina-fill', 'stamina-num', 'fire-fill',
      'fire-num', 'wood-value', 'berries-value', 'status-line', 'damage-vignette',
      'night-vignette', 'mute-button', 'pause-button', 'restart-button', 'camera-button', 'map-button', 'map-overlay',
      'inventory-button', 'inventory-screen',
      'volume-slider', 'level-value', 'xp-fill', 'xp-value',
      'ability-label', 'ability-value', 'arrow-row', 'arrows-value', 'interact-hint',
      'boss-bar', 'boss-name', 'boss-hp-fill', 'avatar-mark', 'character-name', 'objective-list',
      'hud', 'vitals', 'touch-controls',
    ];
    for (const id of ids) {
      const node = document.getElementById(id);
      if (!node) throw new Error(`Missing HUD element: #${id}`);
      this.el[id] = node;
    }
    this.vignette = this.el['damage-vignette'];
    this.nightVignette = this.el['night-vignette'];

    this.el['mute-button'].addEventListener('click', callbacks.onMute);
    this.el['pause-button'].addEventListener('click', callbacks.onPause);
    this.el['restart-button'].addEventListener('click', callbacks.onRestart);
    this.el['camera-button'].addEventListener('click', callbacks.onCamera);
    this.el['map-button'].addEventListener('click', callbacks.onMap);
    this.el['inventory-button'].addEventListener('click', callbacks.onInventory);
    this.el['volume-slider'].addEventListener('input', (event) => {
      const value = Number((event.target as HTMLInputElement).value) / 100;
      callbacks.onVolume(value);
      this.setMuted(value === 0);
    });
  }

  setGameplayActive(active: boolean): void {
    const touchVisible = active && window.matchMedia('(pointer: coarse)').matches;
    this.el['touch-controls'].classList.toggle('hidden', !touchVisible);
    this.el['touch-controls'].inert = !active;
    this.el.hud.inert = !active;
    this.el.vitals.inert = !active;
  }

  update(state: HudState): void {
    this.el['day-value'].textContent = `DAY ${state.day}`;
    const badge = this.el['phase-badge'];
    badge.textContent = state.phase === 'night'
      ? 'NIGHT — DEFEND'
      : state.phase === 'dawn' ? 'DAWN' : state.phase === 'day' ? 'SCAVENGE' : 'SURVIVAL';
    badge.className = `badge ${state.phase === 'day' ? 'day' : state.phase === 'dawn' ? 'dawn' : 'night'}`;

    const progress = Math.max(0, Math.min(1, state.phaseRemaining / Math.max(0.01, state.phaseDuration)));
    this.el['phase-fill'].style.width = `${progress * 100}%`;
    const remaining = Math.ceil(Math.max(0, state.phaseRemaining));
    this.el['phase-timer'].textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
    this.el['wave-info'].textContent = state.phase === 'night'
      ? `${state.infectedActive} infected nearby`
      : state.phase === 'dawn' ? 'Sunlight burning them back' : 'Gather wood & berries';

    this.el['level-value'].textContent = `LV ${state.level}`;
    this.el['xp-fill'].style.width = `${Math.min(100, (state.xp / Math.max(1, state.xpNeeded)) * 100)}%`;
    this.el['xp-value'].textContent = `${state.xp}/${state.xpNeeded}`;

    this.el['score-value'].textContent = String(state.score);
    this.el['kills-value'].textContent = String(state.kills);
    this.el['best-value'].textContent = String(state.best);

    this.setBar('health', state.health, CONFIG.player.healthMax);
    this.setBar('hunger', state.hunger, CONFIG.player.hungerMax);
    this.setBar('stamina', state.stamina, CONFIG.player.staminaMax);
    this.setBar('fire', state.fuel, CONFIG.fire.fuelMax);
    this.el['stamina-fill'].classList.toggle('exhausted', state.exhausted);

    this.el['wood-value'].textContent = `${state.wood}/${CONFIG.resource.woodCarryLimit}`;
    this.el['berries-value'].textContent = String(state.berries);

    this.el['ability-label'].textContent = state.abilityLabel;
    this.el['ability-value'].textContent = state.abilityCooldown > 0
      ? `${state.abilityCooldown.toFixed(1)}s`
      : 'READY';
    this.el['arrow-row'].classList.toggle('hidden', state.arrows < 0);
    if (state.arrows >= 0) this.el['arrows-value'].textContent = String(state.arrows);

    this.el['boss-bar'].classList.toggle('hidden', !state.bossActive);
    if (state.bossActive) {
      this.el['boss-hp-fill'].style.width = `${Math.max(0, Math.min(100, (state.bossHp / Math.max(1, state.bossMaxHp)) * 100))}%`;
    }
    this.el['character-name'].textContent = state.characterName;
    const avatar = this.el['avatar-mark'];
    const portrait = `${import.meta.env.BASE_URL}assets/portraits/${state.character}.png`;
    if (avatar.dataset.portrait !== portrait) {
      avatar.innerHTML = `<img src="${portrait}" alt="" />`;
      avatar.dataset.portrait = portrait;
    }
    this.el['objective-list'].textContent = state.objective;

    const toast = this.pickToast(state);
    if (toast !== this.lastToast) {
      this.lastToast = toast;
      this.el['status-line'].textContent = toast;
    }
    this.nightVignette.style.opacity = state.phase === 'night' ? '0.85' : '0';
  }

  setMapVisible(visible: boolean): void {
    this.el['map-overlay'].classList.toggle('hidden', !visible);
  }

  setInteractHint(text: string | null): void {
    const el = this.el['interact-hint'];
    el.classList.toggle('hidden', !text);
    if (text) el.textContent = text;
  }

  flashDamage(intensity = 1): void {
    if (this.reducedMotion) return;
    this.vignette.animate(
      [{ opacity: Math.min(1, intensity) }, { opacity: 0 }],
      { duration: 340, easing: 'ease-out' },
    );
  }

  flashStatus(color = '#f5b24c'): void {
    if (this.reducedMotion) return;
    this.el['status-line'].animate(
      [{ borderLeftColor: color }, { borderLeftColor: '#fff2c4' }, { borderLeftColor: color }],
      { duration: 240, easing: 'ease-out' },
    );
  }

  showToast(message: string, color = '#f5b24c'): void {
    this.lastToast = message;
    this.el['status-line'].textContent = message;
    this.el['status-line'].style.borderLeftColor = color;
    this.flashStatus(color);
  }

  pulseHunger(): void {
    if (this.reducedMotion) return;
    this.el['hunger-fill'].animate(
      [{ filter: 'brightness(1)' }, { filter: 'brightness(2.2) saturate(1.8)' }, { filter: 'brightness(1)' }],
      { duration: 450, easing: 'ease-out' },
    );
  }

  setMuted(muted: boolean): void {
    this.el['mute-button'].textContent = muted ? '×' : '♪';
    this.el['mute-button'].setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    if (muted) (this.el['volume-slider'] as HTMLInputElement).value = '0';
  }

  setVolume(volume: number): void {
    (this.el['volume-slider'] as HTMLInputElement).value = String(Math.round(volume * 100));
  }

  private setBar(name: string, value: number, max: number): void {
    const pct = Math.max(0, Math.min(100, (value / max) * 100));
    this.el[`${name}-fill`].style.width = `${pct}%`;
    this.el[`${name}-num`].textContent = String(Math.round(value));
  }

  private pickToast(state: HudState): string {
    if (state.phase === 'dawn') return 'Dawn breaks — the sunlight drives them back!';
    if (state.fuel <= 0) return 'FIRE IS OUT! Collect wood and return to the fire';
    if (state.fuel < 30 && state.wood > 0) return 'Fire is dying — walk to the fire to feed it';
    if (state.hunger <= 0) return 'STARVING — eat berries (Q / EAT)';
    if (state.hunger < 25 && state.berries > 0) return 'Hungry — eat berries (Q / EAT)';
    if (state.phase === 'night') return 'NIGHTFALL — stay near the fire and fight them off';
    return 'Scavenge wood & berries before nightfall';
  }
}
