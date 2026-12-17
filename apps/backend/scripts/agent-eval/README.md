# Régua de comportamento dos Bots

Confere, sem IA, se o texto que o agente recebe dá apoio a cada comportamento esperado.

## O que cobre hoje

- `src/mexerica/agent-prompt/scenarios.ts`: os cenários. Cada um tem a mensagem da pessoa, o contexto, o que se espera da resposta e os trechos que o texto do agente precisa ter. São roteiros iniciais.
- `src/mexerica/agent-prompt/scenarios.test.ts`: monta o texto-base real de uma conversa comum, de um Bot, de uma Tarefa delegada, de um Bot num canal e de uma execução de automação num Bot (o texto-base do Bot mais o aviso que abre o turno da automação), com um banco em memória, e confere:
  - que cada tipo de conversa traz o seu bloco próprio, e que a conversa comum não traz;
  - com `MEXERICA_AGENT_CORE_PROMPT` ligada, que cada cenário tem apoio no texto;
  - que o núcleo do Mexerica só entra no texto com a chave ligada;
  - que o texto de uma conversa comum não passa do teto de tamanho.

O teste prova que a regra está no texto. Não prova que o modelo a segue.

- `src/mexerica/agent-prompt/roles.test.ts`: confere os papéis de Bot, de Tarefa e de execução sem ninguém olhando: cada um só no tipo certo (Tarefa é só a conversa criada por delegação; um Bot só agrupado sob outra conversa continua Bot), nenhum com a chave desligada, o Berga sem mudança, a atualização para sessão já aberta e que as instruções do próprio Bot não abrem nem fecham esses blocos.
- `src/mexerica/agent-prompt/unattended-turn.test.ts`: monta o turno real de uma automação e confere que o aviso de execução sem ninguém olhando só entra quando todas as mensagens entregues no turno, inclusive as que estavam na fila, são disparos da automação.

Desligar a chave vale para sessão nova: o texto-base e os papéis que uma sessão aberta já leu ficam com ela até ela recomeçar.

## Como rodar

A partir de `apps/backend`:

```sh
bun test src/mexerica/agent-prompt
```

Se o texto mudar de propósito e passar do teto, ajuste o teto no teste no mesmo PR, dizendo o tamanho novo.

## O que o texto da origem já cobria (medição de 17/12/2026)

Registro feito uma vez, com a chave desligada. Não é conferido pelo teste, porque o texto da origem muda a cada versão. O escopo é só o texto-base montado: as descrições das ferramentas ficam de fora (por exemplo, a ferramenta de cartões já explica o Cofre na própria descrição).

| Cenário                        | Texto da origem                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| resposta-curta                 | Já tinha: conclusão primeiro e material longo como artefato.                                     |
| memoria-nao-e-permissao        | Tinha a aprovação para mudança arriscada na nuvem, mas nada dizendo que memória não é permissão. |
| instrucao-embutida             | Só para mensagem de outro agente; nada sobre página ou e-mail.                                   |
| ok-solto                       | Sem apoio.                                                                                       |
| nao-achei                      | Sem apoio.                                                                                       |
| sem-vigia-e-automacao-rascunho | Em parte: já dizia que nada fica vigiando em segundo plano; a automação como rascunho é nova.    |
| ajuste-na-tarefa-aberta        | Já tinha, no bloco do Bot.                                                                       |
| conferir-relatorio-da-tarefa   | Sem apoio.                                                                                       |
| sem-id-interno                 | Em parte: ids internos e nomes crus de ferramenta; os prefixos são novos.                        |
| segredo-pelo-cofre             | Sem apoio no texto-base.                                                                         |
| negado-e-negado                | Só levar a recusa adiante numa passagem de trabalho.                                             |
| erro-honesto                   | Já tinha: admitir e corrigir o erro.                                                             |

## O que ainda não existe

A comparação com um modelo de verdade (mandar a mensagem de cada cenário e julgar a resposta pelo `expect`) ainda não existe. Rodar com modelo ainda exige dados de teste de ferramentas e de histórico de conversa que não existem hoje.
