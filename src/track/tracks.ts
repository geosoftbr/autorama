import type { Level, SegmentDef, TrackDef } from './geometry';

const reta = (length: number, level?: Level): SegmentDef => ({ kind: 'straight', length, level });
const curva = (radius: number, angle: number, level?: Level): SegmentDef => ({ kind: 'arc', radius, angle, level });
/** Troca de faixa: as faixas mudam de lado e se cruzam no meio da peça. */
const troca = (length: number): SegmentDef => ({ kind: 'cross', length });

/** Distância entre faixas vizinhas. */
const GAP = 22;

/** Deslocamentos de `n` faixas centradas na linha central. */
function offsets(n: number): number[] {
  return Array.from({ length: n }, (_, i) => ((n - 1) / 2 - i) * GAP);
}

/*
 * Regra para pistas justas: cada faixa deve virar o mesmo tanto por dentro e por fora.
 * Pistas em oito já são assim. Nas outras, as peças de troca de faixa fazem o equilíbrio.
 * O teste "todas as faixas têm o mesmo comprimento" confere isso.
 */

/**
 * Pista em oito com cruzamento. Cada faixa passa por dentro numa curva e por fora na outra.
 * Com `ponte`, a reta do meio passa por cima e o cruzamento vira viaduto.
 */
export function figureEight(size = 100, { id = 'oito', nome = 'Oito do Cerrado', ponte = false } = {}): TrackDef {
  return {
    id,
    nome,
    start: { x: 0, y: 0, heading: -45 },
    laneOffsets: offsets(2),
    width: GAP * 2,
    segments: [
      reta(size),
      curva(size, 270),
      reta(2 * size, ponte ? 1 : 0),
      curva(size, -270),
      reta(size),
    ],
    startLineAt: size * 0.55,
  };
}

/** Oval simples e rápido; duas trocas de faixa deixam as faixas iguais. */
export function oval(): TrackDef {
  return {
    id: 'oval',
    nome: 'Oval da Represa',
    start: { x: 0, y: 0, heading: 0 },
    laneOffsets: offsets(2),
    width: GAP * 2,
    segments: [reta(110), troca(80), reta(110), curva(110, 180), reta(110), troca(80), reta(110), curva(110, 180)],
    startLineAt: 60,
  };
}

/** Pista técnica: grampos e uma sequência de curvas em S. */
export function serra(): TrackDef {
  return {
    id: 'serra',
    nome: 'Serra da Canastra',
    start: { x: 0, y: 0, heading: 0 },
    laneOffsets: offsets(2),
    width: GAP * 2,
    segments: [
      reta(160),
      curva(70, 180),
      troca(80),
      curva(45, -90),
      curva(45, 90),
      reta(30),
      curva(45, -90),
      curva(45, 90),
      reta(30),
      curva(120, 180),
      troca(80),
      curva(40, -90),
      curva(40, 90),
    ],
    startLineAt: 90,
  };
}

/** Oito grande de 4 faixas, com laços em forma de quadrado arredondado. */
export function circuitoGrande(): TrackDef {
  const laco = (lado: number): SegmentDef[] => [
    curva(100, 90 * lado),
    reta(100),
    curva(100, 90 * lado),
    reta(100),
    curva(100, 90 * lado),
  ];
  return {
    id: 'grande',
    nome: 'Circuito Grande',
    start: { x: 0, y: 0, heading: -45 },
    laneOffsets: offsets(4),
    width: GAP * 4,
    segments: [reta(200), ...laco(1), reta(400), ...laco(-1), reta(200)],
    startLineAt: 110,
  };
}

export const TRACKS: TrackDef[] = [
  figureEight(),
  oval(),
  serra(),
  figureEight(120, { id: 'viaduto', nome: 'Viaduto', ponte: true }),
  circuitoGrande(),
];
