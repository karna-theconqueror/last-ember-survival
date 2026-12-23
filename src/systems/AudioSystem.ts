export class AudioSystem {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private crackleTimer = 0;
  private unlocked = false;

  constructor() {
    const unlock = () => {
      void this.unlock();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.context.currentTime, 0.03);
    }
    return this.muted;
  }

  async unlock(): Promise<void> {
    if (this.unlocked) {
      if (this.context?.state === 'suspended') await this.context.resume();
      return;
    }
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      this.context = new AudioContextClass();
      await this.context.resume();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(this.context.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.context);
      this.startWind();
      this.unlocked = true;
    } catch {
      this.context = null;
    }
  }

  update(delta: number, nightFactor: number, fireBurning: boolean): void {
    if (!this.context || !this.windGain) return;
    this.windGain.gain.setTargetAtTime(0.018 + nightFactor * 0.032, this.context.currentTime, 0.4);
    if (fireBurning) {
      this.crackleTimer -= delta;
      if (this.crackleTimer <= 0) {
        this.crackleTimer = 0.16 + Math.random() * 0.45;
        this.crackle();
      }
    }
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

  dispose(): void {
    try {
      this.windSource?.stop();
    } catch {
      // Source may already be stopped.
    }
    void this.context?.close();
    this.context = null;
    this.master = null;
    this.windGain = null;
    this.windSource = null;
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
    gain.gain.value = 0.018;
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
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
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
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain).connect(this.master);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  }
}
