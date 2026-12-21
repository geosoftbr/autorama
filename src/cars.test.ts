import { describe, expect, it } from 'vitest';
import { BODY_COLORS, DEFAULT_LOOKS, colorName, raceLooks, type CarLook } from './cars';

describe('cores dos carros na corrida', () => {
  it('mantém o que os jogadores escolheram', () => {
    const p: CarLook[] = [
      { model: 'formula', body: '#9b5de5', accent: '#141414' },
      { model: 'classico', body: '#f77f00', accent: '#ffd166' },
    ];
    const looks = raceLooks(p, 2);
    expect(looks).toEqual(p);
  });

  it('nunca repete cor, mesmo se os dois jogadores escolheram a mesma', () => {
    const same: CarLook[] = [
      { model: 'formula', body: '#2f80ed', accent: '#ffffff' },
      { model: 'classico', body: '#2f80ed', accent: '#ffffff' },
    ];
    const looks = raceLooks(same, 4);
    expect(new Set(looks.map((l) => l.body)).size).toBe(4);
    expect(looks[0].body).toBe('#2f80ed');
    expect(looks[1].model).toBe('classico');
  });

  it('CPUs recebem cores livres da paleta', () => {
    const looks = raceLooks(DEFAULT_LOOKS.slice(0, 1), 4);
    expect(looks).toHaveLength(4);
    for (const l of looks) expect(BODY_COLORS.some((c) => c.cor === l.body)).toBe(true);
    expect(new Set(looks.map((l) => l.body)).size).toBe(4);
  });

  it('dá nome às cores da paleta', () => {
    expect(colorName('#e63946')).toBe('Vermelho');
    expect(colorName('#123456')).toBe('Carro');
  });
});
