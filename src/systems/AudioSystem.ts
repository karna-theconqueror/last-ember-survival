const AUDIO_SETTINGS_KEY = 'last-ember-audio';

export class AudioSystem {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private readonly droneOscillators: OscillatorNode[] = [];
  private musicNoteTimer = 2;
  private musicStep = 0;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.7;
  private musicLevel = 0.6;
  private sfxLevel = 0.8;
  private quiet = false;
  private crackleTimer = 0;
  private unlocked = false;
  private readonly cleanups: Array<() => void> = [];

  constructor() {
    this.loadSettings();
    const unlock = () => {
      void this.unlock();
    };
    for (const event of ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const) {
      window.addEventListener(event, unlock);
      this.cleanups.push(() => window.removeEventListener(event, unlock));
    }
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get currentVolume(): number {
    return this.volume;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyMasterGain();
    this.saveSettings();
    return this.muted;
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.volume > 0 && this.muted) this.muted = false;
    this.applyMasterGain();
    this.saveSettings();
  }

  setLevels(music: number, sfx: number): void {
    this.musicLevel = Math.min(1, Math.max(0, music));
    this.sfxLevel = Math.min(1, Math.max(0, sfx));
    this.applyMusicGain();
    this.saveSettings();
  }

  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    if (!this.context) return;
    if (this.windGain) this.windGain.gain.setTargetAtTime(quiet ? 0 : 0.02, this.context.currentTime, 0.25);
    this.applyMusicGain();
  }

  async unlock(): Promise<void> {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      if (!this.context) {
        this.context = new AudioContextClass();
      }
      if (this.context.state !== 'running') {
        await this.context.resume();
      }
      if (this.context.state !== 'running') return;
      if (!this.master) {
        this.master = this.context.createGain();
        this.master.connect(this.context.destination);
        this.noiseBuffer = this.createNoiseBuffer(this.context);
        this.startWind();
        this.startMusic();
      }
      this.applyMasterGain();
      this.unlocked = true;
    } catch {
      // Retry on the next user gesture.
      this.unlocked = false;
    }
  }

  update(delta: number, nightFactor: number, fireBurning: boolean): void {
    if (!this.context || !this.windGain || !this.unlocked) return;
    const wind = this.quiet ? 0.001 : 0.018 + nightFactor * 0.032;
    this.windGain.gain.setTargetAtTime(wind, this.context.currentTime, 0.4);
    if (fireBurning && !this.quiet) {
      this.crackleTimer -= delta;
      if (this.crackleTimer <= 0) {
        this.crackleTimer = 0.16 + Math.random() * 0.45;
        this.crackle();
      }
    }
    this.updateMusic(delta, nightFactor);
  }

  swing(): void {
    this.playNoise(0.14, 1100, 0.08, 'bandpass');
    this.playTone('triangle', 210, 95, 0.13, 0.06);
  }

  hit(killed: boolean): void {
    this.playTone('square', 150, 58, 0.13, 0.09);
    this.playNoise(0.1, 620, 0.1, 'lowpass');
    if (killed) this.playTone('sawtooth', 320, 110, 0.22, 0.055);
  }

  pickup(isWood: boolean): void {
    this.playTone('triangle', isWood ? 260 : 380, isWood ? 390 : 660, 0.13, 0.075);
  }

  eat(): void {
    this.playTone('sine', 300, 480, 0.16, 0.07);
  }

  refuel(): void {
    this.playNoise(0.24, 480, 0.11, 'lowpass');
    this.playTone('triangle', 180, 320, 0.22, 0.06);
  }

  hurt(): void {
    this.playTone('sawtooth', 190, 65, 0.28, 0.12);
    this.playNoise(0.16, 350, 0.12, 'lowpass');
  }

  starvation(): void {
    this.playTone('sine', 130, 82, 0.34, 0.08);
    this.playNoise(0.18, 260, 0.05, 'lowpass');
  }

  cold(): void {
    this.playTone('triangle', 95, 60, 0.42, 0.07);
    this.playNoise(0.28, 520, 0.045, 'bandpass');
  }

  dash(): void {
    this.playNoise(0.16, 1600, 0.07, 'highpass');
  }

  phaseChange(night: boolean): void {
    if (night) {
      this.playTone('sawtooth', 110, 62, 0.85, 0.09);
      this.playTone('triangle', 220, 132, 0.6, 0.05, 0.12);
    } else {
      this.playTone('sine', 330, 520, 0.5, 0.08);
      this.playTone('sine', 440, 660, 0.55, 0.06, 0.14);
    }
  }

  gameOver(): void {
    this.playTone('sawtooth', 220, 55, 1.1, 0.11);
  }

  bowShoot(): void {
    this.playNoise(0.12, 2200, 0.07, 'highpass');
    this.playTone('triangle', 620, 180, 0.16, 0.06);
  }

  bossSlam(): void {
    this.playTone('sawtooth', 90, 35, 0.65, 0.16);
    this.playNoise(0.4, 220, 0.16, 'lowpass');
  }

  levelUp(): void {
    this.playTone('sine', 440, 660, 0.3, 0.08);
    this.playTone('sine', 550, 880, 0.35, 0.07, 0.12);
  }

  dispose(): void {
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    try {
      this.windSource?.stop();
      for (const osc of this.droneOscillators) osc.stop();
    } catch {
      // Sources may already be stopped.
    }
    this.droneOscillators.length = 0;
    void this.context?.close();
    this.context = null;
    this.master = null;
    this.windGain = null;
    this.windSource = null;
    this.musicGain = null;
  }

  private startMusic(): void {
    if (!this.context || !this.master) return;
    const gain = this.context.createGain();
    gain.gain.value = 0.0001;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;
    filter.connect(gain).connect(this.master);
    for (const frequency of [55, 82.41, 110.5]) {
      const osc = this.context.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      osc.connect(filter);
      osc.start();
      this.droneOscillators.push(osc);
    }
    this.musicGain = gain;
    this.applyMusicGain();
  }

  private applyMusicGain(): void {
    if (!this.musicGain || !this.context) return;
    const target = this.quiet || this.musicLevel <= 0.01 ? 0.0001 : this.musicLevel * 0.055;
    this.musicGain.gain.setTargetAtTime(target, this.context.currentTime, 0.5);
  }

  private updateMusic(delta: number, nightFactor: number): void {
    if (!this.context || !this.musicGain || !this.unlocked) return;
    if (this.quiet || this.musicLevel <= 0.01) return;
    this.musicNoteTimer -= delta;
    if (this.musicNoteTimer > 0) return;
    this.musicNoteTimer = 1.8 + Math.random() * 1.8;
    const scale = nightFactor > 0.5
      ? [98, 116.54, 130.81, 146.83, 174.61]
      : [130.81, 155.56, 174.61, 196, 233.08];
    const frequency = scale[this.musicStep % scale.length];
    this.musicStep += 1;
    this.playMusicNote(frequency);
  }

  private playMusicNote(frequency: number): void {
    if (!this.context || !this.musicGain || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    const osc = this.context.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(frequency, now);
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.07);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
    osc.connect(gain).connect(this.musicGain);
    osc.start(now);
    osc.stop(now + 2.3);
  }

  private applyMasterGain(): void {
    if (!this.master || !this.context) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.context.currentTime, 0.03);
  }

  private loadSettings(): void {
    try {
      const raw = localStorage.getItem(AUDIO_SETTINGS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { muted?: boolean; volume?: number; music?: number; sfx?: number };
      this.muted = Boolean(parsed.muted);
      if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
        this.volume = Math.min(1, Math.max(0, parsed.volume));
      }
      if (typeof parsed.music === 'number' && Number.isFinite(parsed.music)) {
        this.musicLevel = Math.min(1, Math.max(0, parsed.music));
      }
      if (typeof parsed.sfx === 'number' && Number.isFinite(parsed.sfx)) {
        this.sfxLevel = Math.min(1, Math.max(0, parsed.sfx));
      }
    } catch {
      // Ignore malformed or unavailable settings.
    }
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify({
        muted: this.muted, volume: this.volume, music: this.musicLevel, sfx: this.sfxLevel,
      }));
    } catch {
      // Storage may be unavailable in private browsing.
    }
  }

  private createNoiseBuffer(context: AudioContext): AudioBuffer {
    const length = context.sampleRate * 2;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private startWind(): void {
    if (!this.context || !this.master || !this.noiseBuffer) return;
    const source = this.context.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 360;
    const gain = this.context.createGain();
    gain.gain.value = 0.001;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    this.windSource = source;
    this.windGain = gain;
  }

  private crackle(): void {
    this.playNoise(0.035, 1800, 0.035, 'bandpass');
  }

  private playNoise(duration: number, frequency: number, volume: number, filterType: BiquadFilterType): void {
    if (!this.context || !this.master || !this.noiseBuffer || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.context.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * this.sfxLevel), now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(now, Math.random() * 1.5, duration + 0.02);
  }

  private playTone(
    type: OscillatorType,
    from: number,
    to: number,
    duration: number,
    volume: number,
    delay = 0,
  ): void {
    if (!this.context || !this.master || this.context.state !== 'running') return;
    const now = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, to), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * this.sfxLevel), now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain).connect(this.master);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  }
}
