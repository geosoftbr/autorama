# geosoft Autorama 27'

Jogo de autorama para o navegador: dois jogadores no mesmo celular (cada um usa metade da tela) ou contra a CPU.
Cinco pistas (uma com ponte e uma de 4 faixas), até 4 carros, batidas nos cruzamentos e garagem para escolher modelo e cores.

Jogue em: https://geosoftbr.github.io/autorama/

## Desenvolvimento

```bash
npm install
npm run dev      # servidor local com recarga automática
npm test         # testes da física, da pista e da CPU
npm run build    # gera o site em dist/
```

Cada push na branch `main` roda os testes, faz o build e publica no GitHub Pages (`.github/workflows/deploy.yml`).

## Organização do código

| Arquivo | O que faz |
|---|---|
| `src/main.ts` | Menus, configuração salva e laço principal do jogo |
| `src/race.ts` | Regras da corrida: largada, voltas, saídas de pista, vencedor |
| `src/physics.ts` | Parâmetros e fórmulas de velocidade e limite de curva |
| `src/track/geometry.ts` | Geometria das faixas a partir das peças (retas, curvas, trocas de faixa, pontes) e cálculo dos cruzamentos |
| `src/track/tracks.ts` | Definição das pistas |
| `src/cars.ts` | Modelos e cores dos carros, e o desenho de cada modelo |
| `src/ai.ts` | Piloto da CPU e níveis de dificuldade |
| `src/input.ts` | Controles: toque em metades da tela (pela força ou pela altura do dedo) e teclado |
| `src/render.ts` | Desenho da pista, das pontes, dos carros, do HUD e das miniaturas |
| `src/audio.ts` | Sons sintetizados (motores, semáforo, batidas) |
| `src/music.ts` | Tema 8 bits original, composto em texto e tocado ao vivo |
| `vite.config.ts` | Build e geração do `sw.js` para jogar offline |

## Como criar uma pista

As pistas ficam em `src/track/tracks.ts`, descritas peça por peça pela linha central:
`reta(comprimento)`, `curva(raio, ângulo)` (ângulo positivo vira para a direita) e `troca(comprimento)` (as faixas trocam de lado).
Uma peça pode ir para a ponte com `level: 1`.

Para a pista ser justa, cada faixa precisa virar o mesmo tanto por dentro e por fora. Pistas em oito já são assim; nas outras, use peças de troca.
Os testes conferem que a pista fecha o circuito, que todas as faixas têm o mesmo comprimento e que a CPU consegue terminar.
