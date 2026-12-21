import { brakingDistance } from './physics';
import type { Controller } from './input';
import type { Race } from './race';

export type Difficulty = 'facil' | 'medio' | 'dificil';

interface Profile {
  /** Fração da velocidade-limite que a CPU usa. */
  margem: number;
  /** Quanto a margem oscila. */
  ruido: number;
  /** Atraso do acelerador, em passos de simulação. */
  reacao: number;
}

export const AI_PROFILES: Record<Difficulty, Profile> = {
  facil: { margem: 0.75, ruido: 0.05, reacao: 14 },
  medio: { margem: 0.85, ruido: 0.03, reacao: 8 },
  dificil: { margem: 0.93, ruido: 0.015, reacao: 3 },
};

/** Gerador pseudoaleatório pequeno e determinístico (variante do mulberry32). */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Piloto da CPU: olha a pista à frente e solta o acelerador a tempo de cada curva. */
export class CpuDriver implements Controller {
  private ruido = 0;
  private hist: number[] = [];
  private readonly perfil: Profile;
  private readonly rand: () => number;

  constructor(
    private readonly race: Race,
    private readonly carIndex: number,
    difficulty: Difficulty,
    seed = 42,
  ) {
    this.perfil = AI_PROFILES[difficulty];
    this.rand = seededRandom(seed);
  }

  read(): number {
    const { race } = this;
    const car = race.state.cars[this.carIndex];
    const p = race.p;

    this.ruido = this.ruido * 0.995 + (this.rand() - 0.5) * 0.004;
    const margem = this.perfil.margem * (1 + Math.max(-1, Math.min(1, this.ruido * 20)) * this.perfil.ruido);

    let alvo = Math.min(race.limitAt(car) * margem, p.vMax);

    // Pior caso durante o atraso de reação: acelerador a fundo.
    const tReacao = this.perfil.reacao * p.dt;
    const vPior = p.vMax + (car.v - p.vMax) * Math.exp(-p.kAcc * tReacao);
    const distReacao = vPior * tReacao;
    for (let ahead = 5; ahead < 260; ahead += 5) {
      const limite = race.limitAt(car, ahead) * margem;
      if (limite < vPior && brakingDistance(vPior, limite, p) + distReacao + 6 >= ahead) {
        alvo = Math.min(alvo, limite);
      }
    }

    const throttle = car.v > alvo ? 0 : Math.min(1, Math.max(0, alvo / p.vMax + (alvo - car.v) * 0.004));
    this.hist.push(throttle);
    return this.hist.length > this.perfil.reacao ? (this.hist.shift() as number) : 0;
  }
}
