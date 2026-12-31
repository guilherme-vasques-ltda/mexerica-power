# Como o Drive se integra ao Power

[Guia de uso](drive.md) · MEP-412 · Backend, Desktop e ferramentas de bots

## Caminho de uma operação

1. A barra lateral e as rotas `team.drive`, `team.documents` e `team.wiki` abrem [DriveView](../../apps/desktop/src/mexerica/drive/DriveView.tsx). O editor usa [EditorSession](../../apps/desktop/src/mexerica/drive/EditorSession.ts) e conserva o que foi digitado durante uma gravação. O botão de Markdown do chat chama [SaveArtifact](../../apps/desktop/src/mexerica/drive/SaveArtifact.tsx).
2. O [cliente](../../apps/desktop/src/mexerica/drive/client.ts) envia uma operação tipada ao canal Electron `mexerica:drive`. O [processo principal](../../apps/desktop/electron/mexerica/drive.ts) mapeia apenas [rotas conhecidas](../../apps/desktop/src/mexerica/drive/paths.ts), fixa a conta durante o pedido e conserva o status HTTP ao atravessar a ponte. Uma troca de conta cancela operações pendentes. Downloads passam pelo diálogo nativo e por uma URL de transferência da origem autenticada.
3. As [rotas Hono](../../apps/backend/src/mexerica/drive/routes.ts) aceitam sessões de pessoas. O [controle de acesso](../../apps/backend/src/mexerica/drive/access.ts) verifica equipe, usuário, grupo, propriedade do bot e concessões. Os bots acessam o mesmo [serviço](../../apps/backend/src/mexerica/drive/service.ts) por ferramentas autorizadas, sem usar uma sessão humana na API.
4. A [persistência](../../apps/backend/src/mexerica/drive/storage.ts) grava cada revisão no lugar que [placeDocument](../../apps/backend/src/mexerica/drive/place.ts) escolhe: o bucket próprio do pagador, o bucket gerenciado só com `MEXERICA_DRIVE_MANAGED`, o computador do pagador pelo túnel (`documentHost` em [device.ts](../../apps/backend/src/mexerica/bot-storage/device.ts)) e o disco do servidor só com `MEXERICA_DRIVE_SERVER_DISK`. Nenhum desses é escolhido em silêncio no lugar de outro. O computador só recebe documentos quando anuncia `botStorageDocuments`. O banco contém referências a objetos imutáveis. A confirmação de uma publicação muda um ponteiro. Não há cópia periódica do texto do chat para a Wiki.

## Contrato da API

- `GET /teams/:teamId/drive/browser` confirma que o Drive está habilitado e acessível à pessoa autenticada na equipe. Não consulta a conexão de armazenamento próprio. `GET /teams/:teamId/drive/browser/documents` e `GET /teams/:teamId/drive/browser/:scope/files` leem documentos e arquivos existentes em `personal` ou `team` sem rodar manutenção, inicializar armazenamento nem trocar o pagador. Não há emissão de links nessa navegação. As operações anteriores continuam disponíveis para os clientes antigos. Um Desktop novo só mostra o atalho quando recebe a confirmação; não usa as rotas antigas como alternativa à listagem.
  Todas as rotas abaixo são relativas a `/agent/teams/:teamId/drive`. A resposta não deve ser armazenada por caches HTTP compartilhados.

- As pastas ficam em `folders` no próprio espaço de armazenamento, só para existirem vazias; arquivos e documentos continuam dizendo a sua. `POST`, `PATCH` e `DELETE` em `<espaço>/mexerica-storage/folders` criam (`{ folder }`, sem duplicar em pedidos simultâneos), renomeiam ou movem (`{ folder, to }`) e excluem (`?folder=`). O servidor anuncia as rotas com `driveFolders: true`; sem isso, o Desktop esconde as ações de pasta. Renomear exige `canEdit` e excluir exige `canManage` em cada documento da pasta; se faltar em um, nada muda. As [pastas iniciais](../../apps/backend/src/mexerica/drive/default-folders.ts) entram na primeira listagem do espaço, na mesma gravação que marca `defaultFoldersAt`, e por isso acontecem uma vez só.
- `GET /choices` retorna pessoas, bots próprios e grupos disponíveis. A lista ajuda a interface. O servidor repete a autorização no pedido real.
- `GET /documents` lista os documentos visíveis. `?wiki=true&q=reuniao` pesquisa apenas as palavras da publicação. O [catálogo](../../apps/backend/src/mexerica/drive/catalog.ts) compara o título publicado e, para as 50 páginas mais recentes que não casaram pelo título, lê o texto publicado de onde ele está, sem gravar. Cada pessoa ou bot faz no máximo 10 buscas com leitura por minuto; depois disso, só o título conta. O texto de um arquivo publicado pode ficar até 5 minutos na memória do servidor, com teto de 4 milhões de caracteres, e nunca vai para disco. A abertura de um documento lê o texto dos 100 comentários mais recentes; os mais antigos vêm sem texto. O banco não tem índice de palavras. Página num computador desligado só é achada pelo título. A versão atual não pagina o catálogo.
- `POST /documents` recebe `scope`, `title`, `content`, `folder`, `template` e, para bot ou grupo, `ref`. O servidor determina ID, autoria e pagador. A criação bem-sucedida devolve HTTP 201.
- `GET /documents/:id` abre o documento. `?version=3` consulta o histórico autorizado. `?version=wiki` entrega somente o retrato publicado, sem comentários, pessoas, pasta original ou sequência do rascunho.
- `GET /documents/:id?accessOnly=true` atende à tela de falha de leitura. Só o responsável pelo documento ativo recebe o título, identificador, versão, sequência, concessões e número da publicação, se houver. Com `&version=wiki`, só o administrador recebe o ID, o título publicado e a chave de retirada. A projeção não carrega o corpo, comentários ou histórico. [A tela de recuperação](../../apps/desktop/src/mexerica/drive/AccessRecovery.tsx) oferece apenas remoção de acesso e retirada de publicação.
- `PATCH /documents/:id` exige a versão de conteúdo e uma alteração. Compartilhar, arquivar, restaurar, publicar e retirar a publicação também exigem a sequência de metadados lida na abertura da confirmação. A edição retorna o corpo completo. Outras alterações devolvem os metadados atualizados sem `content`. O editor mantém o texto local apenas para o mesmo ID e a mesma versão. Publicar e comentar com citação exigem verificar o texto original. Retirar a publicação, revogar acesso e arquivar funcionam mesmo se o objeto estiver indisponível. Confira os [esquemas validados](../../apps/backend/src/mexerica/drive/schema.ts).
- `POST /documents/:id/withdraw` recebe `withdrawKey`. Só um administrador humano pode retirar uma página por essa via. O identificador muda a cada publicação. O servidor não consulta os bytes do rascunho e retorna apenas a confirmação.

Para publicar um documento que abriu na versão 4 e sequência 9, envie o seguinte corpo no PATCH.

```json
{
  "version": 4,
  "change": {
    "action": "publish",
    "expectedSequence": 9
  }
}
```

Uma edição concorrente devolve HTTP 409. Releia o estado e compare antes de repetir. Reenviar uma lista antiga de colaboradores poderia restaurar uma permissão removida em outra janela. O servidor rejeita entradas repetidas e valida novos destinatários e mudanças de papel. Concessões inalteradas a bots arquivados não impedem revogar outra pessoa. Se o documento mudar durante a leitura, o servidor tenta uma vez obter a versão atual e revalida o acesso. Leituras com versão explícita e Wiki continuam vinculadas à revisão pedida. Uma falha de integridade devolve 503. O leitor da Wiki nunca recebe o rascunho como alternativa.

## Estrutura e decisões

- **Uma identidade por documento.** A coleção `mexerica_drive_documents` guarda equipe, público, referência do espaço, dono, colaboradores, autoria e data dos comentários, versão atual, histórico e publicação. O texto e a citação de cada comentário ficam num arquivo ao lado das revisões, no mesmo lugar; um comentário fora de alcance volta com `unavailable: true`. O ID continua válido depois de mudar título ou pasta. O arquivo Markdown vive em `mexerica_storage_files` com origem `document`. Cada documento tem um espaço interno estável. As rotas comuns de arquivos e tickets não abrem esses objetos.
- **Três identificadores de concorrência.** `head.version` muda ao gravar conteúdo. `sequence` também muda com permissões, comentários e metadados. `publicationId` identifica uma aprovação específica. O leitor valida a publicação após o download. Uma alteração privada não interrompe a leitura da página, mas retirar ou substituir a publicação invalida o resultado em trânsito.
- **Gravação e recuperação.** A aplicação reserva cota, grava um objeto temporário e verifica a autorização de novo. Uma transação MongoDB liga a revisão ao documento apenas se a sequência continuar válida. Um conflito descarta só o objeto temporário. Uma falha no processo deixa objetos temporários para a limpeza após uma hora. Arquivos lidos passam por verificação de tamanho e SHA-256.
- **Reunir edições.** O Desktop guarda, junto do rascunho, o texto de onde a pessoa partiu e compara esse texto com o rascunho e com a versão atual. Título, pasta e marca de modelo são escolhidos campo a campo. O conteúdo é comparado por blocos (parágrafos, itens de lista, tabelas e blocos de código). Mudanças no mesmo bloco, exclusão encostada em outra mudança, duas inclusões no mesmo ponto, o mesmo trecho incluído em lugares diferentes, mudança encostada em um trecho movido ou um trecho retirado pelos dois enquanto há texto novo de um só lado em outro lugar ficam para a pessoa decidir. O resultado é gravado pela edição comum, que o servidor confere contra a versão atual. Uma cópia local de uma versão anterior do aplicativo não guarda o texto de partida e não oferece a união.
- **Histórico limitado.** A [política de retenção](../../apps/backend/src/mexerica/drive/retention.ts) protege versões publicadas, comentadas e manuais. Ao reunir gravações automáticas, a mesma transação marca as cópias substituídas para remoção. A rotina de lixeira repete uma remoção que falhar. A gravação pode exigir espaço para o objeto novo antes do reembolso do anterior.
- **Pagador.** É o dono do documento pessoal, do bot, do grupo ou da equipe conforme o espaço. O colaborador não assume a cobrança. Após a transferência de uma equipe ou grupo, a próxima gravação ou o processo de exclusão da conta anterior ajusta a cobrança de todas as revisões do documento. Um espaço legado com vários documentos exige transferência explícita.
- **Exclusão.** [Remoção de membro](../../apps/backend/src/mexerica/drive/departure.ts) e [exclusão de conta ou equipe](../../apps/backend/src/mexerica/team-data/drive-erasure.ts) têm efeitos diferentes. A saída voluntária ou remoção e a retirada das publicações e concessões pessoais ocorrem na mesma transação. Se uma etapa falhar, o membro continua na equipe e a operação pode ser repetida. Excluir a conta remove os documentos pessoais e de bot, anonimiza referências de autoria e retira comentários do usuário no material mantido. Espaços compartilhados ainda cobrados da pessoa precisam ser transferidos. A exclusão da equipe remove as revisões e aguarda a confirmação do armazenamento. Uma falha admite nova tentativa. Arquivar é reversível e mantém o consumo.

## O que um bot aprende e o que pode consultar

As ferramentas `wiki_search` e `wiki_read` devolvem título, ID e versão da página. A leitura acrescenta o texto aprovado. O bot pode citar essa versão. Um grupo interno recebe apenas essas duas ferramentas após verificar a equipe, o canal, os participantes e os bots. Canais externos, convidados, audiência mista ou desconhecida não recebem essas ferramentas. Clique em [verificação do canal](../../apps/backend/src/mexerica/drive/turn-audience.ts) e [ferramentas](../../apps/backend/src/mexerica/drive/tools.ts) para conferir as regras.

Em conversas privadas autorizadas, `bot_documents_list`, `bot_documents_read`, `bot_documents_create` e `bot_documents_patch` operam no espaço do bot e nos documentos concedidos. O bot fornece a versão esperada e um trecho exato que ocorre uma vez. Uma correspondência ambígua exige nova leitura. A criação é privada. Apenas pessoas decidem se um documento entra na Wiki.

O [controle de audiência](../../apps/backend/src/lib/claude-code-preview/preview-tools/memory-audience.ts) e a [validação das ferramentas de memória](../../apps/backend/src/lib/claude-code-preview/preview-tools/memory-guard.ts) conferem o turno ativo antes de usar memória e antes de expor resultados e eventos. Uma conversa privada do dono pode usar memória pessoal. Uma consulta compartilhada autorizada usa o escopo da equipe do provedor nativo. Uma mensagem de outro canal aguarda um novo turno. O servidor não consegue recolher contexto entregue anteriormente.

Um [disparo agendado](../../apps/backend/src/lib/agent/trigger-pending.ts) preserva na fila o identificador atribuído pelo servidor. Só uma mensagem isolada, com remetente e identificador correspondentes, recebe essa marca no turno. A leitura é restrita à equipe quando o agendamento continua ativo, pertence ao dono da sessão, aponta para ela e o dono ainda pertence à equipe. O agendamento não pode gravar memórias. Disparos sem canal vindos de webhook, execução manual, lotes mistos ou mensagens antigas sem marca não têm acesso. O histórico de execuções da conversa nunca concede acesso.

A busca de memória começa no idioma da pessoa. Preserva termos técnicos e permite equivalentes conhecidos na mesma consulta. [Flexões em português](../../apps/backend/src/mexerica/portuguese-terms.ts) usam um vocabulário limitado e uma regra para o plural em `-ções`. Não há análise morfológica geral. A consulta é textual. Não há modelo extra por busca. A MEP-412 não cria memória global de clientes, não transforma uma pasta em permissão de projeto e não promove páginas ou conversas a Skills automaticamente.

## Arquivos entregues por um Capitão do Capy

A ponte anuncia `capyFiles: 1` quando oferece a conexão pessoal com o Capy, o armazenamento dos Bots está ligado e compartilhado e `MEXERICA_CAPY_FILES` não é `false`. `capy-history` com `files: true` devolve, nas mensagens do Capitão, `files: [{ id, name, size, type, version?, mark? }]` e `at`, inclusive mensagens sem texto. Sem o campo, a resposta não muda. Caminhos, hashes e endereços do Capy não saem do servidor: `mark` é um hash do identificador de conteúdo do Capy, só para perceber que o arquivo mudou. O `409` de `capy_file_changed` traz o arquivo como está agora em `details.file`.

[`capy-save-file`](../../apps/backend/src/mexerica/bot-bridge/personal-capy-save.ts) confere sessão, participação e conexão, o Capitão e a mensagem lida de novo no Capy, compara o que a pessoa confirmou e só então pede o endereço de download. O arquivo é buscado por https, sem credencial e sem redirecionamento, em até 90 segundos, e gravado em fluxo no espaço pessoal. Quando os bytes chegam, e antes de o arquivo ficar pronto, o acesso, a entrega e a pasta são conferidos outra vez; se algo mudou, o envio é descartado e a cota reservada volta. Uma mudança no instante entre essa conferência e a publicação não é vista.

Se o servidor parar no meio de uma cópia, a cota pode continuar reservada até a limpeza: cerca de uma hora quando o envio ainda não tinha começado (menos, se a mesma entrega for salva de novo), até cerca de 6 horas quando já tinha começado, e sem prazo num bucket quando não dá para saber se os bytes ainda vão chegar. Uma chave no `origin` do arquivo, com índice único por espaço, mantém uma só cópia por entrega, mesmo com pedidos simultâneos.

Erros: `capy_file_changed`, `capy_file_unavailable`, `capy_folder_unavailable`, `capy_file_incomplete`, `storage_file_too_large`, `storage_quota_exceeded` e `storage_provider_unavailable`.

## Verificação

Use dados sintéticos e MongoDB descartável com réplica. Em `apps/backend`, configure `MONGODB_DB` com um nome exclusivo iniciado por `nuphos_test_` e `MONGODB_URI` e `TEST_MONGODB_URI` com a mesma réplica. Para testar a migração de disco para S3, configure `TEST_BOT_STORAGE_S3_ENDPOINT`, `TEST_BOT_STORAGE_S3_ACCESS_KEY_ID` e `TEST_BOT_STORAGE_S3_SECRET_ACCESS_KEY` para um MinIO de teste. Rode cada conjunto isolado para impedir que simulações de módulos afetem outras suítes.

```sh
bun test src/mexerica/drive/drive.mongo.test.ts
bun test src/mexerica/drive/move.mongo.test.ts
bun test src/mexerica/bot-bridge/personal-capy-save.mongo.test.ts
bun test src/mexerica/bot-storage/move-documents.mongo.test.ts
bun test src/mexerica/drive/retention.test.ts
bun test src/lib/agent/trigger-pending.test.ts
bun test src/routes/agent/chat-preview-context.test.ts
bun test src/lib/identity/team-removal.test.ts
bun test src/mexerica/team-data/drive-erasure.mongo.test.ts
bun test src/mexerica/drive/tools.test.ts
bun test src/lib/agent/channel-wake-audience.test.ts
bun test src/lib/claude-code-preview/preview-tools/memory-audience.test.ts
bun test src/lib/agent/memory-native/drive-recall.mongo.test.ts
bun test src/routes/route-access.test.ts
bun run check:api
bun run typecheck
```

Em `apps/desktop`, use Node com suporte a TypeScript e as dependências do projeto.

```sh
bun test src/mexerica/drive/Editor.test.tsx
bun test src/mexerica/drive/DriveLibrary.test.tsx
bun test src/mexerica/drive/SaveArtifact.test.tsx
node --experimental-strip-types --experimental-test-module-mocks --test electron/mexerica/drive.test.ts src/mexerica/drive/*.test.ts
pnpm typecheck
pnpm build
```

Para conferir manualmente, use dois membros e um administrador. Publique a versão 2, salve uma 3 privada e pesquise uma palavra exclusiva de cada versão. A Wiki só encontra a primeira. Revogue o segundo membro em uma janela e tente salvar a lista antiga em outra. O pedido antigo deve falhar. Retire a publicação como administrador e confirme que o original continua disponível apenas para pessoas autorizadas.
