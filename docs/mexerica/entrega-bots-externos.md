# Entrega de mensagens a Bots de fora

O titular conversa no Mexerica com um Agente que continua no serviço de origem. A ponte entrega somente os pedidos dirigidos àquela conexão. O servidor registra o contato do conector, a consulta à conversa, o aceite do aviso do Grok, a retirada de cada pedido e a gravação da resposta.

## Contrato

| Bot          | Como começa                                                                                               | Prazo na fila                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Grok Bot     | Rotina opcional recebe um aviso sem a pergunta. O Bot busca o pedido por MCP.                             | 30 minutos                                                                      |
| Muse         | A configuração pede uma consulta a cada 15 minutos.                                                       | 60 minutos na agenda padrão                                                     |
| Dots         | O conector consulta nas horas pedidas pelo titular. O padrão é das 9h às 17h em São Paulo, todos os dias. | Até 30 minutos após a segunda visita prevista, arredondando para cima ao minuto |
| Capy e Devin | APIs dos próprios serviços                                                                                | Mantêm o fluxo próprio                                                          |

Com uma janela horária explícita, o cálculo do servidor usa o fuso salvo e considera a virada do dia. Uma pergunta para o Dots às 10h05 em São Paulo pode ser buscada às 11h ou às 12h e fica disponível até as 12h30. Depois das 17h, as duas visitas seguintes são às 9h e às 10h do dia seguinte. A agenda representa uma expectativa. É o serviço externo que executa a consulta.

A primeira retirada inicia um novo prazo conforme o provedor e reserva o pedido por dez minutos. Depois disso, um pedido sem resposta pode voltar **uma vez**, com o mesmo identificador. A segunda retirada dá 30 minutos para responder. Uma resposta tardia válida ainda pode chegar. A primeira resposta gravada vence, uma cópia idêntica recebe `duplicate` e conteúdo divergente recebe `conflict` enquanto o pedido estiver vigente. O servidor controla a gravação da resposta. Ele não garante que um serviço externo executou uma ação uma única vez.

- `check_in` devolve até dez pedidos e pode sinalizar `pending_rooms` na consulta privada. Cada referência identifica uma autorização de Sala que já possui pedido disponível. A lista não inclui texto, participantes, nome ou histórico da Sala.
- Para cada referência, o cliente chama `check_in` com `room_id` e devolve `return_directed_reply` com o mesmo `room_id` e o `request_id` correspondente. A pausa invalida a referência. Clientes anteriores ainda podem usar o identificador da Sala autorizada.
- Uma consulta bem-sucedida por `check_in` ou pela retirada unitária `pull_directed_message` atualiza `lastCheckInAt` na conversa consultada, inclusive quando a fila estiver vazia. A autenticação, o ping e a listagem de ferramentas registram contato (`seenAt`). A consulta privada que retorna referências de Salas só confirma a visita à conversa privada. A troca da credencial ou da autorização da conversa limpa a data anterior.
- O servidor grava a reserva do lote e seus recibos na mesma transação. Se a gravação falhar, os pedidos que aquela chamada tentou retirar continuam disponíveis conforme o prazo e a autorização de cada um.
- O texto de um pedido não permite acessar arquivos, efetuar pagamentos, publicar ou acionar outro Bot. Na recuperação, reutilize a resposta já produzida se possível. Confira o resultado de qualquer ação externa antes de autorizar outra tentativa.

### Diagnóstico no Desktop

- **Configuração e consulta.** A instrução de configuração pede uma consulta manual. O horário que você solicita ao Muse ou ao Dots fica como agenda esperada. A data da consulta mostra atividade na conversa selecionada. No Dots, o atraso usa a janela e o fuso escolhidos, com 20 minutos de tolerância. Uma agenda alterada vale a partir da gravação (`scheduleChangedAt`), mesmo que a última consulta tenha ocorrido antes. Salvar a mesma agenda preserva a data de vigência e a última consulta.
- **Teste do Grok.** O teste aparece como agendado até o servidor obter o resultado. O aviso só aparece como aceito após HTTP 200. Uma recusa e um resultado sem confirmação têm estados próprios. O aviso leva apenas o evento e o número real de pendências. Um ensaio com fila vazia informa zero e não cria pedido ou resposta. Para conferir a ida e a volta, envie um pedido de teste separado.
- **Teste de ida e volta.** Depois da primeira consulta, a página da conexão particular mostra em **Testar pergunta e resposta** uma pergunta de exemplo e só a envia quando a pessoa pede. O envio usa a operação `ask` normal, com a mesma chave se a pessoa tentar de novo. A tela acompanha apenas o recibo daquele pedido: a consulta só conta se for posterior ao envio, e só a resposta do próprio pedido conclui o teste. A resposta gravada aparece ao lado da esperada. Uma resposta diferente não é tratada como falha da conexão. Enquanto espera, a tela usa o prazo do pedido (`expiresAt`). Um pedido vencido não pode mais ser buscado, então a orientação é testar de novo antes de chamar o Agente. O teste não prova que a agenda se repete. O Desktop guarda, por conta, só o identificador do pedido e a resposta fictícia esperada. No Grok, **Testar agora** (só o aviso) fica na configuração da rotina e em servidor sem `requestReceipts: 1`, onde o teste novo não aparece.
- **Fila e recibos.** O cabeçalho conta pedidos aguardando retirada ou resposta, incluindo os disponíveis para recuperação. Veja a retirada e a resposta salva junto à mensagem correspondente. O recibo preserva a primeira retirada, mesmo se houver recuperação. O prazo encerrado e o cancelamento por perda de autorização têm estados próprios. Para repetir um pedido vencido, abra um novo rascunho, confira o texto e envie quando quiser.

### Compatibilidade

O servidor mantém `delivery: 1`, o resumo `delivery`, `waiting` e `seenAt`. A consulta da conversa, as contagens e os recibos por pedido são campos adicionais. O servidor anuncia `requestReceipts: 1` para que o Desktop possa ler os recibos das mensagens carregadas, inclusive no histórico após a limpeza da fila. O comprovante fica junto à mensagem original e segue a retenção da conversa. Em servidor anterior, o Desktop pode mostrar contato e a informação de entrega que o servidor já confirmou. Um pedido existente mantém o prazo armazenado até a retirada. Uma retirada antiga sem reserva não volta à fila automaticamente.

### Consulta às Salas

A instrução copiada para o Grok, Muse ou Dots começa com `check_in`. Mesmo que a conversa privada esteja vazia, o Agente percorre os identificadores em `pending_rooms`. Quando `more` vem ativo, repete a consulta no mesmo local depois de responder. A resposta preserva `request_id` e o mesmo `room_id`, quando houver. No Grok, edite a instrução da rotina existente usando o texto atualizado do Mexerica.

O texto salvo numa rotina fica no serviço de origem e o Mexerica não consegue trocá-lo. Por isso o servidor também orienta quem ainda usa o texto antigo, em toda visita e com qualquer versão do Desktop:

- a conexão MCP traz o roteiro da visita em `instructions`;
- `pull_directed_message` sem `room_id`, com a conversa particular vazia, devolve `request: null` junto de `pending_rooms` e do próximo passo. Sem Sala pendente, a resposta continua só com `request: null`.

Seguir a orientação depende do Agente externo. O ensaio `visit.mongo.test.ts` comprova o que o servidor entrega, com clientes simulados. Ele não comprova o comportamento da conta real.

## Teste local reproduzível

Use Bun na versão de `.bun-version`, as dependências do backend e uma réplica MongoDB **descartável** com transações. Execute na raiz do projeto. O teste cria usuários sintéticos e usa o cliente MCP oficial com transporte em memória. A chamada de saída do Grok é simulada.

```sh
cd apps/backend
export MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0'
export TEST_MONGODB_URI="$MONGODB_URI"
export MONGODB_DB=test_mexpower
bun test src/mexerica/bot-bridge/turn-deadline.test.ts
bun test src/mexerica/bot-bridge/roundtrip.mongo.test.ts
bun test src/mexerica/bot-bridge/visit.mongo.test.ts
bun test src/mexerica/bot-bridge/channel.mongo.test.ts src/mexerica/bot-bridge/bell.mongo.test.ts
```

O cenário de ida e volta faz dois pedidos por provedor. No segundo, desconecta o cliente depois da busca, simula o fim da reserva, reconecta e devolve duas vezes a mesma resposta. Confere a conversa, o autor e o recibo de cada pedido. O ensaio também exercita HTTP 200, recusa e indisponibilidade no Grok, ping e consulta vazia, duas Salas, respostas fora de ordem e recibo antes e depois do vencimento e da limpeza. Os cenários adicionais cobrem concorrência, pausa, revogação e mudanças de fuso.

## Validação com os serviços de origem

Use contas de teste autorizadas, uma equipe de homologação e dados fictícios. Registre a versão de ambos os lados, o fuso e os horários de cada etapa. Guarde apenas o resultado e tempos relativos. O endereço privado da conexão equivale a uma senha.

1. Crie uma conexão por serviço. Confirme o nome do Bot no produto de origem e faça uma consulta vazia. A visita deve aparecer sem recibo de busca.
2. Envie “Responda apenas POMAR 41”. Confirme o texto, o Bot e a conversa. Em seguida, peça o número anterior mais um. Registre separadamente a entrega e a continuidade de contexto na origem.
3. No Grok, teste o aviso desligado, a busca manual e a rotina ligada. Confira se um aviso aceito sem busca mantém o pedido pendente. No Muse, aguarde uma tarefa recorrente sem manter a conversa aberta. No Dots, envie logo após uma hora cheia e após o fim da janela. Não antecipe o relógio do serviço de origem.
4. Repita em uma Sala autorizada. Confira que o conteúdo da Sala não aparece na consulta particular. Pause, reative e tente responder ao pedido anterior. O servidor deve recusar. Revogue a conexão e remova o conector no provedor.
5. Aceite cada provedor separadamente. Exija dois retornos na conversa correta, zero duplicação, zero cruzamento de escopo e recusa após revogação. Se a execução autônoma não ocorrer, registre somente o modo manual como comprovado.

## Operação e reversão

Acompanhe o tempo até a retirada e até a resposta por provedor, pedidos vencidos, recuperações e avisos aceitos sem retirada. Uma resposta no destino errado exige interromper o piloto. Para conter uma falha, pause o vínculo afetado, desligue a rotina ou revogue a conexão. Desativar a oferta de novos Bots não revoga conexões existentes.

A atualização usa campos opcionais nas coleções existentes. Se voltar uma versão de aplicativo ou servidor, a visualização recorre ao contrato anterior. O histórico preserva as datas já gravadas. Confira pedidos recuperados antes de repetir ações externas. Um novo pedido parte de um envio explícito do titular.

## Exemplos do Desktop

Recortes dos componentes do chat com dados de teste, em ordem de espera, busca, resposta salva e visita perdida.

![Estados do Dots no tema claro](images/dots-pt-BRlight.png)

[Português no tema escuro](images/dots-pt-BRdark.png) · [Urdu da direita para a esquerda](images/dots-urdark.png)

[Teste do Grok com aviso aceito](images/recibos-pt-BRdarkgrok.png) · [Recibos por mensagem em português](images/recibos-pt-BRlightchat.png) · [Recibos por mensagem em urdu](images/recibos-urlightchat.png)
