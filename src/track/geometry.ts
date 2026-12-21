export const DEG = Math.PI / 180;

export interface Pose {
  x: number;
  y: number;
  /** Direção em radianos. */
  heading: number;
}

/** Peça da pista: reta, ou curva com ângulo em graus (positivo = vira no sentido horário da tela). */
export type SegmentDef =
  | { kind: 'straight'; length: number }
  | { kind: 'arc'; radius: number; angle: number };

export interface TrackDef {
  id: string;
  nome: string;
  /** Posição inicial da linha central; heading em graus. */
  start: { x: number; y: number; heading: number };
  /** Deslocamento lateral de cada faixa em relação à linha central. */
  laneOffsets: number[];
  /** Largura total do asfalto. */
  width: number;
  segments: SegmentDef[];
  /** Distância, ao longo da faixa, da largada/chegada. */
  startLineAt: number;
}

export interface LaneSegment {
  kind: 'straight' | 'arc';
  /** Distância acumulada no início do trecho. */
  s0: number;
  length: number;
  start: Pose;
  /** Raio da faixa neste trecho (infinito na reta). */
  radius: number;
  /** +1 / -1 conforme o sentido da curva; 0 na reta. */
  dir: number;
  cx: number;
  cy: number;
}

export interface Lane {
  index: number;
  offset: number;
  length: number;
  segments: LaneSegment[];
}

export interface Track {
  def: TrackDef;
  lanes: Lane[];
}

/** Avança `dist` a partir de `pose`, numa reta ou num arco de raio `radius`. */
export function advance(pose: Pose, kind: LaneSegment['kind'], dist: number, radius: number, dir: number): Pose {
  if (kind === 'straight') {
    return {
      x: pose.x + Math.cos(pose.heading) * dist,
      y: pose.y + Math.sin(pose.heading) * dist,
      heading: pose.heading,
    };
  }
  const turn = (dist / radius) * dir;
  const cx = pose.x - Math.sin(pose.heading) * dir * radius;
  const cy = pose.y + Math.cos(pose.heading) * dir * radius;
  const a = Math.atan2(pose.y - cy, pose.x - cx) + turn;
  return { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius, heading: pose.heading + turn };
}

/** Calcula a geometria de cada faixa a partir da definição da pista. */
export function buildTrack(def: TrackDef): Track {
  const lanes = def.laneOffsets.map((offset, index): Lane => {
    const h0 = def.start.heading * DEG;
    let pose: Pose = { x: def.start.x - Math.sin(h0) * offset, y: def.start.y + Math.cos(h0) * offset, heading: h0 };
    let s = 0;
    const segments = def.segments.map((seg): LaneSegment => {
      let ls: LaneSegment;
      if (seg.kind === 'straight') {
        ls = { kind: 'straight', s0: s, length: seg.length, start: pose, radius: Infinity, dir: 0, cx: 0, cy: 0 };
      } else {
        const dir = seg.angle >= 0 ? 1 : -1;
        const radius = seg.radius - offset * dir;
        if (radius <= 0) throw new Error(`Faixa ${index}: raio não positivo numa curva`);
        ls = {
          kind: 'arc',
          s0: s,
          length: Math.abs(seg.angle) * DEG * radius,
          start: pose,
          radius,
          dir,
          cx: pose.x - Math.sin(pose.heading) * dir * radius,
          cy: pose.y + Math.cos(pose.heading) * dir * radius,
        };
      }
      pose = advance(pose, ls.kind, ls.length, ls.radius, ls.dir);
      s += ls.length;
      return ls;
    });
    return { index, offset, length: s, segments };
  });
  return { def, lanes };
}

/** Coloca `s` dentro de [0, length). */
export function wrap(s: number, length: number): number {
  const r = s % length;
  return r < 0 ? r + length : r;
}

function segmentIndexAt(lane: Lane, s: number): number {
  const segs = lane.segments;
  let lo = 0;
  let hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid].s0 <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Trecho da faixa na distância `s` (dá voltas). */
export function segmentAt(lane: Lane, s: number): LaneSegment {
  return lane.segments[segmentIndexAt(lane, wrap(s, lane.length))];
}

/** Posição e direção na distância `s` da faixa (dá voltas). */
export function poseAt(lane: Lane, s: number): Pose {
  const w = wrap(s, lane.length);
  const seg = lane.segments[segmentIndexAt(lane, w)];
  return advance(seg.start, seg.kind, w - seg.s0, seg.radius, seg.dir);
}

/** Pontos ao longo da faixa, a cada ~`step` unidades, fechando o circuito. */
export function samplePoints(lane: Lane, step = 4): Pose[] {
  const pts: Pose[] = [];
  const n = Math.ceil(lane.length / step);
  for (let i = 0; i <= n; i++) pts.push(poseAt(lane, (i / n) * lane.length));
  return pts;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Retângulo que contém a pista inteira, com `margin` a mais. */
export function trackBounds(track: Track, margin = 0): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const lane of track.lanes) {
    for (const p of samplePoints(lane, 6)) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  const pad = margin + track.def.width / 2;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}
