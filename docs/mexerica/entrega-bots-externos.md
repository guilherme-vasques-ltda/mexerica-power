# Entrega de mensagens a Bots de fora

O titular conversa no Mexerica com um Bot que continua no serviço de origem. A ponte entrega somente os pedidos dirigidos àquela conexão. O servidor registra separadamente a aceitação do aviso, a busca do pedido e a gravação da resposta. Uma visita de configuração não comprova entrega.

## Contrato

| Bot          | Como começa                                                                                               | Prazo na fila                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Grok Bot     | Rotina opcional recebe um aviso sem a pergunta. O Bot busca o pedido por MCP.                             | 30 minutos                                                                      |
| Muse         | A configuração pede uma consulta a cada 15 minutos.                                                       | 60 minutos na agenda padrão                                                     |
| Dots         | O conector consulta nas horas pedidas pelo titular. O padrão é das 9h às 17h em São Paulo, todos os dias. | Até 30 minutos após a segunda visita prevista, arredondando para cima ao minuto |
| Capy e Devin | APIs dos próprios serviços                                                                                | Mantêm o fluxo próprio                                                          |

Com uma janela horária explícita, o cálculo do servidor usa o fuso salvo e considera a virada do dia. Uma pergunta para o Dots às 10h05 em São Paulo pode ser buscada às 11h ou às 12h e fica disponível até as 12h30. Depois das 17h, as duas visitas seguintes são às 9h e às 10h do dia seguinte. A agenda representa uma expectativa. É o serviço externo que executa a consulta.

A primeira retirada inicia um novo prazo conforme o provedor e reserva o pedido por dez minutos. Depois disso, um pedido sem resposta pode voltar **uma vez**, com o mesmo identificador. A segunda retirada dá 30 minutos para responder. Uma resposta tardia válida ainda pode chegar. A primeira resposta gravada vence, uma cópia idêntica recebe `duplicate` e conteúdo divergente recebe `conflict` enquanto o pedido estiver vigente. O servidor controla a gravação da resposta. Ele não garante que um serviço externo executou uma ação uma única vez.

- `check_in` devolve até dez pedidos da conversa direta e pode sinalizar `pending_rooms`. Cada referência identifica uma autorização de Sala que já possui pedido disponível. A lista não inclui texto, participantes, nome ou histórico da Sala.
- Para cada referência, o cliente chama `check_in` com `room_id` e devolve `return_directed_reply` com o mesmo `room_id` e o `request_id` correspondente. A pausa invalida a referência. Clientes anteriores ainda podem usar o identificador da Sala autorizada.
- O texto de um pedido não permite acessar arquivos, efetuar pagamentos, publicar ou acionar outro Bot. Na recuperação, reutilize a resposta já produzida se possível. Confira o resultado de qualquer ação externa antes de autorizar outra tentativa.
- Clientes anteriores podem ignorar as novas informações de entrega. Pedidos já armazenados mantêm a validade original até a retirada. Uma retirada antiga sem reserva não volta à fila automaticamente.

## Teste local reproduzível

Use Bun na versão de `.bun-version`, as dependências do backend e uma réplica MongoDB **descartável** com transações. Execute na raiz do projeto. O teste cria usuários sintéticos e usa o cliente MCP oficial com transporte em memória. A chamada de saída do Grok é simulada.

```sh
cd apps/backend
export MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0'
export TEST_MONGODB_URI="$MONGODB_URI"
export MONGODB_DB=test_mexpower
bun test src/mexerica/bot-bridge/turn-deadline.test.ts
bun test src/mexerica/bot-bridge/roundtrip.mongo.test.ts
bun test src/mexerica/bot-bridge/channel.mongo.test.ts src/mexerica/bot-bridge/bell.mongo.test.ts
```

O cenário de ida e volta faz dois pedidos por provedor. No segundo, desconecta o cliente depois da busca, simula o fim da reserva, reconecta e devolve duas vezes a mesma resposta. Confere a conversa, o autor e o recibo de cada pedido. Os cenários adicionais cobrem concorrência, pausa e revogação, mudanças de fuso e perda de uma visita.

## Validação com os serviços de origem

Use contas de teste autorizadas, uma equipe de homologação e dados fictícios. Registre a versão de ambos os lados, o fuso e os horários de cada etapa. Guarde apenas o resultado e tempos relativos. O endereço privado da conexão equivale a uma senha.

1. Crie uma conexão por serviço. Confirme o nome do Bot no produto de origem e faça uma consulta vazia. A visita deve aparecer sem recibo de busca.
2. Envie “Responda apenas POMAR 41”. Confirme o texto, o Bot e a conversa. Em seguida, peça o número anterior mais um. Registre separadamente a entrega e a continuidade de contexto na origem.
3. No Grok, teste o aviso desligado, a busca manual e a rotina ligada. Confira se um aviso aceito sem busca mantém o pedido pendente. No Muse, aguarde uma tarefa recorrente sem manter a conversa aberta. No Dots, envie logo após uma hora cheia e após o fim da janela. Não antecipe o relógio do serviço de origem.
4. Repita em uma Sala autorizada. Confira que o conteúdo da Sala não aparece na consulta particular. Pause, reative e tente responder ao pedido anterior. O servidor deve recusar. Revogue a conexão e remova o conector no provedor.
5. Aceite cada provedor separadamente. Exija dois retornos na conversa correta, zero duplicação, zero cruzamento de escopo e recusa após revogação. Se a execução autônoma não ocorrer, registre somente o modo manual como comprovado.

## Operação e reversão

Acompanhe o tempo até a retirada e até a resposta por provedor, pedidos vencidos, recuperações e avisos aceitos sem retirada. Uma resposta no destino errado exige interromper o piloto. Para conter uma falha, pause o vínculo afetado, desligue a rotina ou revogue a conexão. Desativar a oferta de novos Bots não revoga conexões existentes.

A atualização não requer migração. Em caso de reversão, o servidor anterior ignora os campos opcionais. Pedidos já recuperados podem precisar de conferência manual. Não reenvie automaticamente o histórico.

## Exemplos do Desktop

Recortes dos componentes do chat com dados de teste, em ordem de espera, busca, resposta salva e visita perdida.

![Estados do Dots no tema claro](images/dots-pt-BRlight.png)

[Português no tema escuro](images/dots-pt-BRdark.png) · [Urdu da direita para a esquerda](images/dots-urdark.png)
