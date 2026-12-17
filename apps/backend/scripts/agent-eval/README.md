# Régua de comportamento dos Bots

Confere, sem IA, se o texto que o agente recebe dá apoio a cada comportamento esperado.

## O que cobre hoje

- `src/mexerica/agent-prompt/scenarios.ts`: os cenários. Cada um tem a mensagem da pessoa, o contexto, o que se espera da resposta e os trechos que o texto do agente precisa ter.
- `src/mexerica/agent-prompt/scenarios.test.ts`: monta o texto real de uma conversa comum, de um Bot, de uma Tarefa delegada e de um Bot num canal, com um banco em memória, e confere:
  - com `MEXERICA_AGENT_CORE_PROMPT` ligada, que cada cenário tem apoio no texto;
  - com a chave desligada, o que o texto da origem já cobria e o que não tinha apoio;
  - que o texto de uma conversa comum não passa do teto de tamanho.

O teste prova que a regra está no texto. Não prova que o modelo a segue.

## Como rodar

A partir de `apps/backend`:

```sh
bun test src/mexerica/agent-prompt/scenarios.test.ts
```

Se o texto mudar de propósito e passar do teto, ajuste o teto no teste no mesmo PR, dizendo o tamanho novo.

## O que ainda não existe

A comparação com um modelo de verdade (mandar a mensagem de cada cenário e julgar a resposta pelo `expect`) ainda não existe. Os cenários já estão prontos para ela.
