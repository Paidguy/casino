class AudioManager {
  private ctx: AudioContext | null = null;
  private enabled: boolean = true;

  private engineOscillator: OscillatorNode | null = null;
  private engineHarmonic: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private lastEngineUpdate = 0;

  constructor() {
    try {
      const stored = localStorage.getItem('stakepro_sound_v1');
      this.enabled = stored !== 'false';
      if (typeof window !== 'undefined') {
        const unlock = () => {
          this.checkAndResume();
          if (this.ctx && this.ctx.state === 'running') {
            window.removeEventListener('click', unlock);
            window.removeEventListener('touchstart', unlock);
            window.removeEventListener('keydown', unlock);
          }
        };
        window.addEventListener('click', unlock);
        window.addEventListener('touchstart', unlock);
        window.addEventListener('keydown', unlock);
      }
    } catch (e) {
      this.enabled = true;
    }
  }

  private init() {
    if (!this.enabled) return;
    try {
      if (!this.ctx && typeof window !== 'undefined') {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) this.ctx = new AudioContextClass();
      }
    } catch (e) {}
  }

  private checkAndResume() {
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    try { localStorage.setItem('stakepro_sound_v1', String(this.enabled)); } catch (e) {}
    if (this.enabled) {
      this.init();
      this.checkAndResume();
      this.playClick();
    } else {
      this.stopEngine();
    }
    return this.enabled;
  }

  get isEnabled() { return this.enabled; }

  private playTone(freq: number, type: OscillatorType, duration: number, startTime = 0, vol = 0.08) {
    if (!this.enabled) return;
    this.checkAndResume();
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime + startTime);
      gain.gain.setValueAtTime(vol, this.ctx.currentTime + startTime);
      gain.gain.exponentialRampToValueAtTime(0.0008, this.ctx.currentTime + startTime + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(this.ctx.currentTime + startTime);
      osc.stop(this.ctx.currentTime + startTime + duration);
    } catch (e) {}
  }

  /** Starts one continuous synthesized aircraft-engine layer. */
  public startEngine() {
    if (!this.enabled) return;
    this.checkAndResume();
    if (!this.ctx) return;
    this.stopEngine();
    try {
      const now = this.ctx.currentTime;
      const oscillator = this.ctx.createOscillator();
      const harmonic = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      oscillator.type = 'sawtooth';
      oscillator.frequency.setValueAtTime(62, now);
      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(93, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);
      filter.Q.setValueAtTime(0.75, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.024, now + 0.35);
      oscillator.connect(filter);
      harmonic.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      oscillator.start(now);
      harmonic.start(now);
      this.engineOscillator = oscillator;
      this.engineHarmonic = harmonic;
      this.engineFilter = filter;
      this.engineGain = gain;
      this.lastEngineUpdate = 0;
    } catch (e) {
      this.stopEngine();
    }
  }

  /** Raises engine pitch and brightness as the multiplier climbs. */
  public updateEngine(multiplier: number) {
    if (!this.enabled || !this.ctx || !this.engineOscillator || !this.engineHarmonic || !this.engineFilter || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastEngineUpdate < 0.06) return;
    this.lastEngineUpdate = now;
    const progress = Math.min(1, Math.log(Math.max(1, multiplier)) / Math.log(20));
    const baseFrequency = 62 + progress * 105;
    this.engineOscillator.frequency.setTargetAtTime(baseFrequency, now, 0.09);
    this.engineHarmonic.frequency.setTargetAtTime(baseFrequency * 1.5, now, 0.09);
    this.engineFilter.frequency.setTargetAtTime(420 + progress * 1380, now, 0.09);
    this.engineGain.gain.setTargetAtTime(0.024 + progress * 0.014, now, 0.12);
  }

  /** Fades out and releases the active engine nodes. Safe to call repeatedly. */
  public stopEngine() {
    const oscillator = this.engineOscillator;
    const harmonic = this.engineHarmonic;
    const filter = this.engineFilter;
    const gain = this.engineGain;
    this.engineOscillator = null;
    this.engineHarmonic = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.lastEngineUpdate = 0;
    if (!this.ctx || !gain) return;
    try {
      const now = this.ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      oscillator?.stop(now + 0.2);
      harmonic?.stop(now + 0.2);
      window.setTimeout(() => {
        try { oscillator?.disconnect(); harmonic?.disconnect(); filter?.disconnect(); gain.disconnect(); } catch (e) {}
      }, 250);
    } catch (e) {}
  }

  public playClick() { this.playTone(620, 'sine', 0.045, 0, 0.04); }
  public playBet() {
    this.playTone(340, 'triangle', 0.06, 0, 0.05);
    this.playTone(510, 'sine', 0.07, 0.035, 0.05);
  }
  public playTileSafe(step = 1) {
    const pitch = Math.min(1400, 440 * Math.pow(1.07, step));
    this.playTone(pitch, 'sine', 0.14, 0, 0.07);
    this.playTone(pitch * 1.5, 'triangle', 0.1, 0.03, 0.04);
  }
  public playWin() {
    this.playTone(523.25, 'sine', 0.16, 0, 0.07);
    this.playTone(659.25, 'sine', 0.16, 0.07, 0.07);
    this.playTone(783.99, 'sine', 0.24, 0.14, 0.08);
    this.playTone(1046.5, 'triangle', 0.32, 0.21, 0.06);
  }
  public playLoss() {
    this.playTone(210, 'triangle', 0.18, 0, 0.07);
    this.playTone(145, 'sawtooth', 0.25, 0.09, 0.05);
  }

  /**
   * Short aircraft fly-by / fly-away effect for an Aviator crash.
   * A filtered noise sweep creates the rushing air, with a falling
   * low-frequency engine tone to give it a sense of distance.
   */
  public playFlyAway() {
    if (!this.enabled) return;
    this.checkAndResume();
    if (!this.ctx) return;

    try {
      const now = this.ctx.currentTime;
      const duration = 1.2;

      // Air rush: filtered noise sweeps past, then quickly recedes.
      const frameCount = Math.floor(this.ctx.sampleRate * duration);
      const buffer = this.ctx.createBuffer(1, frameCount, this.ctx.sampleRate);
      const channel = buffer.getChannelData(0);

      for (let i = 0; i < frameCount; i++) {
        channel[i] = (Math.random() * 2 - 1) * 0.7;
      }

      const noise = this.ctx.createBufferSource();
      const airFilter = this.ctx.createBiquadFilter();
      const airGain = this.ctx.createGain();

      noise.buffer = buffer;
      airFilter.type = 'bandpass';
      airFilter.Q.setValueAtTime(0.65, now);
      airFilter.frequency.setValueAtTime(520, now);
      airFilter.frequency.exponentialRampToValueAtTime(1900, now + 0.28);
      airFilter.frequency.exponentialRampToValueAtTime(320, now + duration);

      airGain.gain.setValueAtTime(0.0001, now);
      airGain.gain.exponentialRampToValueAtTime(0.095, now + 0.16);
      airGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      noise.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(this.ctx.destination);
      noise.start(now);
      noise.stop(now + duration);

      // Low engine pass-by: pitch drops as the aircraft recedes.
      const engine = this.ctx.createOscillator();
      const engineFilter = this.ctx.createBiquadFilter();
      const engineGain = this.ctx.createGain();

      engine.type = 'sawtooth';
      engine.frequency.setValueAtTime(155, now);
      engine.frequency.exponentialRampToValueAtTime(58, now + 0.9);

      engineFilter.type = 'lowpass';
      engineFilter.frequency.setValueAtTime(260, now);
      engineFilter.frequency.exponentialRampToValueAtTime(95, now + duration);

      engineGain.gain.setValueAtTime(0.0001, now);
      engineGain.gain.exponentialRampToValueAtTime(0.025, now + 0.12);
      engineGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      engine.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(this.ctx.destination);
      engine.start(now);
      engine.stop(now + duration);

      noise.onended = () => {
        try {
          noise.disconnect();
          airFilter.disconnect();
          airGain.disconnect();
        } catch (e) {}
      };
      engine.onended = () => {
        try {
          engine.disconnect();
          engineFilter.disconnect();
          engineGain.disconnect();
        } catch (e) {}
      };
    } catch (e) {}
  }

  public playSpin() { this.playTone(880, 'sine', 0.025, 0, 0.025); }
}

export const audio = new AudioManager();
