import { describe, expect, it } from 'vitest';
import { CpuDriver, type Difficulty } from './ai';
import { DEFAULT_PHYSICS as P, cornerLimit, stepSpeed } from './physics';
import { Race } from './race';
import { buildTrack, poseAt, segmentAt } from './track/geometry';
import { TRACKS, figureEight } from './track/tracks';

const track = buildTrack(figureEight());

/** Roda a corrida até acabar (ou até `maxSeconds`), com um acelerador por carro. */
function run(race: Race, throttles: () => number[], maxSeconds = 300) {
  const events = [];
  for (let i = 0; i < maxSeconds / P.dt && race.state.phase !== 'finished'; i++) {
    race.step(throttles());
    events.push(...race.state.events);
  }
  return events;
}

describe('pista', () => {
  it('todas as pistas fecham o circuito em todas as faixas', () => {
    for (const def of TRACKS) {
      for (const lane of buildTrack(def).lanes) {
        const a = poseAt(lane, 0);
        const b = poseAt(lane, lane.length - 1e-6);
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-3);
      }
    }
  });

  it('no oito, as duas faixas têm o mesmo comprimento', () => {
    const [a, b] = track.lanes;
    expect(a.length).toBeCloseTo(b.length, 6);
  });

  it('segmentAt dá a volta na pista', () => {
    const lane = track.lanes[0];
    expect(segmentAt(lane, 10)).toBe(segmentAt(lane, 10 + lane.length));
    expect(segmentAt(lane, -5)).toBe(segmentAt(lane, lane.length - 5));
  });
});

describe('física', () => {
  it('limite de curva é infinito na reta e cresce com o raio', () => {
    expect(cornerLimit(Infinity)).toBe(Infinity);
    expect(cornerLimit(200)).toBeGreaterThan(cornerLimit(100));
  });

  it('a velocidade se aproxima de acelerador × vMax sem passar', () => {
    let v = 0;
    for (let i = 0; i < 2000; i++) v = stepSpeed(v, 0.5);
    expect(v).toBeCloseTo(0.5 * P.vMax, 3);
    expect(v).toBeLessThanOrEqual(0.5 * P.vMax);
  });
});

describe('corrida', () => {
  it('ninguém anda antes do verde', () => {
    const race = new Race(track, { totalLaps: 1, cars: 2 });
    for (let i = 0; i < race.state.startTick - 1; i++) race.step([1, 1]);
    expect(race.state.phase).toBe('countdown');
    expect(race.state.cars.every((c) => c.s === 0)).toBe(true);
    race.step([1, 1]);
    expect(race.state.phase).toBe('racing');
  });

  it('com acelerador moderado completa as voltas sem sair', () => {
    const race = new Race(track, { totalLaps: 3, cars: 2 });
    const events = run(race, () => [0.5, 0.45]);
    expect(race.state.phase).toBe('finished');
    expect(race.state.winner).toBe(0);
    expect(race.state.cars.map((c) => c.crashes)).toEqual([0, 0]);
    expect(events.filter((e) => e.type === 'lap' && e.car === 0)).toHaveLength(3);
  });

  it('a fundo, o carro sai da pista e volta depois da penalidade', () => {
    const race = new Race(track, { totalLaps: 1, cars: 1 });
    const events = run(race, () => [1], 30);
    expect(events.some((e) => e.type === 'crash')).toBe(true);
    expect(events.some((e) => e.type === 'back')).toBe(true);
  });

  it('é determinística', () => {
    const a = new Race(track, { totalLaps: 2, cars: 2 });
    const b = new Race(track, { totalLaps: 2, cars: 2 });
    let t = 0;
    const pattern = () => [0.4 + 0.3 * Math.sin(t / 50), 0.5 + 0.2 * Math.cos(t++ / 70)];
    t = 0;
    run(a, pattern);
    t = 0;
    run(b, pattern);
    expect(a.state).toEqual(b.state);
  });
});

describe('CPU', () => {
  function cpuRace(difficulty: Difficulty) {
    const race = new Race(track, { totalLaps: 3, cars: 2 });
    const cpu = new CpuDriver(race, 1, difficulty, 7);
    run(race, () => [0, cpu.read()], 400);
    return race.state.cars[1];
  }

  it.each(['facil', 'medio', 'dificil'] as Difficulty[])('no nível %s termina sem sair da pista', (d) => {
    const car = cpuRace(d);
    expect(car.laps).toBe(3);
    expect(car.crashes).toBe(0);
  });

  it('o difícil é mais rápido que o fácil', () => {
    expect(cpuRace('dificil').finishedTick!).toBeLessThan(cpuRace('facil').finishedTick!);
  });
});
