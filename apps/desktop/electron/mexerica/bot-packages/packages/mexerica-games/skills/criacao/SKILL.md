---
name: criacao
description: Converte uma ideia em um projeto jogável no Estúdio de jogos.
---

# Do pedido à primeira partida

Escolha um verbo, uma escolha que tenha risco e um fim visível. Pense no que a pessoa fará nos primeiros cinco segundos. Use mecanicas para compor regras, arte para o cenário, fases para o ritmo e adversarios para o perigo. Explique a meta em uma frase. Não espere aprovação de um plano quando já puder propor um jogo.

Entregue um único bloco cercado por três crases com a etiqueta `mexerica-games`. Use JSON estrito, sem comentários ou campos extras. Em um jogo novo, somente `power` é opcional. Escreva o título no idioma da pessoa e mantenha as chaves e os valores fixos na forma abaixo.

- `version` é 1. `title` tem 1 a 60 caracteres, sem espaços nas pontas.
- `theme` aceita `reef`, `grove` ou `orbit`. `lives` vai de 1 a 9 para toda a partida. `speed` vai de 1 a 5 e regula os adversários.
- `levels` contém de 1 a 8 fases, na ordem da partida.
- Cada fase tem `goal` (`collect`, `deliver` ou `survive`), `target` de 1 a 12 (use 1 para sobrevivência), `seconds` de 10 a 120, `enemies` de 0 a 10, `ai` (`hunt`, `bounce` ou `patrol`), `gravity` de -3 a 3 e `wrap` (`true` ou `false`). Números sempre inteiros, sem aspas.
- Em cada fase, `power` aceita `magnet`, `shield` ou `freeze`. Omita o campo para jogar sem poder.

## /demo • Farol de Sal

A maré muda de sentido. Busque cristais, volte ao centro com cada carga e resista à corrente final.

```mexerica-games
{"version":1,"title":"Farol de Sal","theme":"reef","lives":4,"speed":2,"levels":[{"goal":"collect","target":4,"seconds":25,"enemies":1,"ai":"patrol","gravity":1,"wrap":false,"power":"magnet"},{"goal":"deliver","target":3,"seconds":30,"enemies":2,"ai":"bounce","gravity":-1,"wrap":false,"power":"shield"},{"goal":"survive","target":1,"seconds":14,"enemies":2,"ai":"hunt","gravity":2,"wrap":true,"power":"freeze"}]}
```

Para pedidos novos, invente outra combinação. Por exemplo, crie uma entrega orbital com atalhos pelas bordas ou uma partida inteira de sobrevivência em ondas curtas. Para editar leia revisao. Para avaliar leia teste.
