import { CONFIG } from '../game/config';
import type { DeathCause } from '../game/types';
import type { GamePhase } from '../game/types';

export type HudState = {
  phase: GamePhase;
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
  endless: boolean;
};

export type OverlayKind = 'none' | 'menu' | 'paused' | 'game-over' | 'victory';

export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly vignette: HTMLElement;
  private readonly nightVignette: HTMLElement;
  private readonly overlay: HTMLElement;
  private lastToast = '';
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(callbacks: {
    onPrimary: () => void;
    onSecondary: () => void;
    onMute: () => void;
    onVolume: (volume: number) => void;
    onPause: () => void;
  }) {
    const ids = [
      'day-value', 'phase-badge', 'phase-fill', 'phase-timer', 'wave-info',
      'score-value', 'kills-value', 'best-value', 'health-fill', 'health-num',
      'hunger-fill', 'hunger-num', 'stamina-fill', 'stamina-num', 'fire-fill',
      'fire-num', 'wood-value', 'berries-value', 'status-line', 'damage-vignette',
      'night-vignette', 'overlay', 'overlay-title', 'overlay-subtitle',
      'overlay-stats', 'overlay-controls', 'primary-button', 'secondary-button',
      'mute-button', 'pause-button', 'restart-button', 'volume-slider',
    ];
    for (const id of ids) {
      const node = document.getElementById(id);
      if (!node) throw new Error(`Missing HUD element: #${id}`);
      this.el[id] = node;
    }
    this.vignette = this.el['damage-vignette'];
    this.nightVignette = this.el['night-vignette'];
    this.overlay = this.el.overlay;

    this.el['primary-button'].addEventListener('click', callbacks.onPrimary);
    this.el['secondary-button'].addEventListener('click', callbacks.onSecondary);
    this.el['mute-button'].addEventListener('click', callbacks.onMute);
    this.el['pause-button'].addEventListener('click', callbacks.onPause);
    this.el['volume-slider'].addEventListener('input', (event) => {
      const value = Number((event.target as HTMLInputElement).value) / 100;
      callbacks.onVolume(value);
      this.setMuted(value === 0);
    });
  }

  update(state: HudState): void {
    this.el['day-value'].textContent = `DAY ${state.day}`;
    const badge = this.el['phase-badge'];
    const isNight = state.phase === 'night';
    badge.textContent = isNight
      ? 'NIGHT — DEFEND'
      : state.phase === 'dawn'
        ? 'DAWN'
        : state.phase === 'day'
          ? 'SCAVENGE'
          : 'SURVIVAL';
    badge.className = `badge ${state.phase === 'day' ? 'day' : state.phase === 'dawn' ? 'dawn' : 'night'}`;

    const progress = Math.max(0, Math.min(1, state.phaseRemaining / Math.max(0.01, state.phaseDuration)));
    this.el['phase-fill'].style.width = `${progress * 100}%`;
    const remaining = Math.ceil(Math.max(0, state.phaseRemaining));
    this.el['phase-timer'].textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
    this.el['wave-info'].textContent = isNight
      ? `${state.infectedActive} infected nearby`
      : state.phase === 'dawn'
        ? 'Sunlight burning them back'
        : 'Gather wood & berries';

    this.el['score-value'].textContent = String(state.score);
    this.el['kills-value'].textContent = String(state.kills);
    this.el['best-value'].textContent = String(state.best);

    this.setBar('health', state.health, CONFIG.player.healthMax);
    this.setBar('hunger', state.hunger, CONFIG.player.hungerMax);
    this.setBar('stamina', state.stamina, CONFIG.player.staminaMax);
    this.setBar('fire', state.fuel, CONFIG.fire.fuelMax);

    this.el['wood-value'].textContent = `${state.wood}/${CONFIG.resource.woodCarryLimit}`;
    this.el['berries-value'].textContent = String(state.berries);

    const toast = this.pickToast(state);
    if (toast !== this.lastToast) {
      this.lastToast = toast;
      this.el['status-line'].textContent = toast;
    }
    this.nightVignette.style.opacity = isNight ? '0.85' : '0';
  }

  flashDamage(intensity = 1): void {
    if (this.reducedMotion) return;
    this.vignette.style.opacity = String(Math.min(1, intensity));
    this.vignette.animate(
      [{ opacity: Math.min(1, intensity) }, { opacity: 0 }],
      { duration: 340, easing: 'ease-out' },
    );
    this.vignette.style.opacity = '0';
  }

  flashStatus(color = '#f5b24c'): void {
    if (this.reducedMotion) return;
    this.el['status-line'].animate(
      [
        { borderLeftColor: color },
        { borderLeftColor: '#fff2c4' },
        { borderLeftColor: color },
      ],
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

  setOverlay(
    kind: OverlayKind,
    stats?: { days: number; kills: number; score: number; best: number },
    cause: DeathCause = 'cold',
  ): void {
    const shown = kind !== 'none';
    this.overlay.classList.toggle('hidden', !shown);
    // Hidden or inactive controls must never be reachable by keyboard focus.
    for (const id of ['primary-button', 'secondary-button', 'pause-button', 'mute-button', 'restart-button']) {
      const button = this.el[id] as HTMLButtonElement | null;
      if (!button) continue;
      button.disabled = id.startsWith('primary') || id.startsWith('secondary') ? !shown : shown;
      button.tabIndex = button.disabled ? -1 : 0;
    }
    (this.el['volume-slider'] as HTMLInputElement).disabled = shown;
    (this.el['volume-slider'] as HTMLInputElement).tabIndex = shown ? -1 : 0;
    const touch = document.getElementById('touch-controls');
    if (touch) {
      touch.inert = shown;
      touch.setAttribute('aria-hidden', shown ? 'true' : 'false');
    }
    if (!shown) return;
    const title = this.el['overlay-title'];
    const subtitle = this.el['overlay-subtitle'];
    const statsEl = this.el['overlay-stats'];
    const controlsEl = this.el['overlay-controls'];
    const primary = this.el['primary-button'];
    const secondary = this.el['secondary-button'];

    controlsEl.classList.toggle('hidden', kind !== 'menu');
    secondary.classList.add('hidden');
    statsEl.classList.add('hidden');

    if (kind === 'menu') {
      title.textContent = 'LAST EMBER';
      subtitle.textContent = 'Scavenge the woods by day. Hold the campfire against the infected by night.';
      primary.textContent = 'START SURVIVING';
    } else if (kind === 'paused') {
      title.textContent = 'PAUSED';
      subtitle.textContent = 'The woods wait. Resume when you are ready.';
      primary.textContent = 'RESUME';
    } else if (kind === 'game-over' && stats) {
      const causes: Record<DeathCause, [string, string]> = {
        cold: ['THE FIRE WENT OUT', 'The night took your warmth. Gather wood and keep the ember alive.'],
        infected: ['OVERRUN', 'The infected broke through your defences. Hold the fire and fight back.'],
        starvation: ['STARVED IN THE WOODS', 'Your hunger ran out. Gather berries and eat before it is too late.'],
      };
      const [deathTitle, deathSubtitle] = causes[cause];
      title.textContent = deathTitle;
      subtitle.textContent = deathSubtitle;
      primary.textContent = 'TRY AGAIN';
      this.showStats(statsEl, stats);
    } else if (kind === 'victory' && stats) {
      title.textContent = 'DAWN HOLDS';
      subtitle.textContent = `You survived ${stats.days} nights. The clearing is yours — for now.`;
      primary.textContent = 'NEW RUN';
      secondary.textContent = 'CONTINUE ENDLESS';
      secondary.classList.remove('hidden');
      this.showStats(statsEl, stats);
    }
  }

  private showStats(statsEl: HTMLElement, stats: { days: number; kills: number; score: number; best: number }): void {
    statsEl.classList.remove('hidden');
    statsEl.innerHTML = `
      <div><span>NIGHTS</span><strong>${stats.days}</strong></div>
      <div><span>KILLS</span><strong>${stats.kills}</strong></div>
      <div><span>SCORE</span><strong>${stats.score}</strong></div>
      <div><span>BEST</span><strong>${stats.best}</strong></div>
    `;
  }

  private setBar(name: string, value: number, max: number): void {
    const pct = Math.max(0, Math.min(100, (value / max) * 100));
    this.el[`${name}-fill`].style.width = `${pct}%`;
    this.el[`${name}-num`].textContent = String(Math.round(value));
    if (name === 'fire' && value < 20) {
      this.el['fire-fill'].style.filter = 'brightness(1.4) saturate(1.4)';
    } else {
      this.el['fire-fill'].style.filter = 'none';
    }
  }

  private pickToast(state: HudState): string {
    if (state.phase === 'dawn') return 'Dawn breaks — the sunlight drives them back!';
    if (state.fuel <= 0) return 'FIRE IS OUT! Collect wood and return to the fire';
    if (state.fuel < 30 && state.wood > 0) return 'Fire is dying — walk to the fire to feed it (wood)';
    if (state.hunger < 25 && state.berries > 0) return 'Hungry — press Q to eat berries';
    if (state.phase === 'night') return 'NIGHTFALL — stay near the fire and fight them off';
    if (state.day === 1 && state.score < 20) return 'Gather wood & berries before nightfall';
    return 'Prepare: wood feeds the fire, berries restore health';
  }
}
