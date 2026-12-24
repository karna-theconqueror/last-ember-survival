import * as THREE from 'three';
import { CONFIG } from '../game/config';
import {
  CHARACTER_IDS, PERK_LABELS, characterUnlocked, characterUnlockHint,
  type CharacterId, type PerkId, type PerkStacks, type PersistentState,
} from '../game/progression';

export type ScreenName =
  | 'loading' | 'intro' | 'menu' | 'characters' | 'howto' | 'credits'
  | 'levelup' | 'night-summary' | 'pause' | 'settings' | 'confirm'
  | 'gameover' | 'victory' | 'none';

export type ScreenCallbacks = {
  onPlay: () => void;
  onIntroSkip: () => void;
  onCharacterSelect: (id: CharacterId) => void;
  onCharacterPlay: (id: CharacterId) => void;
  onStartTutorial: () => void;
  onPerkChosen: (perk: PerkId) => void;
  onNightContinue: () => void;
  onResume: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
  onEndless: () => void;
  onSettingsChanged: (state: PersistentState) => void;
  onTutorialSkip: () => void;
};

type Stats = { days: number; kills: number; score: number; best: number; xp: number; level: number };

export class Screens {
  private readonly screens: Record<string, HTMLElement> = {};
  private readonly el: Record<string, HTMLElement> = {};
  private current: ScreenName = 'loading';
  private previous: ScreenName = 'menu';
  private confirmAction: (() => void) | null = null;
  private selectedCharacter: CharacterId = 'scout';
  private howtoPage = 0;
  private progress: PersistentState;
  private readonly arrowPool: HTMLElement[] = [];
  private readonly proj = new THREE.Vector3();

  constructor(private readonly callbacks: ScreenCallbacks, progress: PersistentState) {
    this.progress = progress;
    this.selectedCharacter = progress.selectedCharacter;

    for (const name of [
      'loading', 'intro', 'menu', 'characters', 'howto', 'credits',
      'levelup', 'night-summary', 'pause', 'settings', 'confirm', 'gameover', 'victory',
    ]) {
      const node = document.getElementById(`screen-${name}`);
      if (!node) throw new Error(`Missing screen: #screen-${name}`);
      this.screens[name] = node;
    }
    const ids = [
      'hud', 'vitals', 'touch-controls', 'status-line', 'loading-fill', 'loading-tip',
      'intro-caption', 'menu-best', 'character-list', 'character-detail',
      'levelup-level', 'perk-cards', 'summary-eyebrow', 'summary-title', 'summary-stats',
      'gameover-title', 'gameover-subtitle', 'gameover-stats', 'gameover-unlocks',
      'victory-stats', 'victory-unlocks', 'confirm-text', 'offscreen-arrows',
      'tutorial-card', 'tutorial-title', 'tutorial-step', 'tutorial-count',
      'setting-music', 'setting-sfx', 'setting-volume', 'setting-quality',
      'setting-camera', 'setting-reduced-motion', 'setting-screen-shake',
    ];
    for (const id of ids) {
      const node = document.getElementById(id);
      if (!node) throw new Error(`Missing UI element: #${id}`);
      this.el[id] = node;
    }

    this.bind('menu-play', () => callbacks.onPlay());
    this.bind('intro-skip', () => callbacks.onIntroSkip());
    this.bind('characters-back', () => this.show('menu'));
    this.bind('characters-play', () => {
      if (!characterUnlocked(this.selectedCharacter, this.progress)) return;
      callbacks.onCharacterPlay(this.selectedCharacter);
    });
    this.bind('menu-characters', () => {
      this.renderCharacters();
      this.callbacks.onCharacterSelect(this.selectedCharacter);
      this.show('characters');
    });
    this.bind('menu-howto', () => this.show('howto'));
    this.bind('menu-settings', () => { this.previous = 'menu'; this.openSettings(); });
    this.bind('menu-credits', () => this.show('credits'));
    this.bind('howto-back', () => this.show('menu'));
    this.bind('howto-tutorial', () => callbacks.onStartTutorial());
    this.bind('credits-back', () => this.show('menu'));
    this.bind('summary-continue', () => callbacks.onNightContinue());
    this.bind('pause-resume', () => callbacks.onResume());
    this.bind('pause-settings', () => { this.previous = 'pause'; this.openSettings(); });
    this.bind('pause-restart', () => this.askConfirm('Restart your run? Best score will be saved.', () => callbacks.onRestart()));
    this.bind('pause-menu', () => this.askConfirm('Return to the main menu? Your run will be lost.', () => callbacks.onMainMenu()));
    this.bind('howto-prev', () => this.setHowtoPage(this.howtoPage - 1));
    this.bind('howto-next', () => this.setHowtoPage(this.howtoPage + 1));
    this.bind('settings-back', () => this.show(this.previous));
    for (const tab of document.querySelectorAll<HTMLButtonElement>('.settings-tabs button')) {
      tab.addEventListener('click', () => this.setSettingsTab(tab.dataset.tab ?? 'gameplay'));
    }
    this.bind('quit-button', () => window.close());
    this.bind('confirm-no', () => this.show(this.previous));
    this.bind('confirm-yes', () => {
      const action = this.confirmAction;
      this.confirmAction = null;
      action?.();
    });
    this.bind('gameover-retry', () => callbacks.onRestart());
    this.bind('gameover-menu', () => callbacks.onMainMenu());
    this.bind('victory-endless', () => callbacks.onEndless());
    this.bind('victory-new-run', () => callbacks.onRestart());
    this.bind('victory-menu', () => callbacks.onMainMenu());
    this.bind('tutorial-skip', () => callbacks.onTutorialSkip());

    this.bindSettings();
    this.syncSettings();
    this.setBestScore(progress.bestScore);
  }

  get activeScreen(): ScreenName {
    return this.current;
  }

  get activeCharacter(): CharacterId {
    return this.selectedCharacter;
  }

  setProgress(progress: PersistentState): void {
    this.progress = progress;
    this.selectedCharacter = progress.selectedCharacter;
    this.setBestScore(progress.bestScore);
    this.syncSettings();
  }

  show(name: ScreenName): void {
    if (name !== 'confirm' && name !== 'settings') this.previous = name;
    this.current = name;
    for (const [key, node] of Object.entries(this.screens)) {
      node.classList.toggle('active', key === name);
    }
    const inGame = name === 'none';
    this.el.hud.classList.toggle('hidden', !inGame);
    this.el.vitals.classList.toggle('hidden', !inGame);
    this.el['status-line'].classList.toggle('hidden', !inGame);
    this.el['touch-controls'].classList.toggle('hidden', !inGame || !this.isTouchDevice());
    this.el['touch-controls'].inert = !inGame;
    this.el.hud.inert = !inGame;
    this.el.vitals.inert = !inGame;
    if (!inGame) this.setTutorialVisible(false);
  }

  setLoadingProgress(value: number, tip?: string): void {
    this.el['loading-fill'].style.width = `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
    if (tip) this.el['loading-tip'].textContent = tip;
  }

  setIntroCaption(text: string): void {
    this.el['intro-caption'].textContent = text;
  }

  setBestScore(best: number): void {
    this.el['menu-best'].textContent = String(best);
  }

  renderCharacters(): void {
    const list = this.el['character-list'];
    list.innerHTML = '';
    for (const id of CHARACTER_IDS) {
      const unlocked = characterUnlocked(id, this.progress);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `character-option char-${id}${id === this.selectedCharacter ? ' selected' : ''}${unlocked ? '' : ' locked'}`;
      const base = import.meta.env.BASE_URL;
      const name = CONFIG.characters[id].name;
      button.innerHTML = `<img class="portrait" src="${base}assets/portraits/${id}.png" alt="${name}" /><span class="char-name">${name}${unlocked ? '' : ' 🔒'}</span>`;
      button.disabled = !unlocked;
      button.addEventListener('click', () => {
        this.selectedCharacter = id;
        this.renderCharacters();
        this.callbacks.onCharacterSelect(id);
      });
      list.append(button);
    }
    this.renderCharacterDetail();
  }

  selectCharacter(id: CharacterId): void {
    this.selectedCharacter = id;
    this.renderCharacters();
  }

  renderPerks(choices: PerkId[], level: number, stacks: PerkStacks): void {
    this.el['levelup-level'].textContent = String(level);
    const container = this.el['perk-cards'];
    container.innerHTML = '';
    for (const perk of choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `perk-card perk-${perk}`;
      const label = PERK_LABELS[perk];
      button.innerHTML = `<strong>${label.title}</strong><span>${label.detail}</span><small>Stack ${stacks[perk] + 1}/${CONFIG.progression.perkMaxStacks}</small>`;
      button.addEventListener('click', () => this.callbacks.onPerkChosen(perk));
      container.append(button);
    }
  }

  showNightSummary(stats: Stats & { resources: number; fire: number; xpEarned: number; boss: boolean }): void {
    this.el['summary-eyebrow'].textContent = stats.boss ? 'BOSS DEFEATED' : 'NIGHT SURVIVED';
    this.el['summary-title'].textContent = `DAWN AFTER NIGHT ${stats.days}`;
    this.el['summary-stats'].innerHTML = this.statHtml(stats, [
      ['KILLS', stats.kills], ['RESOURCES', stats.resources],
      ['XP EARNED', stats.xpEarned], ['FIRE LEFT', `${Math.round(stats.fire)}%`],
    ]);
    this.show('night-summary');
  }

  showGameOver(stats: Stats, title: string, subtitle: string, unlocks: string[]): void {
    this.el['gameover-title'].textContent = title;
    this.el['gameover-subtitle'].textContent = subtitle;
    this.el['gameover-stats'].innerHTML = this.statHtml(stats, [
      ['NIGHTS', stats.days], ['KILLS', stats.kills],
      ['SCORE', stats.score], ['BEST', stats.best], ['LEVEL', stats.level],
    ]);
    this.renderUnlocks('gameover-unlocks', unlocks);
    this.show('gameover');
  }

  showVictory(stats: Stats, unlocks: string[]): void {
    this.el['victory-stats'].innerHTML = this.statHtml(stats, [
      ['NIGHTS', stats.days], ['KILLS', stats.kills],
      ['SCORE', stats.score], ['BEST', stats.best], ['LEVEL', stats.level],
    ]);
    this.renderUnlocks('victory-unlocks', unlocks);
    this.show('victory');
  }

  setTutorialVisible(visible: boolean, step?: string, index = 1): void {
    this.el['tutorial-card'].classList.toggle('hidden', !visible);
    if (step) this.el['tutorial-step'].textContent = step;
    this.el['tutorial-count'].textContent = `${Math.min(6, Math.max(1, index))} / 6`;
  }

  updateOffscreenArrows(camera: THREE.Camera, positions: THREE.Vector3[]): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const margin = 28;
    let index = 0;
    for (const pos of positions) {
      this.proj.copy(pos).setY(1).project(camera);
      const behind = this.proj.z > 1;
      const nx = behind ? -this.proj.x : this.proj.x;
      const ny = behind ? -this.proj.y : this.proj.y;
      if (!behind && Math.abs(nx) <= 0.94 && Math.abs(ny) <= 0.94) continue;
      const arrow = this.getArrow(index++);
      const angle = Math.atan2(nx, ny);
      const x = width / 2 + Math.sin(angle) * (width / 2 - margin);
      const y = height / 2 - Math.cos(angle) * (height / 2 - margin);
      arrow.style.display = 'block';
      arrow.style.left = `${x}px`;
      arrow.style.top = `${y}px`;
      arrow.style.transform = `translate(-50%, -50%) rotate(${angle}rad)`;
    }
    for (let i = index; i < this.arrowPool.length; i += 1) this.arrowPool[i].style.display = 'none';
  }

  clearOffscreenArrows(): void {
    for (const arrow of this.arrowPool) arrow.style.display = 'none';
  }

  showConfirm(message: string, action: () => void): void {
    this.confirmAction = action;
    this.el['confirm-text'].textContent = message;
    this.show('confirm');
  }

  private askConfirm(message: string, action: () => void): void {
    this.showConfirm(message, action);
  }

  private setHowtoPage(page: number): void {
    this.howtoPage = Math.min(2, Math.max(0, page));
    const pages = document.querySelectorAll('.howto-page');
    pages.forEach((node, index) => node.classList.toggle('active', index === this.howtoPage));
    const count = document.getElementById('howto-count');
    if (count) count.textContent = `${this.howtoPage + 1} / 3`;
    const prev = document.getElementById('howto-prev') as HTMLButtonElement | null;
    const next = document.getElementById('howto-next') as HTMLButtonElement | null;
    if (prev) prev.disabled = this.howtoPage === 0;
    if (next) next.textContent = this.howtoPage === 2 ? 'DONE' : 'NEXT';
  }

  private setSettingsTab(tab: string): void {
    for (const button of document.querySelectorAll<HTMLButtonElement>('.settings-tabs button')) {
      button.classList.toggle('active', button.dataset.tab === tab);
    }
    for (const pane of document.querySelectorAll<HTMLElement>('.settings-pane')) {
      pane.classList.toggle('active', pane.dataset.pane === tab);
    }
  }

  private openSettings(): void {
    this.syncSettings();
    this.setSettingsTab('gameplay');
    this.show('settings');
  }

  private getArrow(index: number): HTMLElement {
    while (this.arrowPool.length <= index) {
      const arrow = document.createElement('div');
      arrow.className = 'enemy-arrow';
      arrow.style.display = 'none';
      this.el['offscreen-arrows'].append(arrow);
      this.arrowPool.push(arrow);
    }
    return this.arrowPool[index];
  }

  private statHtml(stats: Stats, entries: Array<[string, number | string]>): string {
    return entries
      .map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`)
      .join('') + `<div><span>XP</span><strong>${stats.xp}</strong></div>`;
  }

  private renderUnlocks(id: string, unlocks: string[]): void {
    const node = this.el[id];
    node.classList.toggle('hidden', unlocks.length === 0);
    node.textContent = unlocks.length ? `UNLOCKED: ${unlocks.join(' · ')}` : '';
  }

  private renderCharacterDetail(): void {
    const id = this.selectedCharacter;
    const spec = CONFIG.characters[id];
    const unlocked = characterUnlocked(id, this.progress);
    const bars: Array<[string, number]> = [
      ['HEALTH', spec.maxHealth / 120],
      ['SPEED', spec.speedMultiplier / 1.2],
      ['POWER', spec.damageMultiplier / 1.4],
      ['DODGE', 1 / spec.dodgeCooldownMultiplier / 1.2],
    ];
    const ability: Record<CharacterId, string> = {
      scout: 'Dodge cooldown 15% shorter.',
      lumberjack: 'Heavy axe: +35% damage, slower movement, +1 wood per log.',
      medic: 'Lower health; berries heal more and the campfire slowly heals you.',
      hunter: 'Fast, fragile bow user. Hold attack to draw, release to fire limited arrows.',
    };
    const detail = this.el['character-detail'];
    detail.innerHTML = `
      <h3>${spec.name}</h3>
      <div class="stat-bars">${bars.map(([label, value]) => `
        <div><span>${label}</span><div class="bar-track"><div class="bar-fill health" style="width:${Math.min(100, Math.round(value * 100))}%"></div></div></div>
      `).join('')}</div>
      <div class="ability-note"><strong>SPECIAL:</strong> ${ability[id]}</div>
      ${unlocked ? '' : `<p class="lock-note">LOCKED — ${characterUnlockHint(id)}</p>`}
    `;
    (document.getElementById('characters-play') as HTMLButtonElement).disabled = !unlocked;
  }

  private bind(id: string, handler: () => void): void {
    const node = document.getElementById(id);
    if (!node) throw new Error(`Missing button: #${id}`);
    node.addEventListener('click', handler);
  }

  private bindSettings(): void {
    const update = () => {
      this.progress.music = Number((this.el['setting-music'] as HTMLInputElement).value) / 100;
      this.progress.sfx = Number((this.el['setting-sfx'] as HTMLInputElement).value) / 100;
      this.progress.volume = Number((this.el['setting-volume'] as HTMLInputElement).value) / 100;
      this.progress.quality = (this.el['setting-quality'] as HTMLSelectElement).value as PersistentState['quality'];
      this.progress.cameraAngle = (this.el['setting-camera'] as HTMLSelectElement).value as PersistentState['cameraAngle'];
      this.progress.reducedMotion = (this.el['setting-reduced-motion'] as HTMLInputElement).checked;
      this.progress.screenShake = (this.el['setting-screen-shake'] as HTMLInputElement).checked;
      this.callbacks.onSettingsChanged(this.progress);
    };
    for (const id of ['setting-music', 'setting-sfx', 'setting-volume', 'setting-quality', 'setting-camera', 'setting-reduced-motion', 'setting-screen-shake']) {
      this.el[id].addEventListener('input', update);
      this.el[id].addEventListener('change', update);
    }
  }

  private syncSettings(): void {
    (this.el['setting-music'] as HTMLInputElement).value = String(Math.round(this.progress.music * 100));
    (this.el['setting-sfx'] as HTMLInputElement).value = String(Math.round(this.progress.sfx * 100));
    (this.el['setting-volume'] as HTMLInputElement).value = String(Math.round(this.progress.volume * 100));
    (this.el['setting-quality'] as HTMLSelectElement).value = this.progress.quality;
    (this.el['setting-camera'] as HTMLSelectElement).value = this.progress.cameraAngle;
    (this.el['setting-reduced-motion'] as HTMLInputElement).checked = this.progress.reducedMotion;
    (this.el['setting-screen-shake'] as HTMLInputElement).checked = this.progress.screenShake;
  }

  private isTouchDevice(): boolean {
    return window.matchMedia('(pointer: coarse)').matches;
  }
}
