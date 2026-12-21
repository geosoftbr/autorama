import type { ZoneState } from './input';
import { LIGHT_INTERVAL, type Race } from './race';
import { buildTrack, poseAt, samplePoints, trackBounds, type Lane, type Pose, type Track } from './track/geometry';

export const CAR_COLORS = ['#e63946', '#2f80ed'];
const CAR_DARK = ['#8d1c26', '#174a8f'];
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
    this.center = buildTrack({ ...track.def, laneOffsets: [0] }).lanes[0];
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
    const bottom = h - insets.bottom - 8;
    const sx = (right - left) / (b.maxX - b.minX);
    const sy = (bottom - top) / (b.maxY - b.minY);
    this.scale = Math.max(0.1, Math.min(sx, sy));
    this.ox = (left + right) / 2 - ((b.minX + b.maxX) / 2) * this.scale;
    this.oy = (top + bottom) / 2 - ((b.minY + b.maxY) / 2) * this.scale;
    this.bg = this.renderStatic();
  }

  draw(race: Race, hud: HudInfo): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.bg) ctx.drawImage(this.bg, 0, 0);
    this.worldTransform(ctx);
    // Carros fora da pista por cima dos que estão na pista.
    const order = race.state.cars
      .map((_, i) => i)
      .sort((a, b) => Number(!!race.state.cars[a].off) - Number(!!race.state.cars[b].off));
    for (const i of order) this.drawCar(race, i);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawHud(race, hud);
  }

  private worldTransform(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(this.dpr * this.scale, 0, 0, this.dpr * this.scale, this.dpr * this.ox, this.dpr * this.oy);
  }

  private path(ctx: CanvasRenderingContext2D, pts: Pose[]): void {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }

  /** Mesa, pista, trilhos e linha de chegada: desenhados uma vez por tamanho de tela. */
  private renderStatic(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;

    const grad = ctx.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, Math.max(c.width, c.height) * 0.7);
    grad.addColorStop(0, '#2d5a3d');
    grad.addColorStop(1, '#15301f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);

    this.worldTransform(ctx);
    const def = this.track.def;
    const pts = samplePoints(this.center, 3);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Sombra
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = def.width + 16;
    ctx.save();
    ctx.translate(2, 3);
    this.path(ctx, pts);
    ctx.stroke();
    ctx.restore();

    // Zebra: branco com tracejado vermelho
    ctx.strokeStyle = '#f1f1f1';
    ctx.lineWidth = def.width + 9;
    this.path(ctx, pts);
    ctx.stroke();
    ctx.strokeStyle = '#d62828';
    ctx.lineCap = 'butt';
    ctx.setLineDash([10, 10]);
    this.path(ctx, pts);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';

    // Asfalto
    ctx.strokeStyle = '#3b3d42';
    ctx.lineWidth = def.width;
    this.path(ctx, pts);
    ctx.stroke();

    // Trilhos de cada faixa
    this.track.lanes.forEach((lane, i) => {
      const lp = samplePoints(lane, 3);
      ctx.strokeStyle = '#b8bcc4';
      ctx.lineWidth = 7;
      this.path(ctx, lp);
      ctx.stroke();
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 3;
      this.path(ctx, lp);
      ctx.stroke();
      ctx.strokeStyle = CAR_COLORS[i];
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 0.8;
      this.path(ctx, lp);
      ctx.stroke();
      ctx.globalAlpha = 1;
    });

    // Linha de chegada quadriculada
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
    return c;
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
    const L = 26;
    const W = 13;

    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(-L / 2 + 2 * jump, -W / 2 + 2.5 * jump, L, W);

    ctx.fillStyle = '#111';
    for (const [x, y] of [
      [-L / 2 + 3, -W / 2 - 1.5],
      [L / 2 - 8, -W / 2 - 1.5],
      [-L / 2 + 3, W / 2 - 1.5],
      [L / 2 - 8, W / 2 - 1.5],
    ]) {
      ctx.fillRect(x, y, 5, 3);
    }

    ctx.fillStyle = CAR_COLORS[i];
    ctx.beginPath();
    ctx.moveTo(-L / 2, -W / 2 + 1);
    ctx.lineTo(L / 2 - 4, -W / 2 + 1.5);
    ctx.quadraticCurveTo(L / 2 + 1, 0, L / 2 - 4, W / 2 - 1.5);
    ctx.lineTo(-L / 2, W / 2 - 1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = CAR_DARK[i];
    ctx.fillRect(-4, -W / 2 + 3, 9, W - 6);
    ctx.fillStyle = '#fff';
    ctx.fillRect(-L / 2 + 1, -1, L - 6, 2);
    ctx.restore();
  }

  private drawHud(race: Race, hud: HudInfo): void {
    const ctx = this.ctx;
    const st = race.state;
    const { insets, w, h } = this;
    ctx.textBaseline = 'top';

    st.cars.forEach((car, i) => {
      const isLeft = i === 0;
      const mx = isLeft ? insets.left + 8 : w - insets.right - 8 - METER_W;
      const my = insets.top + 40;
      const mh = h - insets.bottom - 12 - my;

      // Medidor de acelerador
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      roundRect(ctx, mx, my, METER_W, mh, 10);
      ctx.fill();
      const fill = car.throttle * mh;
      ctx.fillStyle = CAR_COLORS[i];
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
      ctx.fillStyle = CAR_COLORS[i];
      const lap = Math.min(st.totalLaps, car.laps + (car.finishedTick === null ? 1 : 0));
      ctx.fillText(`${hud.nomes[i]} · Volta ${lap}/${st.totalLaps}`, tx, insets.top + 8);
      ctx.font = '500 12px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      const best = car.bestLapTicks !== null ? car.bestLapTicks * race.p.dt : null;
      const last = car.lastLapTicks !== null ? car.lastLapTicks * race.p.dt : null;
      ctx.fillText(`Última ${formatTime(last)} · Melhor ${formatTime(best)}`, tx, insets.top + 27);

      if (car.off) {
        const p = race.carPose(i);
        ctx.font = '800 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd166';
        ctx.fillText('SAIU!', this.ox + p.x * this.scale, this.oy + p.y * this.scale - 28);
      }
    });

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
