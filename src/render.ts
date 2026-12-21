import { CAR_L, CAR_W, DEFAULT_LOOKS, drawCarBody, raceLooks, type CarLook } from './cars';
import type { ZoneState } from './input';
import { LIGHT_INTERVAL, type Race } from './race';
import {
  centerLane,
  poseAt,
  samplePath,
  samplePoints,
  segmentAt,
  trackBounds,
  type Lane,
  type Pose,
  type Track,
} from './track/geometry';


/** Largura do medidor de acelerador (px). */
const METER_W = 46;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface HudInfo {
  nomes: string[];
  /** Dedo de cada jogador, para desenhar o círculo no medidor (null = sem dedo, ex.: CPU). */
  zones: (ZoneState | null)[];
}

/** Tempo em segundos no formato "12,34 s". */
export function formatTime(t: number | null): string {
  return t === null || !isFinite(t) ? '–' : t.toFixed(2).replace('.', ',') + ' s';
}

/** Desenha a pista, os carros e o HUD num canvas 2D. */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly center: Lane;
  private bg: HTMLCanvasElement | null = null;
  /** Pontes, desenhadas por cima dos carros que passam embaixo. */
  private bridges: HTMLCanvasElement | null = null;
  /** Aparência de cada carro (a cor também pinta o trilho da faixa dele). */
  private looks: CarLook[] = raceLooks(DEFAULT_LOOKS, 4);
  private dpr = 1;
  private w = 0;
  private h = 0;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private scale = 1;
  private ox = 0;
  private oy = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly track: Track) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D indisponível');
    this.ctx = ctx;
    this.center = centerLane(track.def);
  }

  /** Ajusta o canvas à tela e encaixa a pista entre os medidores. */
  resize(w: number, h: number, insets: Insets): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.insets = insets;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';

    const b = trackBounds(this.track, 14);
    const left = insets.left + METER_W + 12;
    const right = w - insets.right - METER_W - 12;
    const top = insets.top + 34;
    const bottom = h - insets.bottom - BOTTOM_BAR - 6;
    const sx = (right - left) / (b.maxX - b.minX);
    const sy = (bottom - top) / (b.maxY - b.minY);
    this.scale = Math.max(0.1, Math.min(sx, sy));
    this.ox = (left + right) / 2 - ((b.minX + b.maxX) / 2) * this.scale;
    this.oy = (top + bottom) / 2 - ((b.minY + b.maxY) / 2) * this.scale;
    this.bg = this.renderGround();
    this.bridges = this.renderBridges();
  }

  /** Troca a aparência dos carros (e redesenha os trilhos, que levam a cor de cada faixa). */
  setLooks(looks: CarLook[]): void {
    const key = (l: CarLook[]) => JSON.stringify(l);
    if (key(looks) === key(this.looks)) return;
    this.looks = looks;
    if (this.w > 0) {
      this.bg = this.renderGround();
      this.bridges = this.renderBridges();
    }
  }

  /** Cor do carro `i` (para o HUD). */
  private color(i: number): string {
    return this.looks[i]?.body ?? '#fff';
  }

  /** Cor do trilho de cada faixa: a do carro que corre nela; neutra se a faixa está vazia. */
  private laneColors(): string[] {
    return this.track.lanes.map((_, i) => this.looks[i]?.body ?? '#888');
  }

  draw(race: Race, hud: HudInfo): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.bg) ctx.drawImage(this.bg, 0, 0);
    // Camadas: carros no chão, pontes, carros na ponte, carros voando fora da pista.
    const layer = (i: number) => {
      const car = race.state.cars[i];
      if (car.off) return 2;
      return segmentAt(race.track.lanes[car.lane], race.laneS(car)).level;
    };
    const cars = race.state.cars.map((_, i) => i);
    this.worldTransform(ctx);
    for (const i of cars) if (layer(i) === 0) this.drawCar(race, i);
    if (this.bridges) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.bridges, 0, 0);
      this.worldTransform(ctx);
    }
    for (const i of cars) if (layer(i) === 1) this.drawCar(race, i);
    for (const i of cars) if (layer(i) === 2) this.drawCar(race, i);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawHud(race, hud);
  }

  private worldTransform(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(this.dpr * this.scale, 0, 0, this.dpr * this.scale, this.dpr * this.ox, this.dpr * this.oy);
  }

  private newCanvas(): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    return { c, ctx: c.getContext('2d') as CanvasRenderingContext2D };
  }

  /** Mesa e pista no chão (a pista inteira; as pontes são desenhadas por cima depois). */
  private renderGround(): HTMLCanvasElement {
    const { c, ctx } = this.newCanvas();
    const grad = ctx.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, Math.max(c.width, c.height) * 0.7);
    grad.addColorStop(0, '#2d5a3d');
    grad.addColorStop(1, '#15301f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);

    this.worldTransform(ctx);
    drawSurface(
      ctx,
      this.track,
      [samplePoints(this.center, 3)],
      this.track.lanes.map((lane) => [samplePoints(lane, 3)]),
      this.laneColors(),
      false,
    );
    this.drawFinishLine(ctx);
    return c;
  }

  /** Trechos em nível 1, num canvas transparente; null se a pista não tem ponte. */
  private renderBridges(): HTMLCanvasElement | null {
    const centerParts = levelRanges(this.center).map(([a, b]) => samplePath(this.center, a, b, 3));
    if (centerParts.length === 0) return null;
    const { c, ctx } = this.newCanvas();
    this.worldTransform(ctx);
    drawSurface(
      ctx,
      this.track,
      centerParts,
      this.track.lanes.map((lane) => levelRanges(lane).map(([a, b]) => samplePath(lane, a, b, 3))),
      this.laneColors(),
      true,
    );
    return c;
  }

  private drawFinishLine(ctx: CanvasRenderingContext2D): void {
    const def = this.track.def;
    const fin = poseAt(this.center, def.startLineAt);
    ctx.save();
    ctx.translate(fin.x, fin.y);
    ctx.rotate(fin.heading);
    const sq = 4;
    const rows = Math.round(def.width / sq);
    for (let col = 0; col < 2; col++) {
      for (let row = 0; row < rows; row++) {
        ctx.fillStyle = (row + col) % 2 ? '#fff' : '#111';
        ctx.fillRect(-sq + col * sq, -def.width / 2 + row * sq, sq, sq);
      }
    }
    ctx.restore();
  }

  private drawCar(race: Race, i: number): void {
    const ctx = this.ctx;
    const pose = race.carPose(i);
    const car = race.state.cars[i];

    // Quando sai da pista, o carro "pula" (cresce e volta).
    let jump = 1;
    if (car.off) {
      const t = (race.state.tick - car.off.tick) * race.p.dt;
      jump = 1 + 0.35 * Math.sin(Math.min(1, t / 0.6) * Math.PI);
    }

    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.heading);
    ctx.scale(jump, jump);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(-CAR_L / 2 + 2 * jump, -CAR_W / 2 + 2.5 * jump, CAR_L, CAR_W);
    drawCarBody(ctx, this.looks[i] ?? DEFAULT_LOOKS[0]);
    ctx.restore();
  }

  /** Placar embaixo: "1º ● Nome  2º ● Nome ...". */
  private drawStandings(race: Race, hud: HudInfo, standings: number[]): void {
    const ctx = this.ctx;
    const y = this.h - this.insets.bottom - BOTTOM_BAR + 4;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    const items = standings.map((i, k) => {
      const car = race.state.cars[i];
      const extra = car.off ? ' (fora)' : '';
      return { i, text: `${k + 1}º ${hud.nomes[i]}${extra}` };
    });
    const gap = 18;
    const dot = 12;
    const widths = items.map((it) => dot + ctx.measureText(it.text).width);
    const total = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
    let x = this.w / 2 - total / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, x - 10, y - 4, total + 20, BOTTOM_BAR - 2, 8);
    ctx.fill();
    ctx.textAlign = 'left';
    items.forEach((it, k) => {
      ctx.fillStyle = this.color(it.i);
      ctx.beginPath();
      ctx.arc(x + 4, y + 7, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(it.text, x + dot, y);
      x += widths[k] + gap;
    });
  }

  private drawHud(race: Race, hud: HudInfo): void {
    const ctx = this.ctx;
    const st = race.state;
    const { insets, w, h } = this;
    ctx.textBaseline = 'top';

    const standings = race.standings();
    const position = (i: number) => standings.indexOf(i) + 1;

    st.cars.forEach((car, i) => {
      if (car.off) {
        const p = race.carPose(i);
        ctx.font = '800 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd166';
        ctx.fillText('SAIU!', this.ox + p.x * this.scale, this.oy + p.y * this.scale - 28);
      }
      // Medidor e painel lateral só para os dois primeiros carros (os jogadores).
      if (i > 1) return;
      const isLeft = i === 0;
      const mx = isLeft ? insets.left + 8 : w - insets.right - 8 - METER_W;
      const my = insets.top + 40;
      const mh = h - insets.bottom - BOTTOM_BAR - 12 - my;

      // Medidor de acelerador
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      roundRect(ctx, mx, my, METER_W, mh, 10);
      ctx.fill();
      const fill = car.throttle * mh;
      ctx.fillStyle = this.color(i);
      ctx.globalAlpha = 0.85;
      roundRect(ctx, mx + 4, my + mh - fill, METER_W - 8, Math.max(0, fill - 4), 7);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Linha tracejada: acelerador que aguenta a próxima curva
      const lane = race.track.lanes[car.lane];
      let limit = Infinity;
      for (let ahead = 0; ahead < lane.length && !isFinite(limit); ahead += 10) limit = race.limitAt(car, ahead);
      const frac = isFinite(limit) ? Math.min(1, limit / race.p.vMax) : 1;
      const ly = my + mh - frac * mh;
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(mx + 2, ly);
      ctx.lineTo(mx + METER_W - 2, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      // Onde está o dedo
      const zone = hud.zones[i];
      if (zone?.active) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mx + METER_W / 2, my + zone.y * mh, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }

      ctx.fillStyle = '#fff';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(Math.round(car.throttle * 100) + '%', mx + METER_W / 2, my + 6);

      // Nome, volta e tempos
      const tx = isLeft ? mx + METER_W + 10 : mx - 10;
      ctx.textAlign = isLeft ? 'left' : 'right';
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.fillStyle = this.color(i);
      const lap = Math.min(st.totalLaps, car.laps + (car.finishedTick === null ? 1 : 0));
      ctx.fillText(`${position(i)}º · ${hud.nomes[i]} · Volta ${lap}/${st.totalLaps}`, tx, insets.top + 8);
      ctx.font = '500 12px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      const best = car.bestLapTicks !== null ? car.bestLapTicks * race.p.dt : null;
      const last = car.lastLapTicks !== null ? car.lastLapTicks * race.p.dt : null;
      ctx.fillText(`Última ${formatTime(last)} · Melhor ${formatTime(best)}`, tx, insets.top + 27);
    });

    this.drawStandings(race, hud, standings);

    const cx = w / 2;
    const showLights = st.phase === 'countdown' || (st.phase === 'racing' && (st.tick - st.startTick) * race.p.dt < 1);
    if (showLights) {
      const r = 13;
      const ly = insets.top + 72;
      ctx.fillStyle = 'rgba(10,10,10,0.85)';
      roundRect(ctx, cx - 39 * 1.4 - 8, ly - r - 8, 78 * 1.4 + 16, 42, 10);
      ctx.fill();
      for (let k = 0; k < 3; k++) {
        const state = st.lights === -1 ? 'go' : st.lights > k ? 'red' : 'off';
        ctx.fillStyle = state === 'go' ? '#2bd96b' : state === 'red' ? '#ff3b30' : '#333';
        ctx.beginPath();
        ctx.arc(cx + (k - 1) * r * 2.8, ly, r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (st.phase === 'countdown' && st.tick * race.p.dt < LIGHT_INTERVAL) {
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.fillText('Prepare o dedo… acelere quando o verde acender', cx, ly + r + 14);
      }
    } else {
      ctx.font = '600 13px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText(formatTime(race.raceTime()), cx, insets.top + 42);
    }
  }
}

/** Altura reservada embaixo para o placar de posições. */
const BOTTOM_BAR = 22;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function tracePath(ctx: CanvasRenderingContext2D, pts: Pose[], closed: boolean): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (closed) ctx.closePath();
}

/** Trechos contínuos em nível 1 (ponte) de uma faixa, como pares [início, fim]. */
function levelRanges(lane: Lane): [number, number][] {
  const out: [number, number][] = [];
  for (const seg of lane.segments) {
    if (seg.level !== 1) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - seg.s0) < 1e-6) last[1] = seg.s0 + seg.length;
    else out.push([seg.s0, seg.s0 + seg.length]);
  }
  return out;
}

/**
 * Desenha asfalto, bordas e trilhos.
 * No chão (`bridge` falso) a borda é a zebra; na ponte é uma mureta cinza com sombra maior.
 */
function drawSurface(
  ctx: CanvasRenderingContext2D,
  track: Track,
  centerParts: Pose[][],
  laneParts: Pose[][][],
  laneColors: string[],
  bridge: boolean,
): void {
  const width = track.def.width;
  const closed = !bridge;
  const strokeAll = (parts: Pose[][]) => {
    for (const pts of parts) {
      tracePath(ctx, pts, closed);
      ctx.stroke();
    }
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = bridge ? 'butt' : 'round';

  // Sombra
  ctx.strokeStyle = bridge ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.35)';
  ctx.lineWidth = width + 16;
  ctx.save();
  ctx.translate(bridge ? 7 : 2, bridge ? 10 : 3);
  strokeAll(centerParts);
  ctx.restore();

  if (bridge) {
    // Mureta
    ctx.strokeStyle = '#9aa0a8';
    ctx.lineWidth = width + 10;
    strokeAll(centerParts);
    ctx.strokeStyle = '#c9ced6';
    ctx.lineWidth = width + 6;
    strokeAll(centerParts);
  } else {
    // Zebra: branco com tracejado vermelho
    ctx.strokeStyle = '#f1f1f1';
    ctx.lineWidth = width + 9;
    strokeAll(centerParts);
    ctx.strokeStyle = '#d62828';
    ctx.lineCap = 'butt';
    ctx.setLineDash([10, 10]);
    strokeAll(centerParts);
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
  }

  // Asfalto
  ctx.strokeStyle = bridge ? '#45474d' : '#3b3d42';
  ctx.lineWidth = width;
  strokeAll(centerParts);

  // Trilhos de cada faixa
  laneParts.forEach((parts, i) => {
    ctx.strokeStyle = '#b8bcc4';
    ctx.lineWidth = 7;
    strokeAll(parts);
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 3;
    strokeAll(parts);
    ctx.strokeStyle = laneColors[i];
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.8;
    strokeAll(parts);
    ctx.globalAlpha = 1;
  });
}

/** Miniatura da pista (para a tela de seleção), encaixada no canvas. */
export function drawThumbnail(canvas: HTMLCanvasElement, track: Track): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || canvas.width;
  const h = canvas.clientHeight || canvas.height;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const b = trackBounds(track, 6);
  const scale = Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY));
  const ox = w / 2 - ((b.minX + b.maxX) / 2) * scale;
  const oy = h / 2 - ((b.minY + b.maxY) / 2) * scale;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
  const center = centerLane(track.def);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#f1f1f1';
  ctx.lineWidth = track.def.width + 10;
  tracePath(ctx, samplePoints(center, 6), true);
  ctx.stroke();
  ctx.strokeStyle = '#3b3d42';
  ctx.lineWidth = track.def.width;
  tracePath(ctx, samplePoints(center, 6), true);
  ctx.stroke();
  // Pontes por cima, com mureta
  for (const [a, b2] of levelRanges(center)) {
    const pts = samplePath(center, a, b2, 6);
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#c9ced6';
    ctx.lineWidth = track.def.width + 10;
    tracePath(ctx, pts, false);
    ctx.stroke();
    ctx.strokeStyle = '#45474d';
    ctx.lineWidth = track.def.width;
    tracePath(ctx, pts, false);
    ctx.stroke();
  }
}
