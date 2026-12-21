export const DEG = Math.PI / 180;

export interface Pose {
  x: number;
  y: number;
  /** Direção em radianos. */
  heading: number;
}

/** 0 = no chão; 1 = em cima de uma ponte. */
export type Level = 0 | 1;

/**
 * Peça da pista, descrita pela linha central.
 * - `straight`: reta.
 * - `arc`: curva; ângulo em graus, positivo vira para a direita (sentido horário na tela).
 * - `cross`: reta onde as faixas trocam de lado (cada faixa cruza as outras no meio da peça).
 */
export type SegmentDef =
  | { kind: 'straight'; length: number; level?: Level }
  | { kind: 'arc'; radius: number; angle: number; level?: Level }
  | { kind: 'cross'; length: number; level?: Level };

export interface TrackDef {
  id: string;
  nome: string;
  /** Posição inicial da linha central; heading em graus. */
  start: { x: number; y: number; heading: number };
  /** Deslocamento lateral de cada faixa em relação à linha central (positivo = à direita). */
  laneOffsets: number[];
  /** Largura total do asfalto. */
  width: number;
  segments: SegmentDef[];
  /** Distância, ao longo da faixa, da largada/chegada. Deve cair na primeira reta. */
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
  level: Level;
}

export interface Lane {
  index: number;
  /** Deslocamento da faixa na largada. */
  offset: number;
  length: number;
  segments: LaneSegment[];
}

/** Ponto onde duas faixas se cruzam. */
export interface Crossing {
  x: number;
  y: number;
  laneA: number;
  /** Distância ao longo da faixa A até o cruzamento. */
  sA: number;
  laneB: number;
  sB: number;
  /** Faixas em alturas diferentes (ponte): não batem. */
  bridge: boolean;
}

export interface Track {
  def: TrackDef;
  lanes: Lane[];
  crossings: Crossing[];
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

/** Ponto deslocado `offset` para a direita de `pose`. */
function lateral(pose: Pose, offset: number): Pose {
  return {
    x: pose.x - Math.sin(pose.heading) * offset,
    y: pose.y + Math.cos(pose.heading) * offset,
    heading: pose.heading,
  };
}

/** Avança a linha central por uma peça inteira. */
function advanceCenter(c: Pose, seg: SegmentDef): Pose {
  if (seg.kind === 'arc') {
    const dir = seg.angle >= 0 ? 1 : -1;
    return advance(c, 'arc', Math.abs(seg.angle) * DEG * seg.radius, seg.radius, dir);
  }
  return advance(c, 'straight', seg.length, Infinity, 0);
}

/** Calcula a geometria de cada faixa e os cruzamentos a partir da definição da pista. */
export function buildTrack(def: TrackDef): Track {
  const c0: Pose = { x: def.start.x, y: def.start.y, heading: def.start.heading * DEG };
  const lanes = def.laneOffsets.map((offset0, index): Lane => {
    let center = c0;
    let offset = offset0;
    let s = 0;
    const segments = def.segments.map((seg): LaneSegment => {
      const level = seg.level ?? 0;
      const start = lateral(center, offset);
      let ls: LaneSegment;
      if (seg.kind === 'straight') {
        ls = { kind: 'straight', s0: s, length: seg.length, start, radius: Infinity, dir: 0, level };
      } else if (seg.kind === 'cross') {
        // Diagonal até o lado oposto.
        const end = lateral(advance(center, 'straight', seg.length, Infinity, 0), -offset);
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        ls = {
          kind: 'straight',
          s0: s,
          length: Math.hypot(dx, dy),
          start: { x: start.x, y: start.y, heading: Math.atan2(dy, dx) },
          radius: Infinity,
          dir: 0,
          level,
        };
        offset = -offset;
      } else {
        const dir = seg.angle >= 0 ? 1 : -1;
        const radius = seg.radius - offset * dir;
        if (radius <= 0) throw new Error(`${def.nome}, faixa ${index}: raio não positivo numa curva`);
        ls = { kind: 'arc', s0: s, length: Math.abs(seg.angle) * DEG * radius, start, radius, dir, level };
      }
      center = advanceCenter(center, seg);
      s += ls.length;
      return ls;
    });
    return { index, offset: offset0, length: s, segments };
  });
  const track: Track = { def, lanes, crossings: [] };
  track.crossings = findCrossings(track);
  return track;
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

/** Pontos de um trecho da faixa (de `s0` a `s1`), a cada ~`step` unidades. */
export function samplePath(lane: Lane, s0: number, s1: number, step = 4): Pose[] {
  const pts: Pose[] = [];
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 0; i <= n; i++) pts.push(poseAt(lane, s0 + ((s1 - s0) * i) / n));
  return pts;
}

/** Linha central da pista, como se fosse uma faixa de deslocamento zero. */
export function centerLane(def: TrackDef): Lane {
  return buildTrack({ ...def, laneOffsets: [0] }).lanes[0];
}

/** Acha todos os pontos onde faixas diferentes se cruzam. */
function findCrossings(track: Track): Crossing[] {
  const STEP = 2;
  const samples = track.lanes.map((lane) => {
    const n = Math.ceil(lane.length / STEP);
    return Array.from({ length: n + 1 }, (_, i) => {
      const s = (i / n) * lane.length;
      return { ...poseAt(lane, s), s, level: segmentAt(lane, Math.min(s, lane.length - 1e-9)).level };
    });
  });

  // Grade espacial para não comparar todos os trechos com todos.
  const CELL = 16;
  const grid = new Map<string, { lane: number; i: number }[]>();
  samples.forEach((pts, lane) => {
    for (let i = 0; i < pts.length - 1; i++) {
      // Todas as células que a caixa do trecho (com folga) toca.
      const x0 = Math.floor((Math.min(pts[i].x, pts[i + 1].x) - 1) / CELL);
      const x1 = Math.floor((Math.max(pts[i].x, pts[i + 1].x) + 1) / CELL);
      const y0 = Math.floor((Math.min(pts[i].y, pts[i + 1].y) - 1) / CELL);
      const y1 = Math.floor((Math.max(pts[i].y, pts[i + 1].y) + 1) / CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const k = `${cx},${cy}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k)!.push({ lane, i });
        }
      }
    }
  });

  const found: Crossing[] = [];
  const seen = new Set<string>();
  for (const items of grid.values()) {
    for (let m = 0; m < items.length; m++) {
      for (let n = m + 1; n < items.length; n++) {
        let a = items[m];
        let b = items[n];
        if (a.lane === b.lane) continue;
        if (a.lane > b.lane) [a, b] = [b, a];
        const id = `${a.lane}:${a.i}:${b.lane}:${b.i}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const p1 = samples[a.lane][a.i];
        const p2 = samples[a.lane][a.i + 1];
        const q1 = samples[b.lane][b.i];
        const q2 = samples[b.lane][b.i + 1];
        const hit = intersect(p1, p2, q1, q2);
        if (!hit) continue;
        found.push({
          x: p1.x + (p2.x - p1.x) * hit.t,
          y: p1.y + (p2.y - p1.y) * hit.t,
          laneA: a.lane,
          sA: p1.s + (p2.s - p1.s) * hit.t,
          laneB: b.lane,
          sB: q1.s + (q2.s - q1.s) * hit.u,
          bridge: p1.level !== q1.level,
        });
      }
    }
  }
  return found;
}

/** Interseção de dois segmentos de reta; t e u são as frações ao longo de cada um. */
function intersect(p1: Pose, p2: Pose, q1: Pose, q2: Pose): { t: number; u: number } | null {
  const rx = p2.x - p1.x;
  const ry = p2.y - p1.y;
  const sx = q2.x - q1.x;
  const sy = q2.y - q1.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qpx = q1.x - p1.x;
  const qpy = q1.y - p1.y;
  const t = (qpx * sy - qpy * sx) / den;
  const u = (qpx * ry - qpy * rx) / den;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? { t, u } : null;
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
  const pad = margin + track.def.width / 2 - Math.max(...track.def.laneOffsets.map(Math.abs));
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}
