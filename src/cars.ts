/** Aparência dos carros: modelos, cores e desenho visto de cima. */

export type CarModel = 'prototipo' | 'formula' | 'classico';

export interface CarLook {
  model: CarModel;
  /** Cor da carroceria. */
  body: string;
  /** Cor dos detalhes (faixas, asas, capacete). */
  accent: string;
}

export const CAR_MODELS: { id: CarModel; nome: string }[] = [
  { id: 'prototipo', nome: 'Protótipo' },
  { id: 'formula', nome: 'Fórmula' },
  { id: 'classico', nome: 'Clássico' },
];

export const BODY_COLORS: { nome: string; cor: string }[] = [
  { nome: 'Vermelho', cor: '#e63946' },
  { nome: 'Azul', cor: '#2f80ed' },
  { nome: 'Amarelo', cor: '#ffd166' },
  { nome: 'Verde', cor: '#2bd96b' },
  { nome: 'Laranja', cor: '#f77f00' },
  { nome: 'Roxo', cor: '#9b5de5' },
  { nome: 'Rosa', cor: '#f15bb5' },
  { nome: 'Branco', cor: '#f1f1f1' },
];

export const ACCENT_COLORS: { nome: string; cor: string }[] = [
  { nome: 'Branco', cor: '#ffffff' },
  { nome: 'Preto', cor: '#141414' },
  { nome: 'Amarelo', cor: '#ffd166' },
  { nome: 'Prata', cor: '#b9bec7' },
  { nome: 'Vermelho', cor: '#e63946' },
  { nome: 'Azul', cor: '#2f80ed' },
];

export const DEFAULT_LOOKS: CarLook[] = [
  { model: 'prototipo', body: '#e63946', accent: '#ffffff' },
  { model: 'prototipo', body: '#2f80ed', accent: '#ffffff' },
];

/** Nome da cor da carroceria ("Vermelho"...), ou "Carro" se não for da paleta. */
export function colorName(cor: string): string {
  return BODY_COLORS.find((c) => c.cor === cor)?.nome ?? 'Carro';
}

/**
 * Aparência de todos os carros da corrida: os jogadores com o que escolheram na garagem
 * (sem repetir cor) e as CPUs com as cores que sobraram.
 */
export function raceLooks(players: CarLook[], total: number): CarLook[] {
  const looks: CarLook[] = [];
  const used = new Set<string>();
  const nextFree = () => BODY_COLORS.find((c) => !used.has(c.cor))!.cor;
  for (const p of players.slice(0, total)) {
    const body = used.has(p.body) ? nextFree() : p.body;
    used.add(body);
    looks.push({ ...p, body });
  }
  const models: CarModel[] = ['classico', 'formula', 'prototipo'];
  for (let k = 0; looks.length < total; k++) {
    const body = nextFree();
    used.add(body);
    looks.push({ model: models[k % models.length], body, accent: '#ffffff' });
  }
  return looks;
}

/** Comprimento e largura do carro em unidades de pista. */
export const CAR_L = 26;
export const CAR_W = 13;

/** Cor mais escura (fator 0–1) para cabines e sombras internas. */
export function darken(hex: string, f = 0.45): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * (1 - f));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/**
 * Desenha o carro visto de cima, centrado na origem, com a frente para +x.
 * Não desenha a sombra (quem chama desenha, porque ela depende do pulo na saída de pista).
 */
export function drawCarBody(ctx: CanvasRenderingContext2D, look: CarLook): void {
  if (look.model === 'formula') drawFormula(ctx, look);
  else if (look.model === 'classico') drawClassico(ctx, look);
  else drawPrototipo(ctx, look);
}

const L = CAR_L;
const W = CAR_W;

function wheels(ctx: CanvasRenderingContext2D, spots: [number, number][], w: number, h: number): void {
  ctx.fillStyle = '#111';
  for (const [x, y] of spots) ctx.fillRect(x - w / 2, y - h / 2, w, h);
}

/** Carro fechado e baixo, com cabine escura e faixa no meio. */
function drawPrototipo(ctx: CanvasRenderingContext2D, look: CarLook): void {
  wheels(
    ctx,
    [
      [-L / 2 + 5.5, -W / 2],
      [L / 2 - 5.5, -W / 2],
      [-L / 2 + 5.5, W / 2],
      [L / 2 - 5.5, W / 2],
    ],
    5,
    3,
  );
  ctx.fillStyle = look.body;
  ctx.beginPath();
  ctx.moveTo(-L / 2, -W / 2 + 1);
  ctx.lineTo(L / 2 - 4, -W / 2 + 1.5);
  ctx.quadraticCurveTo(L / 2 + 1, 0, L / 2 - 4, W / 2 - 1.5);
  ctx.lineTo(-L / 2, W / 2 - 1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = darken(look.body);
  ctx.fillRect(-4, -W / 2 + 3, 9, W - 6);
  ctx.fillStyle = look.accent;
  ctx.fillRect(-L / 2 + 1, -1, L - 6, 2);
}

/** Monoposto: corpo fino, rodas expostas, asas na frente e atrás, capacete. */
function drawFormula(ctx: CanvasRenderingContext2D, look: CarLook): void {
  // Asa traseira e dianteira
  ctx.fillStyle = look.accent;
  ctx.fillRect(-L / 2, -W / 2 + 0.5, 3, W - 1);
  ctx.fillRect(L / 2 - 3, -W / 2 + 0.5, 2.5, W - 1);
  wheels(
    ctx,
    [
      [-L / 2 + 6, -W / 2 + 1.5],
      [-L / 2 + 6, W / 2 - 1.5],
      [L / 2 - 7, -W / 2 + 1.5],
      [L / 2 - 7, W / 2 - 1.5],
    ],
    6,
    3.5,
  );
  // Fuselagem
  ctx.fillStyle = look.body;
  ctx.beginPath();
  ctx.moveTo(-L / 2 + 2, -3);
  ctx.lineTo(2, -3.2);
  ctx.lineTo(L / 2 - 1, -1.2);
  ctx.lineTo(L / 2 - 1, 1.2);
  ctx.lineTo(2, 3.2);
  ctx.lineTo(-L / 2 + 2, 3);
  ctx.closePath();
  ctx.fill();
  // Laterais (sidepods)
  ctx.fillRect(-6, -4.5, 8, 9);
  // Cabine e capacete
  ctx.fillStyle = darken(look.body);
  ctx.fillRect(-1, -2, 6, 4);
  ctx.fillStyle = look.accent;
  ctx.beginPath();
  ctx.arc(1, 0, 1.6, 0, Math.PI * 2);
  ctx.fill();
}

/** Carro arredondado dos anos 70: duas faixas, para-brisa e círculo de número. */
function drawClassico(ctx: CanvasRenderingContext2D, look: CarLook): void {
  wheels(
    ctx,
    [
      [-L / 2 + 5, -W / 2 + 0.5],
      [L / 2 - 5, -W / 2 + 0.5],
      [-L / 2 + 5, W / 2 - 0.5],
      [L / 2 - 5, W / 2 - 0.5],
    ],
    5,
    2.5,
  );
  ctx.fillStyle = look.body;
  roundedRect(ctx, -L / 2, -W / 2 + 0.5, L, W - 1, 4.5);
  ctx.fill();
  // Faixas
  ctx.fillStyle = look.accent;
  ctx.fillRect(-L / 2 + 1, -2.6, L - 2, 1.6);
  ctx.fillRect(-L / 2 + 1, 1, L - 2, 1.6);
  // Para-brisa e vidro traseiro
  ctx.fillStyle = darken(look.body, 0.6);
  ctx.beginPath();
  ctx.moveTo(4, -W / 2 + 2);
  ctx.lineTo(6.5, -W / 2 + 3);
  ctx.lineTo(6.5, W / 2 - 3);
  ctx.lineTo(4, W / 2 - 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-7, -W / 2 + 2.5, 2, W - 5);
  // Círculo de número no capô
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(9.5, 0, 2.2, 0, Math.PI * 2);
  ctx.fill();
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
