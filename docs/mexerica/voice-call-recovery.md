# Ensaios de retomada da ligação

Os ensaios de MEP-1844 e MEP-1933 usam o servidor da ligação e o WebSocket do aplicativo com um provedor fictício. A Loja e o Estúdio são destinos de teste. O pedido da Loja é aceito, a conexão com o provedor cai e a resposta chega depois da queda. O ensaio repete a mesma frase após a retomada e simula mensagens atrasadas da conexão encerrada. A sequência é executada sem sair da Loja, com o Estúdio em exibição e após revogar a permissão da Loja durante a queda. O caso revogado confirma que abrir outra ligação para a Loja também falha.

A resposta fica na conversa da Loja uma vez. Dois pedidos intencionais com a mesma frase continuam separados. O teste com MongoDB confirma que revogar o acesso ou mover o Agente no banco impede a retomada com a autorização anterior.

No diretório `apps/backend`, execute:

```sh
bun test src/mexerica/voice/relay/socket.test.ts -t 'a dropped provider keeps accepted work'
bun test src/mexerica/voice/relay/operator.test.ts -t 'a provider session that is lost and replaced'
```

Para conferir o acesso persistido e os recibos de MEP-2389, aponte `TEST_MONGODB_URI`, `MONGODB_URI` e `MONGODB_DB` para um banco de testes e execute:

```sh
bun test src/mexerica/voice/relay/project-access.mongo.test.ts
bun test src/mexerica/voice/relay/call-requests.mongo.test.ts
```

Os recibos separam fila, entrega, falha e resposta. O teste grava uma resposta alheia, que não vira o resultado do primeiro pedido, e confirma que uma solicitação moderada fica oculta mesmo após a limpeza do histórico. O teste de exclusão do Agente em `src/mexerica/bot-deletion/documents.mongo.test.ts` roda com um conjunto de réplicas MongoDB e confirma que a prévia também desaparece do banco.

O Desktop tem ensaio da folha de recibos com API simulada e do encerramento da ligação anterior na troca de destino. A autorização e a retomada entre servidor e provedor são compartilhadas com iOS e Android. Execute os ensaios em aparelho e com um provedor real separadamente para conferir a experiência de ponta a ponta.
