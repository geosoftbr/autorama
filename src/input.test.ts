import { describe, expect, it } from 'vitest';
import { ForceGauge } from './input';

/** Simula um dedo: uma sequência de leituras do início ao fim do toque. */
function press(g: ForceGauge, samples: { pressure?: number; size?: number }[]): (number | null)[] {
  const t = g.begin();
  const out = samples.map((s) => g.sample(t, s));
  g.end(t);
  return out;
}

describe('força do dedo', () => {
  it('pelo tamanho do toque: leve dá 0%, apertar forte chega a 100%', () => {
    const g = new ForceGauge();
    // iPhone sem sensor de força: pressão 0, só o tamanho do contato varia.
    const ramp = [20, 20, 22, 25, 28, 31, 34, 34, 34, 34, 34, 34].map((size) => ({ pressure: 0, size }));
    const out = press(g, ramp);
    expect(out[0]).toBe(0);
    expect(out[out.length - 1]).toBe(1);
    expect(g.status()).toBe('tamanho');
  });

  it('acelerador cresce com a força', () => {
    const g = new ForceGauge();
    press(g, [20, 26, 32].map((size) => ({ size })));
    const t = g.begin();
    const values = [20, 23, 26, 29, 32].map((size) => {
      let v = 0;
      for (let k = 0; k < 6; k++) v = g.sample(t, { size }) ?? -1; // segura cada força um instante
      return v;
    });
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1]);
    expect(values[0]).toBe(0);
    expect(values[values.length - 1]).toBe(1);
  });

  it('prefere a pressão quando o aparelho mede de verdade', () => {
    const g = new ForceGauge();
    press(g, [0.1, 0.3, 0.6, 0.8].map((pressure) => ({ pressure, size: 20 })));
    expect(g.status()).toBe('pressao');
    const t = g.begin();
    let v = 0;
    for (let k = 0; k < 8; k++) v = g.sample(t, { pressure: 0.8, size: 20 }) ?? -1;
    expect(v).toBe(1);
  });

  it('pressão fixa (valor de enfeite) não conta como força', () => {
    const g = new ForceGauge();
    for (let k = 0; k < 3; k++) press(g, [{ pressure: 0.5 }, { pressure: 0.5 }, { pressure: 0.5 }]);
    expect(g.status()).toBe('indisponivel');
    const t = g.begin();
    expect(g.sample(t, { pressure: 0.5 })).toBeNull(); // volta para a altura do dedo
  });

  it('um tremor pequeno não vira acelerador cheio', () => {
    const g = new ForceGauge();
    press(g, [20, 21, 20, 21].map((size) => ({ size })));
    const t = g.begin();
    let v = 0;
    for (let k = 0; k < 10; k++) v = g.sample(t, { size: 21 }) ?? -1;
    expect(v).toBeLessThan(0.3);
  });

  it('a calibração sobrevive a salvar e carregar', () => {
    const g = new ForceGauge();
    press(g, [20, 25, 30, 34].map((size) => ({ size })));
    const copy = new ForceGauge();
    copy.load(JSON.parse(JSON.stringify(g)));
    expect(copy.status()).toBe('tamanho');
    expect(copy.ranges.tamanho).toEqual(g.ranges.tamanho);
    copy.load({ ranges: { tamanho: { lo: 'x' } }, live: 3 }); // lixo não quebra nada
    expect(copy.status()).toBe('tamanho');
  });
});
