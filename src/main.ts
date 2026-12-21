import './style.css';
import { CpuDriver, type Difficulty } from './ai';
import { Sound } from './audio';
import { KeyboardController, MaxController, TouchZones, type Controller, type ThrottleMode } from './input';
import { Race } from './race';
import {
  ACCENT_COLORS,
  BODY_COLORS,
  CAR_MODELS,
  DEFAULT_LOOKS,
  colorName,
  drawCarBody,
  raceLooks,
  type CarLook,
  type CarModel,
} from './cars';
import { Renderer, drawThumbnail, formatTime, type Insets } from './render';
import { buildTrack, type Track } from './track/geometry';
import { TRACKS } from './track/tracks';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- Configuração salva no aparelho ----

interface Config {
  modo: '2p' | 'cpu';
  dificuldade: Difficulty;
  voltas: number;
  mudo: boolean;
  pista: string;
  batidas: 'sim' | 'nao';
  /** Carros na pista, contando os jogadores (limitado pelo número de faixas). */
  carros: number;
  /** Carro de cada jogador, escolhido na garagem. */
  garagem: CarLook[];
  /** Acelerador pela força do dedo ou pela altura. */
  acelerador: ThrottleMode;
  musica: boolean;
}

const CONFIG_KEY = 'autorama.config.v1';
const config: Config = { modo: '2p', dificuldade: 'medio', voltas: 5, mudo: false, pista: TRACKS[0].id, batidas: 'sim', carros: 2, garagem: DEFAULT_LOOKS.map((l) => ({ ...l })), acelerador: 'forca', musica: true };
try {
  Object.assign(config, JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}'));
} catch {
  /* configuração corrompida: usa o padrão */
}
// Garagem salva por uma versão antiga ou corrompida: volta ao padrão.
const validLook = (l: CarLook | undefined) =>
  !!l && CAR_MODELS.some((m) => m.id === l.model) && /^#[0-9a-f]{6}$/i.test(l.body) && /^#[0-9a-f]{6}$/i.test(l.accent);
if (!Array.isArray(config.garagem) || config.garagem.length !== 2 || !config.garagem.every(validLook)) {
  config.garagem = DEFAULT_LOOKS.map((l) => ({ ...l }));
}
if (config.acelerador !== 'forca' && config.acelerador !== 'altura') config.acelerador = 'forca';
if (typeof config.musica !== 'boolean') config.musica = true;
const saveConfig = () => {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    /* modo privado sem armazenamento */
  }
};

// ---- Bloqueia gestos do navegador (zoom, seleção, menu) durante o jogo ----

for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu', 'selectstart']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener(
  'touchmove',
  (e) => {
    if (!(e.target as Element).closest('.painel')) e.preventDefault();
  },
  { passive: false },
);

// ---- Peças do jogo ----

const tracks = new Map<string, Track>();
/** Pista escolhida (montada uma vez e guardada). */
function currentTrack(): Track {
  const def = TRACKS.find((t) => t.id === config.pista) ?? TRACKS[0];
  if (!tracks.has(def.id)) tracks.set(def.id, buildTrack(def));
  return tracks.get(def.id)!;
}

const canvas = $<HTMLCanvasElement>('pista');
let renderer = new Renderer(canvas, currentTrack());
const sound = new Sound();
const touch = new TouchZones(canvas, 2);
touch.mode = config.acelerador;

// Calibração da força do dedo, guardada para não recomeçar do zero a cada visita.
const FORCE_KEY = 'autorama.forca.v1';
try {
  touch.gauge.load(JSON.parse(localStorage.getItem(FORCE_KEY) ?? 'null'));
} catch {
  /* calibração corrompida: começa do zero */
}
touch.onTouchEnd = () => {
  try {
    localStorage.setItem(FORCE_KEY, JSON.stringify(touch.gauge));
  } catch {
    /* sem armazenamento */
  }
};
const keys = [new KeyboardController(['KeyA', 'ShiftLeft']), new KeyboardController(['KeyL', 'ShiftRight', 'ArrowUp'])];

let race: Race;
let drivers: Controller[] = [];
let names: string[] = [];
let looks: CarLook[] = raceLooks(config.garagem, 2);
let paused = true;

sound.setMusic(config.musica);
const unlockAudio = () => {
  sound.unlock();
  sound.setMuted(config.mudo);
};
touch.onFirstTouch = unlockAudio;
document.addEventListener('pointerdown', unlockAudio, { capture: true });
document.addEventListener('keydown', unlockAudio, { capture: true });

// ---- Tamanho da tela e áreas seguras (notch) ----

function safeInsets(): Insets {
  const cs = getComputedStyle($('safe-probe'));
  const px = (v: string) => parseFloat(v) || 0;
  return { top: px(cs.paddingTop), right: px(cs.paddingRight), bottom: px(cs.paddingBottom), left: px(cs.paddingLeft) };
}

function layout(): void {
  const insets = safeInsets();
  renderer.resize(window.innerWidth, window.innerHeight, insets);
  touch.top = insets.top + 40;
  touch.bottom = insets.bottom + 12;
}
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 250));
layout();

// ---- Corrida ----

/** Troca o desenho de fundo quando a pista muda. */
function useTrack(): void {
  const track = currentTrack();
  if (race?.track === track) return;
  renderer = new Renderer(canvas, track);
  renderer.setLooks(looks);
  layout();
  race = new Race(track, { totalLaps: 1, cars: 2 });
}

/** Jogadores humanos no modo escolhido. */
const humanCount = () => (config.modo === '2p' ? 2 : 1);

/** Carros na corrida: pelo menos 2, no máximo um por faixa. */
function carCount(): number {
  return Math.max(2, Math.min(config.carros, currentTrack().lanes.length));
}

function startRace(): void {
  useTrack();
  const total = carCount();
  const humans = humanCount();
  race = new Race(currentTrack(), { totalLaps: config.voltas, cars: total, collisions: config.batidas === 'sim' });
  looks = raceLooks(config.garagem.slice(0, humans), total);
  renderer.setLooks(looks);
  if (humans === 1) {
    // Sozinho contra a CPU, o jogador pode usar qualquer metade da tela.
    drivers = [new MaxController([touch.controller(0), touch.controller(1), keys[0], keys[1]])];
    names = ['Você'];
  } else {
    drivers = [new MaxController([touch.controller(0), keys[0]]), new MaxController([touch.controller(1), keys[1]])];
    names = [colorName(looks[0].body), colorName(looks[1].body)];
  }
  const cpus = total - humans;
  const seed = Date.now() & 0xffff;
  for (let k = 0; k < cpus; k++) {
    drivers.push(new CpuDriver(race, humans + k, config.dificuldade, seed + k * 101));
    names.push(cpus === 1 ? 'CPU' : `CPU ${k + 1}`);
  }
  touch.releaseAll();
  sound.setupEngines(total);
  showPanel(null);
  paused = false;
  accumulator = 0;
  lastFrame = performance.now();
}

type Panel = 'menu' | 'pausa' | 'resultado' | 'garagem';

function showPanel(panel: Panel | null): void {
  for (const id of ['menu', 'pausa', 'resultado', 'garagem'] as Panel[]) $(id).hidden = id !== panel;
  $('btn-pausa').hidden = panel !== null;
  if (panel !== null) sound.stopEngines();
  // Na corrida a música fica mais baixa, para ouvir os motores.
  sound.setMusicLevel(panel === null ? 0.4 : 1);
}

function pause(): void {
  if (!race || race.state.phase === 'finished' || paused) return;
  paused = true;
  touch.releaseAll();
  showPanel('pausa');
}

function showResult(): void {
  const st = race.state;
  const winner = st.winner ?? 0;
  const title = $('vencedor');
  title.textContent =
    names[winner] === 'Você' ? 'Você venceu!' : names[winner] === 'CPU' ? 'A CPU venceu!' : `${names[winner]} venceu!`;
  title.style.color = looks[winner].body;

  const dt = race.p.dt;
  const rows = race
    .standings()
    .map((i, k) => {
      const car = st.cars[i];
      const time =
        car.finishedTick !== null ? formatTime((car.finishedTick - st.startTick) * dt) : `${car.laps}/${st.totalLaps} voltas`;
      const best = formatTime(car.bestLapTicks !== null ? car.bestLapTicks * dt : null);
      return `<tr><td>${k + 1}º</td><td style="color:${looks[i].body};font-weight:700">${names[i]}</td><td>${time}</td><td>${best}</td><td>${car.crashes}</td></tr>`;
    })
    .join('');
  $('tabela').innerHTML = `<tr><th></th><th></th><th>Tempo</th><th>Melhor volta</th><th>Saídas</th></tr>${rows}`;

  // Deixa ver os carros cruzarem a linha antes de mostrar o resultado.
  setTimeout(() => {
    if (race.state.phase === 'finished') {
      paused = true;
      showPanel('resultado');
    }
  }, 1600);
}

// ---- Laço principal: física em passo fixo, desenho a cada quadro ----

let accumulator = 0;
let lastFrame = performance.now();

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = race.p.dt;
  if (!paused) {
    accumulator += Math.min(0.25, (now - lastFrame) / 1000);
    let steps = 0;
    while (accumulator >= dt && steps < 30) {
      race.step(drivers.map((d) => d.read()));
      for (const ev of race.state.events) {
        switch (ev.type) {
          case 'light':
            sound.light();
            break;
          case 'go':
            sound.go();
            break;
          case 'crash':
            sound.crash();
            navigator.vibrate?.(60);
            break;
          case 'lap':
            sound.lap(ev.best);
            break;
          case 'finish':
            sound.fanfare();
            showResult();
            break;
        }
      }
      accumulator -= dt;
      steps++;
    }
    race.state.cars.forEach((car, i) => sound.engine(i, car.off ? 0 : car.v / race.p.vMax, car.throttle));
  }
  lastFrame = now;
  renderer.draw(race, {
    nomes: names,
    // Contra a CPU, o círculo do dedo aparece no medidor do jogador, seja qual for a metade usada.
    zones: humanCount() === 1 ? [touch.zones[0].active ? touch.zones[0] : touch.zones[1]] : touch.zones,
  });
}

// Corrida parada só para desenhar a pista atrás do menu.
race = new Race(currentTrack(), { totalLaps: 1, cars: 2 });
looks = raceLooks(config.garagem, 2);
renderer.setLooks(looks);
names = looks.map((l) => colorName(l.body));
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => document.hidden && pause());

// ---- Menu ----

function refreshMenu(): void {
  document.querySelectorAll<HTMLElement>('.grupo[data-opcao]').forEach((group) => {
    const key = group.dataset.opcao as keyof Config;
    group.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.classList.toggle('ativo', b.dataset.valor === config[key]);
    });
  });
  const track = currentTrack();
  const total = carCount();
  const cpus = total - humanCount();
  $('linha-dificuldade').hidden = cpus === 0;
  $('linha-carros').hidden = track.lanes.length <= 2;
  $('carros').textContent = String(total);
  $('carros-detalhe').textContent =
    humanCount() === 1 ? `você + ${cpus} CPU` : cpus ? `2 jogadores + ${cpus} CPU` : '2 jogadores';
  $('voltas').textContent = String(config.voltas);
  $('pista-nome').textContent = track.def.nome;
  const bridges = track.crossings.filter((c) => c.bridge).length;
  const crossings = track.crossings.length - bridges;
  $('pista-detalhe').textContent = [
    `${track.lanes.length} faixas`,
    crossings ? `${crossings} cruzamento${crossings > 1 ? 's' : ''}` : '',
    bridges ? 'ponte' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  drawThumbnail($<HTMLCanvasElement>('pista-miniatura'), track);
  $('btn-som').textContent = config.mudo ? '🔇' : '🔊';
  $('btn-musica').classList.toggle('desligado', !config.musica);
  $('btn-musica').setAttribute('aria-pressed', String(config.musica));
  touch.mode = config.acelerador;
  const status = touch.gauge.status();
  $('acelerador-detalhe').textContent =
    config.acelerador === 'altura'
      ? ''
      : status === 'pressao'
        ? 'pressão detectada'
        : status === 'tamanho'
          ? 'pelo apoio do dedo'
          : status === 'indisponivel'
            ? 'sem sensor: usando a altura'
            : 'aprende no 1º toque';
}

document.querySelectorAll<HTMLElement>('.grupo[data-opcao]').forEach((group) =>
  group.addEventListener('click', (e) => {
    const b = (e.target as Element).closest('button');
    if (!b) return;
    (config as unknown as Record<string, string>)[group.dataset.opcao as string] = b.dataset.valor as string;
    saveConfig();
    refreshMenu();
  }),
);

const changeLaps = (delta: number) => {
  config.voltas = Math.max(1, Math.min(50, config.voltas + delta));
  saveConfig();
  refreshMenu();
};
const changeTrack = (delta: number) => {
  const i = TRACKS.findIndex((t) => t.id === currentTrack().def.id);
  config.pista = TRACKS[(i + delta + TRACKS.length) % TRACKS.length].id;
  saveConfig();
  useTrack();
  refreshMenu();
};
$('pista-anterior').addEventListener('click', () => changeTrack(-1));
$('pista-proxima').addEventListener('click', () => changeTrack(1));
const changeCars = (delta: number) => {
  config.carros = Math.max(2, Math.min(currentTrack().lanes.length, carCount() + delta));
  saveConfig();
  refreshMenu();
};
$('carros-menos').addEventListener('click', () => changeCars(-1));
$('carros-mais').addEventListener('click', () => changeCars(1));
$('voltas-menos').addEventListener('click', () => changeLaps(-1));
$('voltas-mais').addEventListener('click', () => changeLaps(1));
$('btn-musica').addEventListener('click', () => {
  config.musica = !config.musica;
  sound.setMusic(config.musica);
  saveConfig();
  refreshMenu();
});
$('btn-som').addEventListener('click', () => {
  config.mudo = !config.mudo;
  sound.setMuted(config.mudo);
  saveConfig();
  refreshMenu();
});

$('btn-correr').addEventListener('click', startRace);
$('btn-garagem').addEventListener('click', openGarage);
$('btn-garagem-pronto').addEventListener('click', () => {
  // Mostra atrás do menu os carros dos jogadores parados na largada, já com a cara nova.
  race = new Race(currentTrack(), { totalLaps: 1, cars: 2 });
  looks = raceLooks(config.garagem, 2);
  renderer.setLooks(looks);
  names = looks.map((l) => colorName(l.body));
  showPanel('menu');
});
$('btn-revanche').addEventListener('click', startRace);
$('btn-reiniciar').addEventListener('click', startRace);
$('btn-menu').addEventListener('click', () => showPanel('menu'));
$('btn-menu-pausa').addEventListener('click', () => showPanel('menu'));
$('btn-pausa').addEventListener('click', pause);
$('btn-continuar').addEventListener('click', () => {
  showPanel(null);
  sound.setupEngines(race.state.cars.length);
  paused = false;
  lastFrame = performance.now();
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') pause();
});

// Dica de "Adicionar à Tela de Início" só no iPhone/iPad fora do modo app.
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone =
  (navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
$('dica-instalar').hidden = !(isIOS && !isStandalone);

refreshMenu();
showPanel('menu');

// Funciona offline depois da primeira visita (só no site publicado).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// ---- Garagem ----

let garagePlayer = 0;

function openGarage(): void {
  showPanel('garagem');
  refreshGarage();
}

function refreshGarage(): void {
  const look = config.garagem[garagePlayer];
  const other = config.garagem[1 - garagePlayer];

  $('garagem-jogador')
    .querySelectorAll<HTMLButtonElement>('button')
    .forEach((b) => b.classList.toggle('ativo', Number(b.dataset.jogador) === garagePlayer));

  const models = $('garagem-modelo');
  models.replaceChildren(
    ...CAR_MODELS.map((m) => {
      const b = document.createElement('button');
      b.textContent = m.nome;
      b.classList.toggle('ativo', m.id === look.model);
      b.addEventListener('click', () => updateLook({ model: m.id as CarModel }));
      return b;
    }),
  );

  const swatch = (nome: string, cor: string, ativo: boolean, onPick: () => void, takenBy?: string) => {
    const b = document.createElement('button');
    b.style.background = cor;
    b.setAttribute('aria-label', nome);
    b.title = takenBy ? `${nome} (escolhida pelo ${takenBy})` : nome;
    b.classList.toggle('ativo', ativo);
    b.disabled = !!takenBy;
    b.addEventListener('click', onPick);
    return b;
  };
  const otherName = `Jogador ${2 - garagePlayer}`;
  $('garagem-cor').replaceChildren(
    ...BODY_COLORS.map((c) =>
      swatch(c.nome, c.cor, c.cor === look.body, () => updateLook({ body: c.cor }), c.cor === other.body ? otherName : undefined),
    ),
  );
  $('garagem-detalhe').replaceChildren(
    ...ACCENT_COLORS.map((c) => swatch(c.nome, c.cor, c.cor === look.accent, () => updateLook({ accent: c.cor }))),
  );

  drawGaragePreview($<HTMLCanvasElement>('garagem-carro'), look);
}

function updateLook(change: Partial<CarLook>): void {
  config.garagem[garagePlayer] = { ...config.garagem[garagePlayer], ...change };
  saveConfig();
  refreshGarage();
}

$('garagem-jogador').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button');
  if (!b) return;
  garagePlayer = Number(b.dataset.jogador);
  refreshGarage();
});

/** Carro grande sobre um pedaço de pista, para a garagem. */
function drawGaragePreview(c: HTMLCanvasElement, look: CarLook): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = c.clientWidth;
  const h = c.clientHeight;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#3b3d42';
  ctx.fillRect(0, 0, w, h);
  // Trilho da faixa, na cor do carro
  ctx.fillStyle = '#b8bcc4';
  ctx.fillRect(0, h / 2 - 3.5, w, 7);
  ctx.fillStyle = '#111';
  ctx.fillRect(0, h / 2 - 1.5, w, 3);
  ctx.fillStyle = look.body;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(0, h / 2 - 0.5, w, 1);
  ctx.globalAlpha = 1;
  const scale = Math.min(w / 34, h / 20);
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-0.12);
  ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(-13 + 1.2, -6.5 + 1.6, 26, 13);
  drawCarBody(ctx, look);
}
