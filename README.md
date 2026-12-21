# Autorama

Jogo de autorama para o navegador: dois jogadores no mesmo celular (cada um usa metade da tela) ou contra a CPU.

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
| `src/track/geometry.ts` | Geometria das faixas a partir das peças (retas e curvas) |
| `src/track/tracks.ts` | Definição das pistas |
| `src/ai.ts` | Piloto da CPU e níveis de dificuldade |
| `src/input.ts` | Controles: toque em metades da tela e teclado |
| `src/render.ts` | Desenho da pista, dos carros e do HUD no canvas |
| `src/audio.ts` | Sons sintetizados (motores, semáforo, batidas) |
| `vite.config.ts` | Build e geração do `sw.js` para jogar offline |
