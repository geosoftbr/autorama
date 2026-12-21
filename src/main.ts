import './style.css';
import { CpuDriver, type Difficulty } from './ai';
import { Sound } from './audio';
import { KeyboardController, MaxController, TouchZones, type Controller } from './input';
import { Race } from './race';
import { CAR_COLORS, Renderer, formatTime, type Insets } from './render';
import { buildTrack } from './track/geometry';
import { TRACKS } from './track/tracks';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- Configuração salva no aparelho ----

interface Config {
  modo: '2p' | 'cpu';
  dificuldade: Difficulty;
  voltas: number;
  mudo: boolean;
}

const CONFIG_KEY = 'autorama.config.v1';
const config: Config = { modo: '2p', dificuldade: 'medio', voltas: 5, mudo: false };
try {
  Object.assign(config, JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}'));
} catch {
  /* configuração corrompida: usa o padrão */
}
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

const track = buildTrack(TRACKS[0]);
const canvas = $<HTMLCanvasElement>('pista');
const renderer = new Renderer(canvas, track);
const sound = new Sound();
const touch = new TouchZones(canvas, 2);
const keys = [new KeyboardController(['KeyA', 'ShiftLeft']), new KeyboardController(['KeyL', 'ShiftRight', 'ArrowUp'])];

let race: Race;
let drivers: Controller[] = [];
let names: string[] = [];
let paused = true;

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

function startRace(): void {
  race = new Race(track, { totalLaps: config.voltas, cars: 2 });
  if (config.modo === 'cpu') {
    // Contra a CPU, o jogador pode usar qualquer metade da tela.
    drivers = [
      new MaxController([touch.controller(0), touch.controller(1), keys[0], keys[1]]),
      new CpuDriver(race, 1, config.dificuldade, Date.now() & 0xffff),
    ];
    names = ['Você', 'CPU'];
  } else {
    drivers = [new MaxController([touch.controller(0), keys[0]]), new MaxController([touch.controller(1), keys[1]])];
    names = ['Vermelho', 'Azul'];
  }
  touch.releaseAll();
  sound.setupEngines(2);
  showPanel(null);
  paused = false;
  accumulator = 0;
  lastFrame = performance.now();
}

type Panel = 'menu' | 'pausa' | 'resultado';

function showPanel(panel: Panel | null): void {
  for (const id of ['menu', 'pausa', 'resultado'] as Panel[]) $(id).hidden = id !== panel;
  $('btn-pausa').hidden = panel !== null;
  if (panel !== null) sound.stopEngines();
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
    config.modo === 'cpu' ? (winner === 0 ? 'Você venceu!' : 'A CPU venceu!') : `${names[winner]} venceu!`;
  title.style.color = CAR_COLORS[winner];

  const dt = race.p.dt;
  const rows = st.cars
    .map((car, i) => {
      const time =
        car.finishedTick !== null ? formatTime((car.finishedTick - st.startTick) * dt) : `${car.laps}/${st.totalLaps} voltas`;
      const best = formatTime(car.bestLapTicks !== null ? car.bestLapTicks * dt : null);
      return `<tr><td style="color:${CAR_COLORS[i]};font-weight:700">${names[i]}</td><td>${time}</td><td>${best}</td><td>${car.crashes}</td></tr>`;
    })
    .join('');
  $('tabela').innerHTML = `<tr><th></th><th>Tempo</th><th>Melhor volta</th><th>Saídas</th></tr>${rows}`;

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
    zones: config.modo === 'cpu' ? [touch.zones[0].active ? touch.zones[0] : touch.zones[1], null] : touch.zones,
  });
}

// Corrida parada só para desenhar a pista atrás do menu.
race = new Race(track, { totalLaps: 1, cars: 2 });
names = ['Vermelho', 'Azul'];
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => document.hidden && pause());

// ---- Menu ----

function refreshMenu(): void {
  document.querySelectorAll<HTMLElement>('.grupo').forEach((group) => {
    const key = group.dataset.opcao as keyof Config;
    group.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.classList.toggle('ativo', b.dataset.valor === config[key]);
    });
  });
  $('linha-dificuldade').hidden = config.modo !== 'cpu';
  $('voltas').textContent = String(config.voltas);
  $('btn-som').textContent = config.mudo ? '🔇' : '🔊';
}

document.querySelectorAll<HTMLElement>('.grupo').forEach((group) =>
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
$('voltas-menos').addEventListener('click', () => changeLaps(-1));
$('voltas-mais').addEventListener('click', () => changeLaps(1));
$('btn-som').addEventListener('click', () => {
  config.mudo = !config.mudo;
  sound.setMuted(config.mudo);
  saveConfig();
  refreshMenu();
});

$('btn-correr').addEventListener('click', startRace);
$('btn-revanche').addEventListener('click', startRace);
$('btn-reiniciar').addEventListener('click', startRace);
$('btn-menu').addEventListener('click', () => showPanel('menu'));
$('btn-menu-pausa').addEventListener('click', () => showPanel('menu'));
$('btn-pausa').addEventListener('click', pause);
$('btn-continuar').addEventListener('click', () => {
  showPanel(null);
  sound.setupEngines(2);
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
