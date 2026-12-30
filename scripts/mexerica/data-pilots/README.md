# Provas de conectores para dados

Execute os cenários com Node.js 24 a partir da raiz. As três provas usam dados sintéticos e adaptadores em memória.

```sh
node --test scripts/mexerica/data-pilots/pilots.test.mjs
node --test --test-name-pattern=Sheets scripts/mexerica/data-pilots/pilots.test.mjs
node --test --test-name-pattern=Drive scripts/mexerica/data-pilots/pilots.test.mjs
node --test --test-name-pattern=Transitions scripts/mexerica/data-pilots/pilots.test.mjs
```

## Planilhas pelo número do pedido · MEP-2578

`sheets.mjs` classifica linhas novas, alteradas, iguais e ambíguas. A chave precisa ser texto. `0017` e `17` são pedidos diferentes. Duplicatas da entrada e do destino, assim como alterações que envolvem fórmulas, ficam para revisão. O adaptador de leitura deve devolver valores inseridos e identificar fórmulas com `{ formula: '=…' }`, pois um valor calculado não prova o que está gravado. A prévia identifica a conta, a planilha, a aba numérica, o intervalo e a revisão da leitura.

A simulação só tenta acréscimo mediante aprovação atual e capacidade `append_values`, em sintonia com `apps/backend/src/mexerica/official-mcp/providers-sheets.ts`. Valida a aprovação contra uma leitura atual completa. O resultado incerto bloqueia nova tentativa da mesma aprovação. Para ligar ao produto, obtenha os dados pelo leitor oficial e registre as tentativas em armazenamento durável vinculado à autorização. Mudanças depois da última leitura ainda exigem proteção no caminho de escrita antes de liberar edições. A prova deixa alterações de linhas para revisão e usa exclusivamente um escritor sintético.

## Pastas do Google Drive · MEP-2577

`drive.mjs` demonstra a política de leitura para um Agente, uma conexão e uma pasta selecionada. Revalida esses vínculos e prova a ascendência com os metadados do Google Drive antes de devolver nomes, contagens ou conteúdo. A prova aceita arquivos em um Drive compartilhado quando a raiz escolhida e todos os ancestrais pertencem ao mesmo Drive. Recusa atalhos, mudanças de contexto, listagens incompletas e operações fora do contrato de leitura.

O caminho atual `apps/backend/src/mexerica/direct-connector-read-routes.ts` verifica o destino HTTP da solicitação e tem seu próprio controle de conexão. Para integrar a restrição, faça a prova no servidor e aplique-a também ao catálogo, à credencial direta e a qualquer outro caminho que possa ler dados da conexão. Documente como detectar mudanças durante a leitura e valide escrita e destino separadamente. A prova trabalha com metadados sintéticos, fora do Drive interno do Power.

## Alertas de transição · MEP-2576

`transitions.mjs` observa uma lista completa e um campo escalar, com chave de registro textual e estável. A primeira lista com registros estabelece a referência. Reordenações e novos registros que já chegam no estado escolhido não geram alertas. Uma leitura parcial ou com chaves duplicadas não avança a referência. Uma entrega indecisa fica pendente de conferência e não é repetida. Antes de tentar a entrega, a prova exige que a configuração original e o destino privado continuem autorizados.

Na integração, prefira notificações do fornecedor como sinal para buscar uma leitura autorizada. Sem notificações, use consulta periódica. Preserve a verificação de autorização e destino em `apps/backend/src/mexerica/scheduled-gate/reads/`. A prova usa até 200 registros conhecidos e 200 transições em memória. O estado atual das leituras no produto tem 512 bytes. Antes de oferecer listas no produto, defina persistência com cotas e isolamento, registro das entregas, reconciliação e expiração. As rotinas atuais não são executadas pelo piloto.
