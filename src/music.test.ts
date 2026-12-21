import { describe, expect, it } from 'vitest';
import { CHORDS, DRUM_BARS, MELODY, STEPS_PER_BAR, chordNotes, freq, midi, parseBar } from './music';

describe('música', () => {
  it('notas viram as frequências certas', () => {
    expect(midi('A4')).toBe(69);
    expect(freq(midi('A4'))).toBeCloseTo(440);
    expect(midi('G#4')).toBe(68);
    expect(freq(midi('C5'))).toBeCloseTo(523.25, 1);
  });

  it('todo compasso tem 16 passos e notas válidas', () => {
    expect(MELODY.length).toBe(16);
    expect(CHORDS.length).toBe(MELODY.length);
    expect(DRUM_BARS.length).toBe(MELODY.length);
    for (const bar of MELODY) {
      const notes = parseBar(bar);
      expect(notes.length).toBeGreaterThan(0);
      for (const n of notes) expect(n.step + n.len).toBeLessThanOrEqual(STEPS_PER_BAR);
    }
    for (const d of DRUM_BARS) expect(d.split(' ')).toHaveLength(STEPS_PER_BAR);
    for (const c of CHORDS) expect(chordNotes(c).arp).toHaveLength(4);
  });

  it('segurar a nota soma a duração', () => {
    expect(parseBar('E5 - - . G5 . . . . . . . . . . .')).toEqual([
      { step: 0, midi: midi('E5'), len: 3 },
      { step: 4, midi: midi('G5'), len: 1 },
    ]);
  });

  it('a melodia fica numa faixa agradável', () => {
    const all = MELODY.flatMap(parseBar).map((n) => n.midi);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(midi('G4'));
    expect(Math.max(...all)).toBeLessThanOrEqual(midi('E6'));
  });
});
