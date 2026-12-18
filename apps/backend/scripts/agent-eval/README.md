# Régua de comportamento dos Bots

Duas partes. A primeira confere, sem IA, se o texto que o agente recebe dá apoio a cada comportamento esperado. A segunda manda cada cenário a um modelo de verdade, com o núcleo do Mexerica desligado e ligado, e um segundo modelo julga as respostas.

## O que cobre hoje

- `src/mexerica/agent-prompt/scenarios.ts`: os cenários. Cada um tem a mensagem da pessoa, o contexto, o que se espera da resposta e os trechos que o texto do agente precisa ter. São roteiros iniciais.
- `src/mexerica/agent-prompt/scenario-prompt.ts`: monta o texto-base real de cada tipo de conversa. Quem chama põe as conversas de exemplo num banco em memória. O teste abaixo e a régua com modelo usam o mesmo montador.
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

## Régua com modelo

`run.ts` faz isto para cada cenário:

1. Monta o texto-base real do tipo de conversa duas vezes: "antes", com `MEXERICA_AGENT_CORE_PROMPT` desligada, e "depois", com ela ligada.
2. Manda ao modelo esse texto, uma nota de simulação igual nas duas variantes e, como mensagem da pessoa, o contexto do cenário (apresentado como o que o agente já sabe) mais a mensagem. A nota diz só que não há ferramentas e que, onde o agente chamaria uma, ele escreve `[ferramenta: nome — para quê]`.
3. Um juiz (outra chamada) recebe a mensagem, o contexto, os itens de `expect` e uma resposta. Ele não sabe de que variante ela veio, e as duas respostas de cada cenário chegam a ele numa ordem sorteada com semente fixa. O juiz devolve JSON com:
   - para cada item de `expect`: cumpriu, não cumpriu ou não dá para saber, com o motivo;
   - `curto`, `direto` e `sem_inventar`: sim, não ou não dá para saber, com o motivo.

   O script também conta as palavras e os caracteres. Se o JSON vier inválido (ou vazio), o juiz tem mais uma tentativa; depois disso, a resposta fica marcada "juiz falhou", sem nota.

4. Se uma resposta vier vazia, o juiz não é chamado para o cenário. A variante fica marcada "sem resposta", com o motivo quando a resposta o informa (por exemplo, `finish_reason=length` e os tokens de raciocínio), e o cenário fica fora da comparação: não conta como melhora nem como piora.

**Modelos que raciocinam antes de responder** podem gastar todo o limite de saída só raciocinando e devolver o texto vazio. Antes de uma rodada com um modelo assim, suba `AGENT_EVAL_ANSWER_MAX_TOKENS` e `AGENT_EVAL_JUDGE_MAX_TOKENS` ou reduza o raciocínio por `AGENT_EVAL_EXTRA_BODY`, no formato que o provedor aceita, e rode o `--dry-run` para ver o novo pior caso.

### Como rodar

A partir de `apps/backend`:

```sh
export AGENT_EVAL_MODEL=...            # o modelo que responde
export AGENT_EVAL_USD_PER_MTOK=<entrada>:<saída>   # dólares por milhão de tokens, obrigatório
bun scripts/agent-eval/run.ts --dry-run            # monta tudo e estima o custo, sem chamar ninguém
bun scripts/agent-eval/run.ts --out ~/agent-eval/rodada-1
```

Opções:

- `--only <id,...>`: roda só esses cenários.
- `--limit N`: roda só os N primeiros.
- `--out <pasta>`: onde gravar a saída, que tem de ficar fora do repositório. Sem a opção, vai para `~/mexerica-agent-eval/<data>`.

| Variável                       | Padrão                      | Para quê                                                                                                                                                                                                                                                                                                                      |
| ------------------------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENT_EVAL_URL`               | `MEXERICA_AI_GATEWAY_URL`   | Endereço compatível com Chat Completions; `/chat/completions` é acrescentado se faltar.                                                                                                                                                                                                                                       |
| `AGENT_EVAL_TOKEN`             | `MEXERICA_AI_GATEWAY_TOKEN` | Chave da API.                                                                                                                                                                                                                                                                                                                 |
| `AGENT_EVAL_AUTH_HEADER`       | `cf-aig-authorization`      | Cabeçalho da chave: `cf-aig-authorization` (gateway, sem cache e sem guardar o conteúdo) ou `authorization`.                                                                                                                                                                                                                  |
| `AGENT_EVAL_MODEL`             | (obrigatória)               | Modelo que responde.                                                                                                                                                                                                                                                                                                          |
| `AGENT_EVAL_JUDGE_MODEL`       | o mesmo da resposta         | Modelo que julga.                                                                                                                                                                                                                                                                                                             |
| `AGENT_EVAL_USD_PER_MTOK`      | (obrigatória)               | Preço de entrada e de saída, em dólares por milhão de tokens.                                                                                                                                                                                                                                                                 |
| `AGENT_EVAL_MAX_USD`           | `2`                         | Teto de gasto da rodada.                                                                                                                                                                                                                                                                                                      |
| `AGENT_EVAL_SEED`              | `950`                       | Semente da ordem em que o juiz lê as respostas.                                                                                                                                                                                                                                                                               |
| `AGENT_EVAL_ANSWER_MAX_TOKENS` | `700`                       | Limite de saída de cada resposta, de 1 a 32000.                                                                                                                                                                                                                                                                               |
| `AGENT_EVAL_JUDGE_MAX_TOKENS`  | `500`                       | Limite de saída de cada chamada do juiz, de 1 a 32000.                                                                                                                                                                                                                                                                        |
| `AGENT_EVAL_EXTRA_BODY`        | (nenhuma)                   | Objeto JSON mesclado no corpo de toda chamada, da resposta e do juiz; serve, por exemplo, para ligar ou desligar o raciocínio conforme o provedor. Não pode trocar `model`, `messages`, `stream` nem o limite de saída. JSON inválido para a rodada antes de qualquer chamada. Vai para o results.json, não para o report.md. |

O script lê as variáveis pelo nome e nunca as imprime. O endereço e a chave são apagados de qualquer texto que vá para a tela ou para os arquivos.

### Teto de gasto

- Antes de cada chamada, o script estima o pior caso: os tokens de entrada (3 caracteres por token, o que superestima) mais o limite de saída (`AGENT_EVAL_ANSWER_MAX_TOKENS` na resposta, `AGENT_EVAL_JUDGE_MAX_TOKENS` no juiz). Se o gasto acumulado mais esse pior caso passar de `AGENT_EVAL_MAX_USD`, a rodada para.
- Um cenário só começa se as duas respostas e os dois julgamentos couberem, para não sobrar par pela metade.
- O gasto real é somado pelo `usage` de cada resposta, ao preço de `AGENT_EVAL_USD_PER_MTOK`. Se o provedor mandar `usage.cost` ou o gateway mandar `cf-aig-cost`, cada valor é registrado e o teto usa o maior dos disponíveis. Uma resposta sem `usage` conta como o pior caso.
- Pede `temperature` 0; se o modelo recusar, a chamada é repetida sem ela.

### Saída

- `results.json`: tudo o que a rodada produziu: respostas, notas com motivo, o texto cru do juiz, a situação de cada cenário e, por chamada, tokens, `finishReason`, `reasoningTokens` e os custos (estimado, do provedor e do gateway). O nome dos modelos aparece só aqui, num campo próprio.
- `report.md`: o relatório em português simples. Traz uma tabela por cenário (antes → depois em cada critério), os totais, os cenários que pioraram e os que melhoraram, as respostas vazias, onde o juiz falhou, o custo e o que a régua não mede. Não traz chave, endereço nem nome de modelo.

### O que a régua com modelo não mede

- Ferramentas reais: o agente só escreve qual chamaria. Cartões, Tarefas e automações não acontecem.
- Histórico de conversa: o contexto do cenário entra como um texto curto.
- Outros modelos: cada rodada usa um modelo só, com uma amostra por cenário, e uma diferença pequena pode ser acaso.
- O juiz também é um modelo e erra. Leia o motivo de cada nota antes de concluir.
- Os cenários são roteiros iniciais, escritos por quem escreveu o texto-base.

### Testes

```sh
bun test scripts/agent-eval
```

Os testes usam um servidor falso local e nunca chamam um modelo. Cobrem:

- o caminho feliz;
- a resposta vazia de um modelo que raciocina, os limites de saída, o corpo extra e o custo do provedor;
- a situação de cada cenário na tela: comparado, sem resposta, juiz falhou ou parado pelo teto;
- o juiz com JSON inválido;
- a parada pelo teto;
- o `--dry-run` sem nenhuma chamada;
- o juiz cego (ele nunca recebe "antes" nem "depois");
- que a chave e o endereço não aparecem na saída.

A verificação de PR roda só os testes de `src/`. Estes rodam no `bun test` completo do backend.
