# Laboratório de rotas para Agentes externos

Os testes exercitam quatro propostas independentes. Os provedores, o relógio e as autorizações das propostas são simulados. As chamadas MCP usam requisições locais em memória. O único banco necessário é um MongoDB descartável para o teste do recurso de listagem que já existe no servidor.

## Eventos SSE

Dois ouvintes que aceitam a capacidade de subscrição recebem `notifications/resources/updated`. O evento carrega a referência ao recurso e exige uma consulta autenticada para retirar um pedido. No ensaio, os dois ouvintes consultaram a mesma fila e só um recebeu a pergunta. A repetição do mesmo evento ficou sem nova consulta. Depois de perder o fluxo, o cliente se conectou novamente e consultou a fila para recuperar o pedido que chegou enquanto estava desconectado. Pausa e revogação encerraram o fluxo.

No cenário sintético de dez segundos, houve três conexões e três consultas. Uma simulação de consulta fixa a cada segundo nas mesmas janelas de conexão faria oito consultas. A primeira retirada ocorreu 200 ms após enfileirar. A retirada após a reconexão ocorreu 2.100 ms depois de enfileirar. Esses tempos vêm do relógio do teste. Ainda é preciso verificar se um cliente mantém o fluxo e se a economia compensa a conexão aberta. Até lá, a consulta manual continua disponível.

## OAuth de conversa

O consentimento simulado delimita audiência, equipe, titular, vínculo, geração da autorização, permissões e expiração. A retirada e o envio de resposta exigem permissões independentes. O teste recusou consentimento negado, outra identidade, outra audiência, rotação, expiração no instante do limite e revogação. Uma alteração no pedido após a prévia não mudou o escopo concedido.

O teste do servidor usa uma credencial emitida pelo armazenamento OAuth existente, em uma conexão de listagem criada para o ensaio. O recurso `/mexerica/mcp` anunciou apenas `bots:list`, aceitou `bots_list` e recusou `check_in` e `return_directed_reply`. A mesma credencial também foi recusada na proposta de conversa. A proposta simula consentimento e verificação da credencial. A decisão de implementar um recurso separado depende de um cliente que precise dele.

## Rotina de Claude Code

A rotina simulada pertence a um único projeto. O acionamento pode ser recusado, aceito com um identificador de sessão ou ficar com confirmação incerta. O aceite mantém o pedido aberto até a sessão retirar o pedido e devolver a resposta por MCP. Uma sessão de outro projeto foi recusada no aceite e na confirmação tardia. A perda do retorno da gravação permitiu repetir a mesma resposta sem duplicá-la. Se a sessão se confirmar enquanto o acionamento estiver em andamento, o retorno posterior, incerto ou com o mesmo recibo, preserva o aceite ou a resposta já gravada. A confirmação incerta não disparou outra chamada nem mudou o projeto. Em um projeto pausado, a sessão perdeu acesso ao pedido.

A utilidade da proposta depende de confirmar que o provedor consegue abrir a sessão solicitada e de que essa sessão pode retirar e responder ao pedido pelo conector.

## Respostas do Dots via Slack

O teste associou dois pedidos simultâneos por equipe, workspace, canal, mensagem raiz e autor autorizado. A resposta do segundo chegou primeiro. Quando o mesmo retorno apareceu por evento e por consulta, foi salvo apenas uma vez. A falta de raiz, duas correspondências e conteúdo conflitante ficaram para conferência. Alterar o autor ou o contexto, pausar ou revogar impediu a gravação.

Os dois retornos usaram atrasos sintéticos de 200 e 400 ms, com mediana de 300 ms e p95 de 400 ms pelo posto mais próximo. A amostra serve para verificar o cálculo e a associação. A rota direta continua indicada até comprovar entrega no público autorizado e medir um benefício com o provedor e o Slack.

## Reproduzir

Na pasta `apps/backend`, execute as suítes em memória de SSE, consentimento OAuth, Claude e Slack.

```bash
bun test src/mexerica/bot-bridge/lab/rotas-{sse,oauth,claude,slack}.test.ts
```

O teste adicional `rotas-oauth.mongo.test.ts` exercita o recurso de listagem do servidor e está no conjunto de testes com banco da CI. Para executá-lo localmente, use uma réplica MongoDB descartável. Ajuste a porta ao preparar sua réplica local.

```sh
export MONGODB_URI='mongodb://127.0.0.1:27441/?directConnection=true&replicaSet=rs0'
export TEST_MONGODB_URI="$MONGODB_URI"
export MONGODB_DB=test_rev_lab
export ATLAS_REDIS_ENABLED=false
bun test src/mexerica/bot-bridge/lab/rotas-oauth.mongo.test.ts
```

As verificações usam dados sintéticos e chamadas em memória. Disponibilidade, latência e permissões das contas dos provedores exigem homologação própria.
