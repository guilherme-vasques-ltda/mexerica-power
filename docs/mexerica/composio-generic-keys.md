# Chave própria e pedido de preparo no catálogo

Esta etapa estende o [fluxo de chave pessoal](composio-personal-key.md) aos demais serviços do catálogo do Mexerica Plugins que pedem a chave da própria pessoa (`personal_key`) e registra pedidos de preparo para os serviços que ainda não estão prontos (`needs_setup`). PostHog, Brave Search, Sentry e PostHog MCP mantêm o fluxo e o despacho restrito que já tinham; nada muda para eles.

## Flag

`MEXERICA_COMPOSIO_GENERIC_KEYS` vem **desligada**. Sem ela, o servidor não anuncia o recurso, as rotas de pedido respondem 404 (`composio_setup_requests_disabled`), nenhuma conexão por chave é concluída nem usada, e o app não mostra nada novo. Ela só tem efeito junto com o catálogo e as conexões do catálogo ligados.

## Fluxo da chave

1. A pessoa escolhe um serviço `personal_key` e toca em Conectar. O servidor usa **uma** configuração de autenticação por serviço (coleção `mexerica_composio_generic_key_configs`), criada na primeira vez. Se duas criações disputarem, a perdedora usa a vencedora e registra o id da sua cópia órfã (`composio.generic_key.orphan_config`). O servidor nunca apaga configuração sozinho.
2. A chave é digitada somente na página HTTPS do Mexerica Plugins. O servidor e o app nunca a recebem.
3. Antes de ler a conta, o servidor exige que o projeto mascare chaves e confere que a configuração da conta ainda é a armazenada. Ao concluir, recusa se a flag foi desligada ou se a configuração mudou. A conexão é gravada com `genericKey` e com o status próprio `active_key`, que versões anteriores não leem como ativo; a lista a devolve como `active` com `key: true`, para o app reconectar pelo mesmo fluxo. Uma tentativa iniciada pela primeira versão do fluxo (sem `genericKey`) é recusada.
4. Para usar a conta, o servidor repete essas conferências e esconde do bot qualquer texto de erro vindo do serviço.

## Limpeza manual de configurações

Duas situações deixam uma configuração de autenticação sem uso no fornecedor: a perdedora de uma disputa (`composio.generic_key.orphan_config`) e uma resposta de criação que não confere (`composio.generic_key.unexpected_auth_config`). O log traz o serviço e o id. Confira no painel do fornecedor que a configuração não é a armazenada em `mexerica_composio_generic_key_configs` nem tem contas conectadas, e só então apague à mão.

## Serviços só com token

O fluxo de chave própria sempre pede o esquema `API_KEY`. Com a flag ligada, o catálogo só anuncia como `personal_key` (conectável) o serviço cujo esquema inclui `API_KEY`; o que oferece só `BEARER_TOKEN` é anunciado como `needs_setup` (o app oferece "Pedir preparo") e a rota de início recusa com 409 `composio_service_needs_setup`. Com a flag desligada nada muda. Os serviços com fluxo próprio (posthog, brave_search, sentry e semelhantes) não mudam.

## Saída da equipe

Quando a pessoa sai da equipe, é removida dela pelo administrador ou quando a equipe é excluída (pelo dono ou pelo operador), o servidor apaga as conexões e as tentativas do catálogo do Mexerica Plugins daquele par pessoa-equipe e revoga as contas no fornecedor. Vale para todos os serviços do catálogo, com ou sem chave própria, e não depende da flag. A exclusão global da pessoa continua pelo fluxo que já existia. As conexões da mesma pessoa em outras equipes não mudam. Os pedidos de preparo ficam guardados.

1. **Revogação durável com nova tentativa.** Numa única transação: a saída é marcada (`mexerica_composio_departures`), cada conta conectada do par entra na fila `mexerica_composio_revocations` (o id da conta é a chave única, então repetir a saída não duplica nada nem zera as tentativas), as conexões do par são apagadas e as tentativas em andamento são paradas. Depois o servidor tenta apagar cada conta no fornecedor; a linha só sai da fila quando o fornecedor confirma (404 conta como já apagada). Uma falha espera mais a cada vez (1 minuto, dobrando até 6 horas) e, depois de 12 tentativas, a linha recebe `failedAt` e o log `composio.departure.revoke_failed` traz só o motivo da saída, o número de tentativas e o status HTTP, sem id de conta nem texto do fornecedor. Para tentar de novo, remova `failedAt` e ponha `nextAttemptAt` no passado. As tentativas paradas seguem o caminho de revogação que já existia (elas mesmas são o registro durável, com a conferência do alias antes de apagar) e somem quando o fornecedor confirma.
2. **Mesmo lock das gravações.** A transação da saída segura a mesma linha (`mexerica_composio_members`) que toda gravação de conexão segura. Uma gravação que já tem o lock termina antes e é apagada pela saída; a que vem depois lê a marca de saída sob o lock e é recusada com 403 `composio_team_membership_ended`. Assim, uma conexão começada antes da saída e concluída depois falha (e a conta é revogada), e um início em andamento revoga a conta que recebe de volta. Voltar à equipe libera de novo: a marca só vale enquanto a entrada atual na equipe for anterior a ela.
3. **Ids normalizados.** As rotas de conexão passam o id da equipe e o da pessoa para minúsculas antes de ler ou gravar, as linhas antigas são convertidas ao subir, e a saída procura as linhas do par sem diferenciar caixa.

Se o servidor cair entre a mudança na equipe e a revogação, ou se a saída for feita por uma réplica anterior a esta versão, a varredura periódica (a cada 5 minutos, com o catálogo ligado) encontra conexões de um par que a equipe mostra como fora (ou de uma equipe excluída) e faz a mesma saída (`via: reconcile`). Uma equipe que não existe no banco não é tocada. A fila só chama o fornecedor com o catálogo configurado; desligado, os pedidos esperam na fila.

## Pedido de preparo

`POST /composio-connections/setup-requests` (qualquer membro logado, só para serviço `needs_setup`) registra o pedido; há no máximo 20 por pessoa e um por pessoa, equipe e serviço. `GET` da mesma rota exige administrador da equipe e lista só os pedidos dela, 100 por página, com `nextCursor` (passe-o em `?cursor=`). Remover todas as conexões da pessoa também apaga os pedidos dela. O catálogo devolve `setupRequested: true` nos serviços já pedidos pela pessoa na equipe informada em `?team=` (sem `team` não há marca).

## Contrato app e servidor

- O servidor anuncia `composioGenericKeys: true` em `GET /composio-catalog/capabilities`, só com a flag ligada e as conexões do catálogo ativas.
- App novo, servidor antigo ou flag desligada: sem a capacidade o app mantém o aviso antigo e não oferece Conectar por chave nem Pedir preparo; o `/start` existente nunca abre conexão por chave.
- App antigo, servidor novo: o app antigo não conhece os campos novos (`key`, `setupRequested`) e os ignora; não abre o fluxo de chave.
- Dado criado pelo servidor novo (conexão `genericKey`) não é adotado pelo fluxo antigo.

## Réplica antiga

Uma réplica de versão anterior não adota uma tentativa de chave própria desta versão: o hash do código fica vazio nos campos que ela lê, então ela não conclui a conexão. A conexão já concluída fica com o status `active_key`: a réplica antiga a lista no prompt do bot, não a executa (só executa status `active`) e pode marcá-la como `needs_reconnect`. O app antigo descarta a linha na lista. Ainda assim, não ligue a flag com réplicas antigas no ar e, antes de voltar de versão, siga o passo a passo em `deploy/mexerica/README.md`.

## Para reverter

Desligue a flag. As conexões `genericKey` deixam de ser usadas e de ser concluídas por esta versão; os pedidos ficam guardados. Para voltar a uma versão anterior, se a chave própria já foi usada, revogue antes as contas e limpe as conexões e tentativas `genericKey` (passo a passo em `deploy/mexerica/README.md`). Uma versão anterior não revoga na saída da equipe; antes de voltar, espere a fila `mexerica_composio_revocations` esvaziar (ou resolva à mão as linhas com `failedAt`). Apague as configurações criadas no fornecedor só depois de revogar as contas.

## Pergunta em aberto (não provada)

O corpo de `POST /auth_configs` está em uma única função, `genericKeyAuthConfigBody`. A referência pública mostra `authScheme` no exemplo HTTP e `auth_scheme` no exemplo do SDK. Ninguém testou contra a conta real. O servidor valida a resposta campo a campo e confere a configuração devolvida na criação (serviço pedido, esquema de chave e não gerenciada pelo fornecedor) antes de abrir qualquer link; um formato errado recusa a conexão, não a enfraquece.

Perguntas para confirmar na conta real, antes de ligar a flag:

1. O corpo aceito usa `authScheme` ou `auth_scheme`?
2. A resposta de `POST /auth_configs` e o `GET /auth_configs/{id}` trazem `auth_scheme`, `is_composio_managed` e `toolkit.slug` com esses nomes?
3. O projeto mascara as chaves para toda configuração criada pela API?
