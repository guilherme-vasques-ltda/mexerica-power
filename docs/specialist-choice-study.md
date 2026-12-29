# MEP-2385 — Escolher e continuar com um especialista

Uma consulta pede ajuda a outro Agente e traz o resultado à conversa de origem. Em alguns pedidos, a pessoa prefere trabalhar diretamente com o especialista. O piloto compara as duas opções usando as propostas de consulta que o Berga e outros Agentes já conseguem apresentar.

| Situação                                                      | Decisão esperada                                                                                                                       |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| O Inbox recebeu uma dúvida que Vendas pode atender            | Mostrar Vendas se houver uma proposta para esta conversa e a pessoa for dona dos dois Agentes.                                         |
| A pessoa quer seguir no Inbox                                 | Dispensar a sugestão e manter a conversa.                                                                                              |
| A pessoa quer uma consulta                                    | Mostrar o pedido sugerido para revisão e usar a aprovação que já existe na Torre. A resposta retorna ao Inbox.                         |
| A pessoa quer seguir com Vendas                               | Abrir o editor de contexto. A pessoa escreve e confirma o que deseja acrescentar ao rascunho de Vendas. A pessoa decide quando enviar. |
| Dois Agentes foram sugeridos ou o especialista saiu da equipe | A conversa deixa a escolha para a pessoa. Nenhum rascunho é aberto com acesso desatualizado.                                           |

Nas configurações, abra **Este computador → Aparência** e ligue **Testar sugestões de especialistas**. A opção começa desligada e vale para esta conta e equipe neste computador. Para sair do ensaio, desligue a opção. A revisão em andamento é fechada.

O piloto parte de uma conversa de trabalho ou de um chat privado do próprio Agente no Desktop. A Torre carrega os especialistas e as propostas de consulta. A confirmação refaz essa leitura. O rascunho usa a mesma abertura de conversa já usada pela busca. A origem continua acessível pela lista de conversas.

Continuar com outro especialista encerra a sugestão sem contar como aprovação ou recusa de uma consulta. Uma regra já autorizada continua igual. Se duas janelas confirmarem a mesma sugestão, só a primeira abre o rascunho. O texto revisado fica no computador e a confirmação não inicia trabalho para o especialista.

## Avaliação antes de ampliar

Repetir os mesmos dez pedidos fictícios com a consulta atual e com a troca de conversa. Medir quantos fatos a pessoa teve de repetir e quantas sugestões resolveu aceitar. Verificar que não houve envio antes da ação da pessoa, nova execução em clique duplo ou acesso a uma conta sem autorização. Repetir com dois especialistas aptos, proposta antiga, especialista indisponível, clique fora da revisão e falta de conexão.

Só ampliar se a troca reduzir a repetição de fatos e o grupo conseguir distinguir quem vai responder em cada opção. Considerar em seguida se vale pré-preencher um resumo a partir de fatos escolhidos pela pessoa. O piloto começa com campo vazio. A pessoa pode incluir o pedido sugerido com **Juntar ao rascunho**, remover informações e conferir o texto antes de abrir o destino. A transferência de arquivos, acesso de terceiros, escolha automática por conta de integração e transferências em grupo precisam de respectivos ensaios antes de avançar.

A referência de produto é a sugestão explicada do Friday Code. O diretório do Mexerica já distingue especialistas próprios de especialistas de equipe. O piloto usa essa distinção, as propostas de consulta e os rascunhos atuais. Nenhuma licença de código de terceiros é necessária.
