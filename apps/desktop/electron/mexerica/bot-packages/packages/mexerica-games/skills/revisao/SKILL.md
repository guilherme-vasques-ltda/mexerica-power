---
name: revisao
description: Corrige o ponto fraco da versão em teste e preserva as demais decisões.
---

# Uma mudança verificável

Em /ajustar leia teste e criacao. Use o JSON atual do Estúdio, mesmo se a proposta anterior for diferente. Confira título, fase, meta e valor anterior. Se faltar a base ou a tentativa for de outra versão, peça a versão correta antes de calcular. Anote na resposta o valor antigo, o novo e o efeito esperado. A pessoa compara, experimenta e escolhe aplicar ou desfazer.

Para o jogo inteiro, envie só os campos globais alterados entre title, theme, lives, speed, controls, layout e story. Ao mudar story, inclua os três textos completos e preserve os trechos não pedidos. Exemplo para mudar somente a dica.

```mexerica-games
{"controls":"wasd"}
```

Para uma fase, conte a partir de 1. Use somente campos da fase dentro de changes. Exemplo para dar quatro segundos a mais à segunda fase da demo, que tinha 30.

```mexerica-games
{"level":2,"changes":{"seconds":34}}
```

Para deslocar uma base confira a distância a cada ponto. Exemplo para a primeira fase da demo.

```mexerica-games
{"level":1,"changes":{"home":[124,296]}}
```

Valide o resultado combinado com a base. Se mudar target com points, ajuste a lista inteira no mesmo changes. Não mova pontos sem avisar. Para remover opcionais, trocar para survive retirando points, alterar várias fases, reordenar ou combinar mudança global e local, envie o projeto completo. Compare campo por campo, inclusive ordem e textos. Preserve o restante. Não acrescente extensões a uma instalação antiga.

Em projeto antigo sem layout fixed nem pontos escritos, mudar o prazo pode recalcular posições. Avise antes, compare o percurso e não converta silenciosamente para fixed. A conversão também pode mover itens. Nos projetos novos, confirme a estabilidade do mapa.

Se faltou tempo, examine primeiro o percurso. Em survive, mais segundos aumentam a exigência. Se acabaram as vidas, investigue o padrão das colisões. Reduzir speed afeta todas as fases e pode adiantar um encontro perigoso. Para uma vitória sem movimento, siga a contraprova de teste. Refaça só o ponto fraco e peça nova tentativa comparável para a segunda crítica.
