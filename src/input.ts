/** Qualquer coisa que dá um valor de acelerador entre 0 e 1. */
export interface Controller {
  read(): number;
}

/** Junta vários controles: vale o maior acelerador. */
export class MaxController implements Controller {
  constructor(private readonly sources: Controller[]) {}

  read(): number {
    let v = 0;
    for (const s of this.sources) v = Math.max(v, s.read());
    return v;
  }
}

/** Acelerador no teclado: segurar a tecla sobe aos poucos, soltar desce rápido. */
export class KeyboardController implements Controller {
  private held = false;
  private value = 0;

  constructor(private readonly codes: string[], private readonly dt = 1 / 120) {
    window.addEventListener('keydown', (e) => {
      if (this.codes.includes(e.code)) this.held = true;
    });
    window.addEventListener('keyup', (e) => {
      if (this.codes.includes(e.code)) this.held = false;
    });
    window.addEventListener('blur', () => (this.held = false));
  }

  read(): number {
    this.value = this.held ? Math.min(1, this.value + 1.2 * this.dt) : Math.max(0, this.value - 4 * this.dt);
    return this.value;
  }
}

/**
 * Converte a altura do dedo (0 = topo, 1 = base) em acelerador.
 * As faixas `dead` no topo e na base dão 100% e 0%, para facilitar os extremos.
 */
export function throttleFromY(y: number, dead = 0.08): number {
  const t = (1 - y - dead) / (1 - 2 * dead);
  return Math.min(1, Math.max(0, t));
}

// ---- Força do dedo ----

/**
 * De onde vem a força do toque:
 * - `pressao`: o aparelho informa a pressão (telas com sensor de força, canetas, alguns Androids);
 * - `tamanho`: a área de contato do dedo, que cresce quando se aperta mais.
 */
export type ForceSource = 'pressao' | 'tamanho';

/** `detectando` até o primeiro toque com variação; `indisponivel` se o aparelho não informa nada útil. */
export type ForceStatus = 'detectando' | ForceSource | 'indisponivel';

/** Uma leitura do toque. Campo ausente = o aparelho não informa. */
export interface ForceSample {
  pressure?: number;
  size?: number;
}

/** O que se sabe de um dedo encostado na tela. */
export interface ForceTouch {
  min: Partial<Record<ForceSource, number>>;
  max: Partial<Record<ForceSource, number>>;
  smooth: number;
}

interface Range {
  lo: number;
  hi: number;
}

/** Faixa mínima entre toque leve e forte, para um tremor não virar 100%. */
const MIN_SPAN: Record<ForceSource, (lo: number) => number> = {
  pressao: () => 0.15,
  tamanho: (lo) => lo * 0.25,
};
/** Faixa inicial, antes de ver um aperto forte. */
const FIRST_SPAN: Record<ForceSource, (lo: number) => number> = {
  pressao: () => 0.45,
  tamanho: (lo) => lo * 0.6,
};
/** Variação dentro de um toque que prova que a leitura é de verdade. */
const LIVE_SPAN: Record<ForceSource, (lo: number) => number> = {
  pressao: () => 0.05,
  tamanho: (lo) => Math.max(0.5, lo * 0.08),
};
/** Toques sem variação nenhuma até desistir e usar a altura do dedo. */
const DEAD_TOUCHES = 3;
const DEAD = 0.08;

/**
 * Converte a força do dedo em acelerador, calibrando sozinho:
 * o toque mais leve visto vira 0% e o mais forte vira 100%.
 * Não usa nada da tela, então dá para testar sem navegador.
 */
export class ForceGauge {
  ranges: Partial<Record<ForceSource, Range>> = {};
  live: Record<ForceSource, boolean> = { pressao: false, tamanho: false };
  deadTouches = 0;

  status(): ForceStatus {
    if (this.live.pressao) return 'pressao';
    if (this.live.tamanho) return 'tamanho';
    return this.deadTouches >= DEAD_TOUCHES ? 'indisponivel' : 'detectando';
  }

  begin(): ForceTouch {
    return { min: {}, max: {}, smooth: 0 };
  }

  /** Acelerador de 0 a 1, ou `null` se não há como medir a força (usa-se a altura do dedo). */
  sample(touch: ForceTouch, s: ForceSample): number | null {
    const values: Partial<Record<ForceSource, number>> = {};
    // Pressão 0, 0,5 ou 1 fixa é o valor de enfeite de quem não mede; só conta se variar.
    if (s.pressure !== undefined && s.pressure > 0) values.pressao = s.pressure;
    if (s.size !== undefined && s.size > 1) values.tamanho = s.size;

    for (const src of Object.keys(values) as ForceSource[]) {
      const v = values[src]!;
      touch.min[src] = Math.min(touch.min[src] ?? v, v);
      touch.max[src] = Math.max(touch.max[src] ?? v, v);
      const r = this.ranges[src];
      if (!r) this.ranges[src] = { lo: v, hi: v + FIRST_SPAN[src](v) };
      else {
        r.lo = Math.min(r.lo, v);
        r.hi = Math.max(r.hi, v);
      }
      if (touch.max[src]! - touch.min[src]! > LIVE_SPAN[src](touch.min[src]!)) this.live[src] = true;
    }

    let src: ForceSource | null = null;
    if (this.live.pressao && values.pressao !== undefined) src = 'pressao';
    else if (this.live.tamanho && values.tamanho !== undefined) src = 'tamanho';
    // Ainda sem prova: tenta pelo tamanho do toque, a não ser que já tenha desistido.
    else if (this.status() === 'detectando' && values.tamanho !== undefined) src = 'tamanho';
    if (!src) return null;

    const r = this.ranges[src]!;
    const span = Math.max(r.hi - r.lo, MIN_SPAN[src](r.lo));
    const raw = (values[src]! - r.lo) / span;
    const t = Math.min(1, Math.max(0, (raw - DEAD) / (1 - 2 * DEAD)));
    // Suaviza o tremor do dedo, mas responde rápido.
    touch.smooth += (t - touch.smooth) * 0.6;
    if (touch.smooth < 0.01) touch.smooth = 0;
    if (touch.smooth > 0.99) touch.smooth = 1;
    return touch.smooth;
  }

  /** Fim do toque: conta toques sem variação e deixa a calibração se ajustar devagar. */
  end(touch: ForceTouch): void {
    const sources = Object.keys(touch.min) as ForceSource[];
    if (!this.live.pressao && !this.live.tamanho) {
      const varied = sources.some((s) => touch.max[s]! - touch.min[s]! > LIVE_SPAN[s](touch.min[s]!));
      if (!varied) this.deadTouches++;
    }
    for (const s of sources) {
      const r = this.ranges[s];
      if (!r) continue;
      // O toque mais leve e o mais forte vão se aproximando do que o jogador faz de fato.
      r.lo += (touch.min[s]! - r.lo) * 0.15;
      if (touch.max[s]! < r.hi) r.hi += (Math.max(touch.max[s]!, r.lo + MIN_SPAN[s](r.lo)) - r.hi) * 0.05;
    }
  }

  toJSON(): object {
    return { ranges: this.ranges, live: this.live, deadTouches: this.deadTouches };
  }

  load(data: unknown): void {
    if (!data || typeof data !== 'object') return;
    const d = data as Partial<ForceGauge>;
    const okRange = (r: unknown): r is Range =>
      !!r && typeof r === 'object' && Number.isFinite((r as Range).lo) && Number.isFinite((r as Range).hi);
    for (const s of ['pressao', 'tamanho'] as ForceSource[]) {
      if (okRange(d.ranges?.[s])) this.ranges[s] = { ...d.ranges![s]! };
      if (d.live?.[s] === true) this.live[s] = true;
    }
    if (Number.isFinite(d.deadTouches)) this.deadTouches = Math.min(DEAD_TOUCHES, d.deadTouches as number);
  }
}

// ---- Zonas de toque ----

export type ThrottleMode = 'forca' | 'altura';

export interface ZoneState {
  active: boolean;
  /** Altura do círculo no medidor, 0 (topo) a 1 (base). */
  y: number;
  throttle: number;
}

interface PointerInfo {
  zone: number;
  order: number;
  force: ForceTouch | null;
}

/**
 * Divide o elemento em zonas verticais lado a lado, uma por jogador.
 * Em cada zona vale o dedo que encostou por último.
 * No modo `forca`, o acelerador vem da força do dedo; sem como medir, vem da altura.
 */
export class TouchZones {
  readonly zones: ZoneState[];
  /** Margens (px) que não contam na altura do dedo. */
  top = 0;
  bottom = 0;
  mode: ThrottleMode = 'forca';
  readonly gauge = new ForceGauge();
  onFirstTouch?: () => void;
  /** Chamado quando um dedo sai, para salvar a calibração e atualizar o menu. */
  onTouchEnd?: () => void;

  private readonly pointers = new Map<number, PointerInfo>();
  private order = 0;

  constructor(private readonly el: HTMLElement, zones = 2) {
    this.zones = Array.from({ length: zones }, () => ({ active: false, y: 1, throttle: 0 }));
    el.addEventListener('pointerdown', this.down, { passive: false });
    el.addEventListener('pointermove', this.move, { passive: false });
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
    el.addEventListener('lostpointercapture', this.up);
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => document.hidden && this.releaseAll());
  }

  controller(zone: number): Controller {
    return { read: () => this.zones[zone].throttle };
  }

  releaseAll(): void {
    this.pointers.clear();
    for (const z of this.zones) {
      z.active = false;
      z.throttle = 0;
    }
  }

  private down = (e: PointerEvent): void => {
    e.preventDefault();
    this.onFirstTouch?.();
    const zone = this.zoneOf(e.clientX);
    // Mouse não tem força: usa sempre a altura.
    const force = e.pointerType === 'mouse' ? null : this.gauge.begin();
    this.pointers.set(e.pointerId, { zone, order: ++this.order, force });
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* alguns navegadores recusam; tudo bem */
    }
    this.apply(this.pointers.get(e.pointerId)!, e);
  };

  private move = (e: PointerEvent): void => {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    e.preventDefault();
    // Mudança de pressão sem mexer o dedo também chega aqui; os navegadores juntam várias por quadro.
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of events.length ? events : [e]) this.measure(ptr, ev);
    for (const other of this.pointers.values()) {
      if (other.zone === ptr.zone && other.order > ptr.order) return; // um dedo mais novo manda nesta zona
    }
    this.apply(ptr, e);
  };

  private up = (e: PointerEvent): void => {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    this.pointers.delete(e.pointerId);
    if (ptr.force) {
      this.gauge.end(ptr.force);
      this.onTouchEnd?.();
    }
    const stillDown = [...this.pointers.values()].some((o) => o.zone === ptr.zone);
    if (!stillDown) {
      const z = this.zones[ptr.zone];
      z.active = false;
      z.throttle = 0;
    }
  };

  private zoneOf(clientX: number): number {
    const r = this.el.getBoundingClientRect();
    const i = Math.floor(((clientX - r.left) / r.width) * this.zones.length);
    return Math.min(this.zones.length - 1, Math.max(0, i));
  }

  private lastForce = new WeakMap<PointerInfo, number | null>();

  /** Lê a força de um evento; guarda o resultado do dedo. */
  private measure(ptr: PointerInfo, e: PointerEvent): void {
    if (!ptr.force) return;
    const size = e.width > 1 || e.height > 1 ? Math.sqrt(Math.max(1, e.width) * Math.max(1, e.height)) : undefined;
    this.lastForce.set(ptr, this.gauge.sample(ptr.force, { pressure: e.pressure, size }));
  }

  private apply(ptr: PointerInfo, e: PointerEvent): void {
    if (!this.lastForce.has(ptr)) this.measure(ptr, e);
    const z = this.zones[ptr.zone];
    z.active = true;
    const force = this.mode === 'forca' ? this.lastForce.get(ptr) ?? null : null;
    if (force !== null) {
      z.throttle = force;
      z.y = 1 - DEAD - force * (1 - 2 * DEAD); // o círculo do medidor acompanha a força
      return;
    }
    const r = this.el.getBoundingClientRect();
    const top = r.top + this.top;
    const height = Math.max(1, r.height - this.top - this.bottom);
    const y = Math.min(1, Math.max(0, (e.clientY - top) / height));
    z.y = y;
    z.throttle = throttleFromY(y);
  }
}
