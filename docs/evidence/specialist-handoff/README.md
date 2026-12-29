# Ensaio do repasse seletivo

As capturas mostram os componentes do Desktop em Chromium, com dados fictícios e o transporte simulado, em uma janela de 366 × 550 px. O ensaio compara Inbox → Vendas com a consulta que volta ao Inbox.

| Etapa                                                    | Prova                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------- |
| Escolher o caminho a partir do Inbox                     | [Sugestão em tela estreita](choice-narrow.png)              |
| Revisar e remover a referência privada antes de enviar   | [Campo revisado e em foco](review-narrow.png)               |
| Continuar somente com o prazo de sexta e voltar ao Inbox | [Conversa de Vendas](destination-narrow.png)                |
| Consultar e permanecer no Inbox                          | [Revisão da consulta no tema escuro](consultation-dark.png) |

O teste abriu a revisão com Enter, fechou com Esc, conferiu o retorno de foco, reabriu, editou e confirmou pelo teclado. Antes da confirmação houve zero envios. Vendas recebeu apenas o pedido revisado. A referência removida não apareceu no destino. O botão de volta abriu o Inbox. A consulta preservou o Inbox como interlocutor.

| Medida no ensaio                             | Continuar com Vendas | Consultar e voltar |
| -------------------------------------------- | -------------------: | -----------------: |
| Fatos que a interface exigiu digitar de novo |                    0 |                  0 |
| Sugestões inadequadas exibidas               |                    0 |                  0 |
| Envios indevidos observados                  |                    0 |                  0 |

Os testes Mongo cobrem autorização, empate, nenhum especialista elegível, conta externa, grupo e anexos, recusa, revogação e novas tentativas. O ensaio usou ações e respostas simuladas. Ainda falta comparar pedidos de pessoas em uso real, inclusive a frequência com que o especialista pede um fato de novo. Por ora, manter a avaliação restrita ao protótipo Desktop e adiar uma recomendação de ampliação.
