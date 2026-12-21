/**
 * Tema do jogo em estilo 8 bits, sintetizado na hora (nada de arquivo de áudio).
 * Composição original: lá menor, 150 bpm, 16 compassos que se repetem.
 *
 * Cada compasso tem 16 passos (semicolcheias). Na melodia:
 * `E5` toca a nota, `-` segura a anterior, `.` é silêncio.
 */

export const BPM = 150;
export const STEPS_PER_BAR = 16;
/** Duração de um passo (semicolcheia), em segundos. */
export const STEP = 60 / BPM / 4;

// Parte A: o refrão que gruda. Parte B: sobe uma oitava e acelera a bateria.
const A_MELODY = [
  'E5 . E5 . G5 . E5 . D5 - C5 - D5 - . .',
  'C5 . C5 . F5 . C5 . A4 - G4 - A4 - . .',
  'E5 . E5 . G5 . E5 . G5 - A5 - G5 - E5 -',
  'D5 - - - B4 - - - D5 . G5 - - - . .',
  'E5 . E5 . G5 . E5 . D5 - C5 - D5 - . .',
  'C5 . C5 . F5 . C5 . A4 - G4 - A4 - . .',
  'B4 . B4 . D5 . G5 . F5 - E5 - D5 - B4 -',
  'G#4 - - - B4 - - - E5 - - - . . . .',
];
const B_MELODY = [
  'A5 . A5 . G5 . F5 . G5 . A5 . C6 - A5 -',
  'G5 . G5 . F5 . D5 . F5 . G5 . B5 - G5 -',
  'E5 . A5 . C6 . A5 . E6 - - - D6 - C6 -',
  'B5 - A5 - - - - - E5 . A5 . B5 . C6 .',
  'A5 . A5 . G5 . F5 . G5 . A5 . C6 - A5 -',
  'B5 . B5 . A5 . G5 . A5 . B5 . D6 - B5 -',
  'G#5 - - - E5 - - - B4 . E5 . G#5 . B5 .',
  'E6 - - - D6 - - - B5 - - - G#5 - - -',
];

export const MELODY = [...A_MELODY, ...B_MELODY];
/** Acorde de cada compasso (baixo e arpejo). */
export const CHORDS = ['Am', 'F', 'C', 'G', 'Am', 'F', 'G', 'E', 'F', 'G', 'Am', 'Am', 'F', 'G', 'E', 'E'];

const CHORD_NOTES: Record<string, string[]> = {
  Am: ['A', 'C', 'E'],
  F: ['F', 'A', 'C'],
  C: ['C', 'E', 'G'],
  G: ['G', 'B', 'D'],
  E: ['E', 'G#', 'B'],
};

/** Bateria: `k` bumbo, `s` caixa, `h` chimbal, `.` nada. */
const DRUMS = {
  a: 'k . h . s . h . k . k h s . h .',
  aFill: 'k . h . s . h . k . k h s s s s',
  b: 'k . h h s . k h k . h h s . h h',
  bFill: 'k . h h s . k h k . s s s s s s',
};
export const DRUM_BARS = [
  ...Array(7).fill(DRUMS.a), DRUMS.aFill,
  ...Array(7).fill(DRUMS.b), DRUMS.bFill,
] as string[];

const SEMITONE: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };

/** Número MIDI de uma nota como `G#4`. */
export function midi(note: string): number {
  const m = /^([A-G]#?)(\d)$/.exec(note);
  if (!m) throw new Error(`nota inválida: ${note}`);
  return 12 * (Number(m[2]) + 1) + SEMITONE[m[1]];
}

export const freq = (m: number) => 440 * 2 ** ((m - 69) / 12);

export interface NoteEvent {
  step: number;
  midi: number;
  /** Duração em passos. */
  len: number;
}

/** Lê um compasso de melodia. */
export function parseBar(bar: string): NoteEvent[] {
  const tokens = bar.trim().split(/\s+/);
  if (tokens.length !== STEPS_PER_BAR) throw new Error(`compasso com ${tokens.length} passos: ${bar}`);
  const events: NoteEvent[] = [];
  tokens.forEach((tok, step) => {
    if (tok === '-') {
      if (events.length) events[events.length - 1].len++;
    } else if (tok !== '.') {
      events.push({ step, midi: midi(tok), len: 1 });
    }
  });
  return events;
}

/** Notas do arpejo (oitava 4) e a fundamental do baixo (oitava 2) de um acorde. */
export function chordNotes(chord: string): { arp: number[]; bass: number } {
  const names = CHORD_NOTES[chord];
  if (!names) throw new Error(`acorde desconhecido: ${chord}`);
  const root = midi(names[0] + '4');
  const arp = names.map((n) => {
    let m = midi(n + '4');
    while (m < root) m += 12;
    return m;
  });
  return { arp: [...arp, root + 12], bass: root - 24 };
}

/** Onda pulso, o timbre típico dos videogames antigos. `duty` 0,5 = quadrada. */
function pulseWave(ctx: AudioContext, duty: number): PeriodicWave {
  const n = 32;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
  return ctx.createPeriodicWave(real, imag);
}

/** Toca o tema em laço, agendando as notas um pouco à frente para não engasgar. */
export class Music {
  private readonly out: GainNode;
  private readonly lead: PeriodicWave;
  private readonly thin: PeriodicWave;
  private readonly noise: AudioBuffer;
  private readonly melody = MELODY.map(parseBar);
  private readonly chords = CHORDS.map(chordNotes);
  private timer: number | null = null;
  private step = 0;
  private nextTime = 0;
  private level = 1;

  constructor(private readonly ctx: AudioContext, destination: AudioNode) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(destination);
    this.lead = pulseWave(ctx, 0.25);
    this.thin = pulseWave(ctx, 0.125);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    let seed = 987654321;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = seed / 1073741823 - 1;
    }
  }

  get playing(): boolean {
    return this.timer !== null;
  }

  start(): void {
    if (this.timer !== null) return;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(this.schedule, 25);
    this.schedule();
    this.setLevel(this.level);
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
  }

  /** Volume da música (1 no menu, mais baixo durante a corrida para ouvir os motores). */
  setLevel(level: number): void {
    this.level = level;
    this.out.gain.setTargetAtTime(this.timer === null ? 0 : 0.55 * level, this.ctx.currentTime, 0.25);
  }

  private schedule = (): void => {
    const now = this.ctx.currentTime;
    // Voltando de uma pausa longa: recomeça do ponto atual em vez de despejar notas atrasadas.
    if (this.nextTime < now - 0.2) this.nextTime = now + 0.05;
    while (this.nextTime < now + 0.15) {
      this.playStep(this.step, this.nextTime);
      this.step = (this.step + 1) % (MELODY.length * STEPS_PER_BAR);
      this.nextTime += STEP;
    }
  };

  private playStep(g: number, t: number): void {
    const bar = Math.floor(g / STEPS_PER_BAR);
    const s = g % STEPS_PER_BAR;

    for (const ev of this.melody[bar]) {
      if (ev.step === s) this.tone(this.lead, freq(ev.midi), t, ev.len * STEP * 0.92, 0.16, true);
    }

    const chord = this.chords[bar];
    this.tone(this.thin, freq(chord.arp[s % 4]), t, STEP * 0.8, 0.045);
    if (s % 2 === 0) {
      const octave = (s / 2) % 2 === 1 ? 12 : 0; // baixo "bombando" entre duas oitavas
      this.tone('triangle', freq(chord.bass + octave), t, STEP * 1.6, 0.32);
    }

    switch (DRUM_BARS[bar].split(' ')[s]) {
      case 'k':
        this.kick(t);
        break;
      case 's':
        this.snare(t);
        break;
      case 'h':
        this.hat(t);
        break;
    }
  }

  private tone(wave: PeriodicWave | OscillatorType, f: number, t: number, dur: number, vol: number, vibrato = false): void {
    const osc = this.ctx.createOscillator();
    if (typeof wave === 'string') osc.type = wave as OscillatorType;
    else osc.setPeriodicWave(wave);
    osc.frequency.value = f;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.setValueAtTime(vol * 0.8, t + Math.min(dur, 0.06));
    g.gain.linearRampToValueAtTime(0, t + dur);
    osc.connect(g).connect(this.out);
    // Notas longas ganham um vibrato leve, como nos cartuchos.
    if (vibrato && dur > STEP * 3) {
      const lfo = this.ctx.createOscillator();
      const depth = this.ctx.createGain();
      lfo.frequency.value = 6;
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(f * 0.012, t + dur * 0.6);
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.02);
    }
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private kick(t: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  private snare(t: number): void {
    this.noiseHit(t, 1800, 0.13, 0.3);
    this.tone('triangle', 190, t, 0.05, 0.15);
  }

  private hat(t: number): void {
    this.noiseHit(t, 7000, 0.035, 0.09);
  }

  private noiseHit(t: number, cutoff: number, dur: number, vol: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}
