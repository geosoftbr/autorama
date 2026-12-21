import { DEFAULT_PHYSICS, cornerLimit, stepSpeed, type Physics } from './physics';
import { poseAt, segmentAt, wrap, type Pose, type Track } from './track/geometry';

/** Intervalo entre as luzes do semáforo (s). */
export const LIGHT_INTERVAL = 0.75;

/** Dois carros batem se ambos estiverem a menos disto do ponto de cruzamento. */
export const COLLISION_RANGE = 14;

export interface OffTrack {
  /** Tick em que saiu da pista. */
  tick: number;
  x0: number;
  y0: number;
  heading0: number;
  v0: number;
  spinDir: number;
}

export interface CarState {
  lane: number;
  /** Distância percorrida desde a largada. */
  s: number;
  v: number;
  throttle: number;
  off: OffTrack | null;
  laps: number;
  lapStartTick: number;
  lastLapTicks: number | null;
  bestLapTicks: number | null;
  finishedTick: number | null;
  crashes: number;
  /** Ao voltar à pista, o carro não bate em ninguém até passar desta distância. */
  immuneUntilS: number;
}

export type RaceEvent =
  | { type: 'light'; n: number }
  | { type: 'go' }
  | { type: 'crash'; car: number; cause: 'curva' | 'batida' }
  | { type: 'back'; car: number }
  | { type: 'lap'; car: number; ticks: number; best: boolean }
  | { type: 'finish'; winner: number };

export type Phase = 'countdown' | 'racing' | 'finished';

export interface RaceState {
  tick: number;
  phase: Phase;
  totalLaps: number;
  startTick: number;
  cars: CarState[];
  winner: number | null;
  /** Luzes vermelhas acesas (0–3); -1 = verde. */
  lights: number;
  /** Eventos do último passo. */
  events: RaceEvent[];
}

export interface RaceOptions {
  totalLaps: number;
  cars: number;
  physics?: Physics;
  /** Carros que se encontram num cruzamento saem da pista. Padrão: sim. */
  collisions?: boolean;
}

export interface CarPose extends Pose {
  off: boolean;
}

/** Simulação de uma corrida, em passos fixos de `physics.dt`. Determinística. */
export class Race {
  readonly p: Physics;
  readonly state: RaceState;
  readonly collisions: boolean;

  constructor(readonly track: Track, opts: RaceOptions) {
    this.p = opts.physics ?? DEFAULT_PHYSICS;
    this.collisions = opts.collisions ?? true;
    if (opts.cars > track.lanes.length) throw new Error('Mais carros que faixas');
    this.state = {
      tick: 0,
      phase: 'countdown',
      totalLaps: opts.totalLaps,
      startTick: Math.round((4 * LIGHT_INTERVAL) / this.p.dt),
      cars: Array.from({ length: opts.cars }, (_, i) => ({
        lane: i,
        s: 0,
        v: 0,
        throttle: 0,
        off: null,
        laps: 0,
        lapStartTick: 0,
        lastLapTicks: null,
        bestLapTicks: null,
        finishedTick: null,
        crashes: 0,
        immuneUntilS: 0,
      })),
      winner: null,
      lights: 0,
      events: [],
    };
  }

  /** Posição do carro na faixa, contando a partir da origem da faixa. */
  laneS(car: CarState): number {
    return this.track.def.startLineAt + car.s;
  }

  /** Velocidade-limite `ahead` unidades à frente do carro. */
  limitAt(car: CarState, ahead = 0): number {
    const lane = this.track.lanes[car.lane];
    return cornerLimit(segmentAt(lane, this.laneS(car) + ahead).radius, this.p);
  }

  /** Avança um passo. `throttles[i]` é o acelerador do carro i (0–1). */
  step(throttles: number[]): void {
    const st = this.state;
    const p = this.p;
    st.events = [];
    st.tick++;

    if (st.phase === 'countdown') {
      const lit = Math.min(3, Math.floor((st.tick * p.dt) / LIGHT_INTERVAL));
      if (st.tick >= st.startTick) {
        st.phase = 'racing';
        st.lights = -1;
        for (const car of st.cars) car.lapStartTick = st.tick;
        st.events.push({ type: 'go' });
      } else if (lit !== st.lights) {
        st.lights = lit;
        if (lit > 0) st.events.push({ type: 'light', n: lit });
      }
      for (const car of st.cars) car.throttle = 0;
      return;
    }

    if (st.phase === 'finished') {
      // Os carros desaceleram sozinhos depois da bandeirada.
      for (const car of st.cars) {
        car.throttle = 0;
        if (!car.off) {
          car.v = stepSpeed(car.v, 0, p);
          car.s += car.v * p.dt;
        }
      }
      return;
    }

    st.cars.forEach((car, i) => {
      car.throttle = Math.min(1, Math.max(0, throttles[i] ?? 0));

      if (car.off) {
        if ((st.tick - car.off.tick) * p.dt >= p.penalty) {
          car.off = null;
          car.v = 0;
          car.immuneUntilS = car.s + 2 * COLLISION_RANGE;
          st.events.push({ type: 'back', car: i });
        }
        return;
      }

      car.v = stepSpeed(car.v, car.throttle, p);
      const lane = this.track.lanes[car.lane];
      const lapsBefore = Math.floor(car.s / lane.length);
      car.s += car.v * p.dt;

      const seg = segmentAt(lane, this.laneS(car));
      if (car.v > cornerLimit(seg.radius, p)) this.knockOff(i, seg.dir || 1, 'curva');

      const lapsNow = Math.floor(car.s / lane.length);
      if (lapsNow > lapsBefore) {
        car.laps = lapsNow;
        const ticks = st.tick - car.lapStartTick;
        const best = car.bestLapTicks === null || ticks < car.bestLapTicks;
        car.lastLapTicks = ticks;
        if (best) car.bestLapTicks = ticks;
        car.lapStartTick = st.tick;
        st.events.push({ type: 'lap', car: i, ticks, best });
        if (lapsNow >= st.totalLaps && car.finishedTick === null) {
          car.finishedTick = st.tick;
          if (st.winner === null) {
            st.winner = i;
            st.phase = 'finished';
            st.events.push({ type: 'finish', winner: i });
          }
        }
      }
    });

    if (this.collisions && st.phase === 'racing') this.checkCollisions();
  }

  /** Tira o carro da pista: ele voa na direção em que estava e gira. */
  private knockOff(i: number, spinDir: number, cause: 'curva' | 'batida'): void {
    const st = this.state;
    const car = st.cars[i];
    const pose = poseAt(this.track.lanes[car.lane], this.laneS(car));
    car.off = { tick: st.tick, x0: pose.x, y0: pose.y, heading0: pose.heading, v0: car.v, spinDir };
    car.crashes++;
    car.v = 0;
    st.events.push({ type: 'crash', car: i, cause });
  }

  /** Dois carros no mesmo cruzamento ao mesmo tempo: os dois saem. */
  private checkCollisions(): void {
    const cars = this.state.cars;
    const byLane = new Map(cars.map((c, i) => [c.lane, i]));
    const near = (i: number, s: number) => {
      const car = cars[i];
      const len = this.track.lanes[car.lane].length;
      const d = wrap(this.laneS(car) - s + len / 2, len) - len / 2;
      return !car.off && car.s >= car.immuneUntilS && Math.abs(d) < COLLISION_RANGE;
    };
    for (const c of this.track.crossings) {
      if (c.bridge) continue;
      const a = byLane.get(c.laneA);
      const b = byLane.get(c.laneB);
      if (a === undefined || b === undefined) continue;
      if (near(a, c.sA) && near(b, c.sB)) {
        this.knockOff(a, 1, 'batida');
        this.knockOff(b, -1, 'batida');
      }
    }
  }

  /** Onde desenhar o carro: na faixa, ou voando depois de sair. */
  carPose(i: number): CarPose {
    const car = this.state.cars[i];
    if (car.off) return { ...flightPose(car.off, (this.state.tick - car.off.tick) * this.p.dt, this.p), off: true };
    return { ...poseAt(this.track.lanes[car.lane], this.laneS(car)), off: false };
  }

  /**
   * Ordem dos carros na corrida (índices, do primeiro ao último):
   * quem terminou primeiro na frente; depois, quem andou mais.
   */
  standings(): number[] {
    const cars = this.state.cars;
    return cars
      .map((_, i) => i)
      .sort((a, b) => {
        const fa = cars[a].finishedTick ?? Infinity;
        const fb = cars[b].finishedTick ?? Infinity;
        if (fa !== fb) return fa - fb;
        return cars[b].s - cars[a].s || a - b;
      });
  }

  /** Tempo de corrida desde o verde (s). */
  raceTime(): number {
    return Math.max(0, this.state.tick - this.state.startTick) * this.p.dt;
  }
}

/** Trajetória do carro depois de sair da pista: segue reto, girando e freando. */
export function flightPose(off: OffTrack, t: number, p: Physics = DEFAULT_PHYSICS): Pose {
  const k = p.flightDrag;
  const decay = (1 - Math.exp(-k * t)) / k;
  const dist = off.v0 * decay;
  const spin = off.spinDir * (off.v0 / 60) * decay * 4;
  return {
    x: off.x0 + Math.cos(off.heading0) * dist,
    y: off.y0 + Math.sin(off.heading0) * dist,
    heading: off.heading0 + spin,
  };
}
