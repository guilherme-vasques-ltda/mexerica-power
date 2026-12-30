# Laboratório de consulta dirigida pelo Berga

O ensaio usa uma equipe e um projeto fictícios que organizam uma feira. A etapa no Berga pede ao Dots que revise o trecho selecionado sobre a entrega de cestas. Antes de aprovar, a pessoa pode conferir o destinatário, a conversa de origem, a etapa, a finalidade, o trecho, o prazo e a eventual autorização de leitura. A aprovação se refere àquela prévia e gera um único pedido. Se o trecho ou o destinatário mudar, a pessoa precisa aprovar a nova prévia.

## Reproduzir

Com Bun e as dependências do backend instaladas, execute o ensaio a partir da raiz do projeto.

```sh
cd apps/backend
bun test src/mexerica/bot-bridge/lab/consulta.test.ts
```

O ensaio mantém os dados em memória, avança o relógio do teste e roda sem MongoDB ou Redis. Usa a validação do pedido e o cálculo de retirada da ponte, a verificação da origem do Berga, o limite de validade das tarefas e o guard que restringe mudanças de memória sem a presença do titular. A autorização de projeto, a fronteira do Agente reservado e a permissão da Sala são entradas controladas dos testes. O acesso fictício ao arquivo usa o limite de dez minutos do armazenamento, com validade menor se a autorização vencer antes.

## Cenários

- **Consulta tardia.** O pedido entra às 18h05 em São Paulo, depois da janela do Dots. O prazo na fila vai até 10h30 do dia seguinte. A retirada às 9h06 ainda é válida, embora a etapa do Berga já tenha terminado. A resposta chega uma vez ao histórico da etapa de origem. Uma repetição idêntica é reconhecida, sem nova entrega. O servidor recusa uma resposta divergente. O titular decide se quer retomar.
- **Escopo e revisão.** Mudanças de equipe, projeto, titularidade, etapa, autorização de Sala ou geração do vínculo bloqueiam a operação. O mesmo acontece se a origem ficou arquivada, o Agente ficou fora da fronteira permitida ou a conexão foi pausada ou revogada. Se uma resposta de um pedido já retirado chegar durante uma revisão pendente, fica como evidência da etapa, com a revisão ainda pendente. Uma etapa interrompida recusa novas retiradas e também recusa respostas de pedidos retirados antes da interrupção.
- **Proposta de memória.** A resposta pode dar origem a uma proposta com o trecho selecionado, a fonte, a data de recebimento e a conversa de origem. O guard bloqueia a gravação automática.
- **Arquivo.** Na prévia consta a referência a uma única versão do arquivo, o destinatário, o tamanho, a operação de leitura e a validade. O acesso fictício é criado na retirada. A leitura verifica novamente o escopo e a versão, e recusa remoção, substituição, pausa, revogação ou prazo vencido. Leituras repetidas durante a mesma autorização são permitidas.

O ensaio valida a correlação e as decisões com os dados simulados. A execução em segundo plano no Dots, a integração com o roteamento do Berga e a revogação no serviço de arquivos dependem de homologação própria antes de liberar qualquer piloto.
