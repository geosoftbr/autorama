import type { TrackDef } from './geometry';

/**
 * Pista em oito com cruzamento. Cada faixa passa por dentro numa curva e por fora na outra,
 * então as duas têm o mesmo comprimento.
 */
export function figureEight(size = 100, laneGap = 22): TrackDef {
  return {
    id: 'oito',
    nome: 'Oito do Cerrado',
    start: { x: 0, y: 0, heading: -45 },
    laneOffsets: [laneGap / 2, -laneGap / 2],
    width: laneGap * 2,
    segments: [
      { kind: 'straight', length: size },
      { kind: 'arc', radius: size, angle: 270 },
      { kind: 'straight', length: 2 * size },
      { kind: 'arc', radius: size, angle: -270 },
      { kind: 'straight', length: size },
    ],
    startLineAt: size * 0.55,
  };
}

export const TRACKS: TrackDef[] = [figureEight()];
