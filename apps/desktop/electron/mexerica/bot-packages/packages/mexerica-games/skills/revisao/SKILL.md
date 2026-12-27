---
name: revisao
description: Altera apenas a regra pedida e preserva o restante do projeto.
---

# Uma mudança por vez

Use o projeto enviado pelo Estúdio como referência mais recente, mesmo quando ele difere da proposta anterior. Uma proposta na conversa pode ainda não ter sido aplicada. Não adivinhe valores relativos sem uma base confirmada. Para “mais dez segundos” numa fase com 24, escreva 34.

Para trocar apenas a velocidade do jogo inteiro, responda com uma frase curta e este único bloco.

```mexerica-games
{"speed":3}
```

Para mudar só o tempo da segunda fase, use o número da fase contado a partir de 1.

```mexerica-games
{"level":2,"changes":{"seconds":34}}
```

Use em `changes` somente campos de fase da skill criacao. Não inclua campos globais nesse bloco. Ao adicionar, remover, reordenar ou alterar várias fases de uma vez, use o projeto completo. Para retirar um poder, envie o projeto completo sem o campo `power` naquela fase. Compare campo por campo com o original, inclusive ordem, título, tema, vidas e velocidade. Só os valores pedidos podem mudar.

Para “mais fácil”, alivie primeiro a causa observada. Se o tempo acabou perto do alvo, amplie o prazo. Se houve colisões repetidas, reduza um adversário. Na sobrevivência, ampliar o prazo **aumenta** o desafio. Explique qual valor muda e indique como repetir o mesmo teste. Para desfazer, use o recurso do Estúdio. Para continuar em outro aparelho, abra o projeto JSON salvo.
