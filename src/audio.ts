import { Music } from './music';

interface Engine {
  osc: OscillatorNode;
  osc2: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

/** Sons sintetizados com Web Audio: motores, semáforo, voltas, batidas. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engines: Engine[] = [];
  /** Com mais carros, cada motor fica mais baixo para o total não estourar. */
  private engineScale = 1;
  private noise: AudioBuffer | null = null;
  private muted = false;
  private music: Music | null = null;
  private musicOn = true;
  private musicLevel = 1;

  /** Precisa ser chamado num toque ou tecla (regra dos navegadores, principalmente no iPhone). */
  unlock(): void {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      // Toca um som vazio para destravar o áudio no iOS.
      const silent = this.ctx.createBufferSource();
      silent.buffer = this.ctx.createBuffer(1, 1, 22050);
      silent.connect(this.ctx.destination);
      silent.start(0);
      this.noise = this.makeNoise();
      this.music = new Music(this.ctx, this.master);
      this.music.setLevel(this.musicLevel);
      if (this.musicOn) this.music.start();
      // Aba escondida: pausa todo o som (o jogo também pausa).
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) void this.ctx?.suspend();
        else void this.ctx?.resume();
      });
    }
    if (this.ctx.state !== 'running' && !document.hidden) void this.ctx.resume();
  }

  /** Liga ou desliga a música (o resto do som continua). */
  setMusic(on: boolean): void {
    this.musicOn = on;
    if (!this.music) return;
    if (on) this.music.start();
    else this.music.stop();
  }

  /** Volume da música: 1 nos menus, mais baixo na corrida. */
  setMusicLevel(level: number): void {
    this.musicLevel = level;
    this.music?.setLevel(level);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  setupEngines(count: number): void {
    this.stopEngines();
    if (!this.ctx || !this.master) return;
    this.engineScale = 2 / Math.max(2, count);
    for (let i = 0; i < count; i++) {
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc2.type = 'square';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      osc.start();
      osc2.start();
      this.engines.push({ osc, osc2, filter, gain });
    }
  }

  stopEngines(): void {
    for (const e of this.engines) {
      try {
        e.osc.stop();
        e.osc2.stop();
      } catch {
        /* já parado */
      }
      e.gain.disconnect();
    }
    this.engines = [];
  }

  /** Atualiza o motor `i`: `speed` e `throttle` de 0 a 1. */
  engine(i: number, speed: number, throttle: number): void {
    const e = this.engines[i];
    if (!e || !this.ctx) return;
    const t = this.ctx.currentTime;
    const freq = 70 + 12 * i + speed * 260;
    e.osc.frequency.setTargetAtTime(freq, t, 0.03);
    e.osc2.frequency.setTargetAtTime(freq * 1.505, t, 0.03);
    e.filter.frequency.setTargetAtTime(400 + speed * 1800 + throttle * 600, t, 0.05);
    const vol = speed < 0.01 && throttle < 0.01 ? 0 : (0.05 + 0.1 * speed + 0.04 * throttle) * this.engineScale;
    e.gain.gain.setTargetAtTime(vol, t, 0.05);
  }

  light(): void {
    this.beep(440, 0.18);
  }

  go(): void {
    this.beep(880, 0.45);
  }

  lap(best: boolean): void {
    this.beep(best ? 1320 : 990, 0.08, 0.12, 'triangle');
  }

  crash(): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2500, t);
    filter.frequency.exponentialRampToValueAtTime(200, t + 0.4);
    const gain = this.ctx.createGain();
    gain.gain.value = 0.7;
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t);
    this.beep(110, 0.25, 0.3, 'sawtooth');
  }

  fanfare(): void {
    if (!this.ctx) return;
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.beep(f, 0.22, 0.2, 'triangle'), i * 140));
  }

  private beep(freq: number, dur: number, vol = 0.25, type: OscillatorType = 'square'): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** Meio segundo de ruído branco decrescente, para o som de batida. */
  private makeNoise(): AudioBuffer {
    const ctx = this.ctx as AudioContext;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (seed / 1073741823 - 1) * (1 - i / data.length);
    }
    return buf;
  }
}
