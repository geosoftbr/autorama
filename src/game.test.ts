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

  it.each(TRACKS.map((d) => [d.nome, d] as const))('%s: todas as faixas têm o mesmo comprimento', (_, def) => {
    const lanes = buildTrack(def).lanes;
    for (const lane of lanes) expect(lane.length).toBeCloseTo(lanes[0].length, 6);
  });

  it.each(TRACKS.map((d) => [d.nome, d] as const))('%s: a largada fica numa reta, igual em todas as faixas', (_, def) => {
    const t = buildTrack(def);
    for (const lane of t.lanes) {
      const seg = segmentAt(lane, def.startLineAt);
      expect(seg.kind).toBe('straight');
      expect(seg.s0).toBe(0);
    }
  });

  it('acha os cruzamentos de cada pista', () => {
    const count = (id: string) => {
      const t = buildTrack(TRACKS.find((d) => d.id === id)!);
      return { chao: t.crossings.filter((c) => !c.bridge).length, ponte: t.crossings.filter((c) => c.bridge).length };
    };
    expect(count('oito')).toEqual({ chao: 2, ponte: 0 });
    expect(count('oval')).toEqual({ chao: 2, ponte: 0 });
    expect(count('viaduto')).toEqual({ chao: 0, ponte: 2 });
    expect(count('grande')).toEqual({ chao: 12, ponte: 0 });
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

describe('posições', () => {
  it('ordena por quem terminou primeiro e depois por distância', () => {
    const t = buildTrack(TRACKS.find((d) => d.id === 'grande')!);
    const race = new Race(t, { totalLaps: 3, cars: 4 });
    const cars = race.state.cars;
    cars[0].s = 100;
    cars[1].s = 300;
    cars[2].s = 200;
    cars[3].s = 50;
    expect(race.standings()).toEqual([1, 2, 0, 3]);
    cars[3].finishedTick = 900;
    cars[0].finishedTick = 950;
    expect(race.standings()).toEqual([3, 0, 1, 2]);
  });

  it('corrida de 4 CPUs na pista de 4 faixas termina com um vencedor em 1º', () => {
    const t = buildTrack(TRACKS.find((d) => d.id === 'grande')!);
    const race = new Race(t, { totalLaps: 2, cars: 4 });
    const levels: Difficulty[] = ['facil', 'medio', 'dificil', 'medio'];
    const cpus = levels.map((d, i) => new CpuDriver(race, i, d, 11 + i));
    run(race, () => cpus.map((c) => c.read()), 400);
    expect(race.state.phase).toBe('finished');
    expect(race.standings()[0]).toBe(race.state.winner);
  });
});

describe('batidas', () => {
  /** Corrida já largada com os dois carros parados em cima do mesmo cruzamento. */
  function atCrossing(trackId: string, collisions = true) {
    const t = buildTrack(TRACKS.find((d) => d.id === trackId)!);
    const race = new Race(t, { totalLaps: 5, cars: 2, collisions });
    while (race.state.phase === 'countdown') race.step([0, 0]);
    const c = t.crossings.find((x) => x.laneA === 0 && x.laneB === 1)!;
    const [a, b] = race.state.cars;
    a.s = c.sA - t.def.startLineAt + t.lanes[0].length;
    b.s = c.sB - t.def.startLineAt + t.lanes[1].length;
    a.immuneUntilS = b.immuneUntilS = 0;
    return race;
  }

  it('dois carros juntos no cruzamento saem da pista', () => {
    const race = atCrossing('oito');
    race.step([0, 0]);
    expect(race.state.events.filter((e) => e.type === 'crash' && e.cause === 'batida')).toHaveLength(2);
    expect(race.state.cars.every((c) => c.off)).toBe(true);
  });

  it('não batem com a opção desligada', () => {
    const race = atCrossing('oito', false);
    race.step([0, 0]);
    expect(race.state.cars.some((c) => c.off)).toBe(false);
  });

  it('não batem na ponte', () => {
    const t = buildTrack(TRACKS.find((d) => d.id === 'viaduto')!);
    const race = new Race(t, { totalLaps: 5, cars: 2 });
    while (race.state.phase === 'countdown') race.step([0, 0]);
    const c = t.crossings[0];
    const cars = race.state.cars;
    cars[c.laneA].s = c.sA - t.def.startLineAt + t.lanes[0].length;
    cars[c.laneB].s = c.sB - t.def.startLineAt + t.lanes[0].length;
    race.step([0, 0]);
    expect(cars.some((car) => car.off)).toBe(false);
  });

  it('depois de bater, os dois voltam e não batem de novo no mesmo lugar', () => {
    const race = atCrossing('oito');
    const crashes = () => race.state.cars.reduce((n, c) => n + c.crashes, 0);
    race.step([0, 0]);
    expect(crashes()).toBe(2);
    for (let i = 0; i < 3 / P.dt; i++) race.step([0.3, 0.3]);
    expect(crashes()).toBe(2);
    expect(race.state.cars.every((c) => !c.off && c.v > 0)).toBe(true);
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

  it.each(TRACKS.map((d) => [d.nome, d] as const))('%s: a CPU difícil termina sem sair', (_, def) => {
    const race = new Race(buildTrack(def), { totalLaps: 2, cars: 2, collisions: false });
    const cpu = new CpuDriver(race, 1, 'dificil', 3);
    run(race, () => [0, cpu.read()], 400);
    expect(race.state.cars[1].laps).toBe(2);
    expect(race.state.cars[1].crashes).toBe(0);
  });

  it('o difícil é mais rápido que o fácil', () => {
    expect(cpuRace('dificil').finishedTick!).toBeLessThan(cpuRace('facil').finishedTick!);
  });
});
