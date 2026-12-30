# Preparar consultas repetidas de uma automação

A preparação antecipada está desligada no Power. O experimento local usa uma agenda e uma lista de tarefas fictícias. No aplicativo, a rotina continua consultando suas fontes e enviando avisos conforme as permissões e os ajustes que você já fez.

Na demonstração de **Preparação semanal**, duas execuções programadas e concluídas começam com Agenda e Tarefas. A proposta **Preparar estas consultas antes da análise?** apresenta a rotina, a conta de demonstração e as consultas em comum. Se o começo for diferente, só entram as consultas que coincidirem até a primeira diferença. O aceite vale para aquela rotina, conta e sequência enquanto a configuração e o acesso estiverem válidos.

Para cada horário, a demonstração primeiro decide se a rotina deve rodar. Depois verifica o acesso às fontes, busca dados daquela execução e confirma o acesso ao usá-los. Se uma fonte falha, a parte ausente é indicada e o fluxo normal pode tentar a consulta novamente. Resultados bem-sucedidos são aproveitados enquanto estiverem atuais. Os dados vencidos são consultados de novo. O ensaio só faz leituras fictícias e deixa envios, edições, pagamentos e aprovações no fluxo habitual.

O histórico simulado registra a consulta, a hora e o motivo de descarte. No ensaio, **Desligar** devolve a rotina ao fluxo habitual e preserva o ajuste de avisos. **Esquecer** também apaga o aprendizado e o histórico do ensaio. Mudanças de conta, autorização, fonte, instruções, horário ou fuso invalidam o aceite. A sequência expira em 15 dias e o histórico local tem até 20 eventos por até 30 dias. O programa guarda o estado em memória até sair.

## Reproduzir o ensaio

Na raiz do repositório, execute os testes e gere o relatório JSON. Use `--wall-clock` para acrescentar as amostras de tempo real local.

```sh
bun test apps/backend/src/mexerica/routine-read-pilot
bun apps/backend/src/mexerica/routine-read-pilot/simulation.ts
bun apps/backend/src/mexerica/routine-read-pilot/simulation.ts --wall-clock
```

Nas semanas 1 e 2, as execuções normais leem Agenda e Tarefas sem antecipação. A semana 3 traz novos dados fictícios, vistos em ambos os percursos. Na semana 4, as instruções mudam e a rotina consulta Tarefas antes de Agenda. Os dois percursos devolvem o mesmo relatório em todos os cenários comparados. As consultas abaixo mostram antecipadas + ordinárias. Cada tentativa de leitura é uma unidade fictícia de gasto e cada resposta útil vale 10 unidades. A unidade serve apenas para comparar os percursos do ensaio.

| Cenário                              | Primeira resposta útil ligada / desligada (ms simulados) | Consultas ligadas / desligadas | Gasto ligado / desligado | Erros ligados / desligados |
| ------------------------------------ | -------------------------------------------------------: | -----------------------------: | -----------------------: | -------------------------: |
| Semana 3, dados diferentes           |                                                156 / 150 |                  2 + 0 / 0 + 2 |                  12 / 12 |                      0 / 0 |
| Semana 4, instrução alterada         |                                                150 / 150 |                  0 + 2 / 0 + 2 |                  12 / 12 |                      0 / 0 |
| Semana 3, 50 ms iniciais disponíveis |                                                170 / 200 |                  2 + 0 / 0 + 2 |                  12 / 12 |                      0 / 0 |
| Fuso alterado                        |                                                150 / 150 |                  0 + 2 / 0 + 2 |                  12 / 12 |                      0 / 0 |
| Permissão de Tarefas retirada        |                                                132 / 132 |                  0 + 1 / 0 + 1 |                  11 / 11 |                      0 / 0 |
| Tarefas fora do ar                   |                                                174 / 150 |                  2 + 1 / 0 + 2 |                  13 / 12 |                      2 / 1 |
| Espera de 100 ms, dados vencidos     |                                                286 / 250 |                  2 + 2 / 0 + 2 |                  14 / 12 |                      0 / 0 |
| Rotina dispensada                    |                                                        — |                  0 + 0 / 0 + 0 |                    0 / 0 |                      0 / 0 |

A contagem de chamadas evitadas foi zero. Os testes também retiram a permissão durante a consulta, interrompem o aprendizado diante de uma etapa fora da lista e verificam que desligar recupera o percurso comum. Foram zero acessos negados executados e zero operações de escrita no ensaio.

### Medição local

O relógio real `performance.now()` mediu sete pares por cenário com a ordem alternada. As esperas ocorreram localmente, com as mesmas durações artificiais da tabela anterior. A coluna de diferença é a mediana das sete diferenças pareadas.

| Cenário                          | Mediana ligada (ms) | Mediana desligada (ms) | Diferença pareada (ms) |
| -------------------------------- | ------------------: | ---------------------: | ---------------------: |
| Semana 3, dados diferentes       |              156,61 |                 150,49 |                  +6,18 |
| 50 ms iniciais disponíveis       |              170,62 |                 200,56 |                 −29,90 |
| Espera de 100 ms, dados vencidos |              291,44 |                 250,98 |                 +39,42 |

A preparação fica desligada. O ganho exigiu uma janela artificial de início, a rotina semanal comum ficou mais lenta e as falhas e esperas aumentaram o gasto. A prova mede fontes e modelo fictícios no processo local. O Power e seus clientes continuam com os mesmos contratos, permissões e rotas. O ensaio não mede tempo de rede, cobrança, qualidade da IA ou desempenho de clientes em produção.
