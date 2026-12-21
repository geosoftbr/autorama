/** Parâmetros da física. Unidades: comprimento em unidades de pista, tempo em segundos. */
export interface Physics {
  /** Passo fixo da simulação (s). */
  dt: number;
  /** Velocidade com acelerador a 100%. */
  vMax: number;
  /** Rapidez com que o carro ganha velocidade (1/s). */
  kAcc: number;
  /** Rapidez com que o carro perde velocidade (1/s). */
  kDec: number;
  /** Aceleração lateral máxima antes de sair da pista: v² / raio. */
  latAccel: number;
  /** Tempo fora da pista depois de uma saída (s). */
  penalty: number;
  /** Atrito do voo do carro depois de sair da pista (1/s). */
  flightDrag: number;
}

export const DEFAULT_PHYSICS: Physics = {
  dt: 1 / 120,
  vMax: 420,
  kAcc: 2.2,
  kDec: 3.5,
  latAccel: 550,
  penalty: 1.5,
  flightDrag: 2,
};

/** Velocidade máxima numa curva de raio `radius` (infinita numa reta). */
export function cornerLimit(radius: number, p: Physics = DEFAULT_PHYSICS): number {
  return isFinite(radius) ? Math.sqrt(p.latAccel * radius) : Infinity;
}

/** Nova velocidade após um passo: aproxima-se exponencialmente de acelerador × vMax. */
export function stepSpeed(v: number, throttle: number, p: Physics = DEFAULT_PHYSICS): number {
  const target = Math.min(1, Math.max(0, throttle)) * p.vMax;
  const k = target > v ? p.kAcc : p.kDec;
  return target + (v - target) * Math.exp(-k * p.dt);
}

/** Distância para baixar de `v` até `target` com o acelerador solto. */
export function brakingDistance(v: number, target: number, p: Physics = DEFAULT_PHYSICS): number {
  return v <= target ? 0 : (v - target) / p.kDec;
}
