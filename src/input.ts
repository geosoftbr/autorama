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

export interface ZoneState {
  active: boolean;
  /** Altura do dedo, 0 (topo) a 1 (base). */
  y: number;
  throttle: number;
}

/**
 * Divide o elemento em zonas verticais lado a lado, uma por jogador.
 * Em cada zona vale o dedo que encostou por último.
 */
export class TouchZones {
  readonly zones: ZoneState[];
  /** Margens (px) que não contam na altura do dedo. */
  top = 0;
  bottom = 0;
  onFirstTouch?: () => void;

  private readonly pointers = new Map<number, { zone: number; order: number }>();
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
    this.pointers.set(e.pointerId, { zone, order: ++this.order });
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* alguns navegadores recusam; tudo bem */
    }
    this.apply(zone, e.clientY);
  };

  private move = (e: PointerEvent): void => {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    e.preventDefault();
    for (const other of this.pointers.values()) {
      if (other.zone === ptr.zone && other.order > ptr.order) return; // um dedo mais novo manda nesta zona
    }
    this.apply(ptr.zone, e.clientY);
  };

  private up = (e: PointerEvent): void => {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    this.pointers.delete(e.pointerId);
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

  private apply(zone: number, clientY: number): void {
    const r = this.el.getBoundingClientRect();
    const top = r.top + this.top;
    const height = Math.max(1, r.height - this.top - this.bottom);
    const y = Math.min(1, Math.max(0, (clientY - top) / height));
    const z = this.zones[zone];
    z.active = true;
    z.y = y;
    z.throttle = throttleFromY(y);
  }
}
