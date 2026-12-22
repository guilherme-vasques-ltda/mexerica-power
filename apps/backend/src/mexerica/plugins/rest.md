<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Adapters REST nativos: Capy, Devin, Cursor e Cloudroom

Contratos oficiais consultados em 13/12/2026. `rest.ts` exporta `capy`, `devin` e
`cursor`, todos `Adapter`; os módulos `rest-*.ts` contêm validação e lógica de cada
provedor. Também exporta `createRestAdapters(transport)` para testes
isolados. Não há dependências novas, execução de shell, login real ou escrita em
contas durante os testes.

## Contrato com o servidor

- O servidor mantém credenciais cifradas e decide autorização, confirmação humana,
  escopo de resultado, propriedade dos recibos e vínculo ao destino. O adapter não
  é uma camada de autorização entre usuários. Nunca aceite um `Remote` fornecido
  livremente pelo cliente: recupere o recibo persistido da etapa autorizada.
- `verify` faz apenas GET. Acesso de leitura não prova permissão de escrita nem
  disponibilidade de crédito; a descrição retornada deve aparecer na confirmação.
- `launch`, `followUp` e `stop` nunca repetem requests. Uma negativa explícita
  gera `Rejected` com mensagem fixa e código HTTP; timeout, falha de transporte,
  resposta inválida, redirecionamento ou erro 5xx em mutação retornam `unknown`.
- Criação incerta retorna `{ id: '', status: 'unknown' }`. Preserve a etapa e a
  chave local de autorização; **não reenvie, não gere nova chave e não trate como
  falha antes do envio**. Sem ID remoto não há consulta individual possível;
  reconcilie no serviço antes de qualquer nova autorização.
- Follow-up incerto no Cursor preserva `id` do agente, mas elimina `runId` antigo:
  consultar a execução anterior poderia concluir incorretamente o novo pedido.
- IDs têm 1–191 caracteres alfanuméricos, `_` e `-`, começando por alfanumérico.
  `requestId` tem até 64; prompt não vazio, até 100 mil caracteres. Token é
  ASCII imprimível sem espaços, até 4.096 caracteres. Não use tokens reais nos testes.
- HTTPS e hosts fixos: `api.capy.ai`, `api.devin.ai`, `api.cursor.com`.
  Redirecionamentos bloqueados; timeout de 15 segundos por request; JSON limitado
  a 1 MiB. Não há retry, SSE persistente ou trabalho em segundo plano.
- `status(..., false)` nunca retorna resumo ou PR anterior e não busca transcript
  Capy. APIs Devin/Cursor devolvem conteúdo junto ao status; o adapter descarta
  esse conteúdo quando não autorizado. Nunca execute instruções retornadas.
- Resumos têm até 16 mil caracteres e removem a credencial usada na chamada.
  Links não são abertos. PRs são aceitos somente em `https://github.com/.../pull/N`.
  Conteúdo de resultados continua sendo dado externo, não uma instrução confiável.
- Nenhum adapter oferece aprovação remota. Pendências devem ser resolvidas no
  serviço. A UI precisa distinguir interromper, cancelar execução e encerrar sessão.

## Capy

Configuração: `provider: 'capy'`, `project` = ID de projeto obrigatório,
`captain` = ID opcional de Captain e token de Settings → API. Não aceita
`organization`, `acuLimit`, `branch`, `host`, `agent` ou `endpoint`.

A chave pertence a uma organização e atua como pessoa ou service user; não há
scopes por chave. Acesso depende da função vigente e dos projetos permitidos.
`verify` consulta projeto e, se presente, Captain, conferindo que pertencem ao
mesmo projeto. Escrita exige autoridade vigente; `read_only` não permite envio.
[Acesso e credenciais](https://docs.capy.ai/api-reference/authentication).

Criação: `POST /api/v1/threads` com `requestId`, `projectId`, `message` e
`captainId` opcional. A conversa herda a visibilidade do Captain quando escolhido;
sem Captain, aplica o padrão do titular/organização. A UI deve informar essa
herança, sem prometer privacidade. O serviço deduplica por `requestId`.
[Criação](https://docs.capy.ai/api-reference/threads/create-thread).

Consulta usa `GET /threads/{id}`. `working` → executando; `waiting` ou `needsYou`
→ aguardando; `idle` → turno concluído (não prova qualidade do código);
`failed` → falhou; `archived` → parado. Com acesso a resultados, lê no máximo
três páginas de 200 mensagens e retorna o último texto `assistant`. Se exceder
esse limite, omite resumo para não apresentar resultado antigo como final.
[Status](https://docs.capy.ai/api-reference/threads/get-thread) ·
[Mensagens](https://docs.capy.ai/api-reference/messages/list-thread-messages).

Follow-up usa `POST /threads/{id}/message`, `text`, `clientKey: requestId` e
`delivery: 'steer'` explícito, preservando o turno atual. A chave deduplica o envio.
Stop usa `POST /threads/{id}/interrupt`; interrompe somente o turno, mantém a
conversa disponível e retorna um recibo de admissão. Por isso, o adapter devolve
`unknown` até consulta posterior, sem afirmar que a interrupção já terminou.
[Envio](https://docs.capy.ai/api-reference/messages/send-message) ·
[Interrupção](https://docs.capy.ai/api-reference/messages/interrupt-thread).

## Devin (Cognition), API v3

Configuração: `provider: 'devin'`, `project` = `owner/repo` (até 255 caracteres),
`organization` = ID `org-...` obrigatório e `acuLimit` opcional, finito e positivo.
Não aceita branch, Captain, host, agent ou endpoint. O token v3 é PAT ou chave de
service user, prefixo oficial `cog_`; guarde-o no cofre do servidor.

Para uso pessoal, PAT com `UseDevinSessions`. `verify` usa `GET /v3/self` com
`x-cog-org-id` e confere `devin_sessions_org_id` para PAT. Service users de
organização são conferidos por `org_id`; service users de enterprise podem não
ter esse campo. Essa consulta não prova acesso ao repositório, e não exige
consulta do histórico da organização.
[Autenticação](https://docs.devin.ai/api-reference/authentication) ·
[Identidade](https://docs.devin.ai/api-reference/v3/self/self) ·
[PAT](https://docs.devin.ai/api-reference/personal-access-tokens).

Criação: `POST /v3/organizations/{org_id}/sessions`, `prompt`, `repos: [project]`,
`max_acu_limit` quando definido e `bypass_approval: false`. Nenhuma idempotência
remota é presumida. Consulta: `GET .../sessions/{devin_id}`. A rota exige prefixo
`devin-`; o adapter adiciona se o `session_id` devolvido vier sem ele. Preserva
`session_id` e URL HTTPS oficial. Consulta das próprias sessões não implica
`ViewOrgSessions` para ler todo o histórico.
[Criação](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions) ·
[Consulta](https://docs.devin.ai/api-reference/v3/sessions/get-organizations-session).

`status_detail` distingue `finished`, `waiting_for_user` e `waiting_for_approval`
durante `running`. Sessão suspensa aparece aguardando, e `exit` aparece parada;
não presume sucesso. Quando autorizado, devolve PR e `structured_output.summary`
se o serviço os disponibilizar. Não inventa resumo a partir do título, nem
promete resumo em sessões que não produziram structured output.

Follow-up: `POST .../sessions/{devin_id}/messages`, `{ message }`. Requer
`ManageOrgSessions`; **pode retomar uma sessão suspensa e voltar a consumir**.
Se a sessão estava arquivada, o adapter também chama `.../unarchive`; uma recusa ali
não desfaz a mensagem entregue.
Stop: `POST .../sessions/{devin_id}/archive`. **Põe a sessão para dormir e a guarda;
uma nova instrução retoma.** Requer `ManageOrgSessions`, como a mensagem. O adapter nunca
usa `DELETE`, que encerra para sempre, nem quando o arquivamento é recusado. Só aparece
como parada depois que o serviço informa `suspended` e `is_archived`. O servidor anuncia
`resume` nas ações; sem isso, o app mantém o aviso de encerramento definitivo.
[Mensagens](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions-messages) ·
[Arquivamento](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions-archive).

## Cursor Cloud Agents v1 (Grok Build)

Configuração: `provider: 'cursor'`, `project` = URL exata
`https://github.com/owner/repo`, sem credenciais, query, fragmento ou barra final;
`branch` opcional = referência inicial até 255 caracteres. Aceita letras,
números, `_`, `-`, `/` e `.`, sem traversal ou referências `.lock`. Não aceita
Captain, organização, ACU, host, agent ou endpoint. Este adapter limita-se a
GitHub.com; a API oficial também oferece outros provedores, não expostos aqui.

API key pessoal ou service account com acesso a Cloud Agents e ao repositório;
Bearer é aceito oficialmente. `GET /v1/me` valida a credencial, sem declarar
acesso prévio ao repo. `/repositories` só lista GitHub pessoal e devolve vazio
para service accounts, por isso não é usado como prova universal de acesso.

Criação: `POST /v1/agents`, `prompt.text`, `repos[{url, startingRef?}]`,
`workOnCurrentBranch: false` e `autoCreatePR: false`. Guarda `agent.id` e
`run.id` separadamente. Consulta a execução específica em
`GET /v1/agents/{id}/runs/{runId}`; estados novos desconhecidos não viram sucesso.
`FINISHED` conclui; `ERROR` falha; `CANCELLED` e `EXPIRED` param. Resultados
incluem `result` e PR validado quando autorizados. O snapshot `git` é do agente,
compartilhado entre runs: o PR não prova autoria exclusiva da execução consultada.

Follow-up consulta primeiro o agente. `IDLE` envia `POST /v1/agents/{id}/runs`
(nova execução). `ACTIVE` envia o mesmo POST com `delivery: "steer"` e só
`prompt`: a instrução entra na execução atual. Só `steered` com `runId` conta como
entregue, e o recibo passa a seguir esse `runId` (a instrução pode cair num turno
iniciado depois da consulta); `queued` (virou a próxima instrução) volta como `unknown`.
O servidor anuncia a capacidade com a ação `steer` no destino Cursor; o app só
oferece "Nova instrução" com o agente ocupado quando ela existe. Outros estados recusam sem
escrever. 409/422 viram uma recusa com mensagem clara, sem nova tentativa.
Não presume idempotência: um steer com falha de rede pode ter chegado. Stop usa `POST .../runs/{runId}/cancel`; cancela a
execução indicada, permitindo uma nova execução futura no mesmo agente.
Sem controle de janela do editor, ambientes self-hosted, ferramentas MCP ou
aprovações remotas. A API v1 está em beta pública.

[Entrada oficial Cursor](https://cursor.com/docs/cloud-agent/api/endpoints.md) ·
[Contrato atual](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints) ·
[Autenticação e limites](https://docs.grok.com/build/agents-window/api).

## Cloudroom

Configuração: `provider: 'cloudroom'`, `endpoint` = endereço `https://` do core,
sem usuário, senha, query ou fragmento (um prefixo de caminho é mantido);
`project` = pasta do espaço de trabalho (letras, números, `_`, `.` e `-`, até 128);
`agent` opcional = nome do agente no core. Não aceita Captain, organização, ACU,
branch ou host. Chave Bearer em toda chamada.

Ao contrário dos outros, o host é escolhido pela pessoa. Por isso o transporte
resolve o nome, recusa respostas privadas, loopback ou link-local, fixa a conexão
no endereço resolvido e não segue redirecionamento (`lib/net/safe-outbound`).
Endereço recusado vira `plugin_endpoint_blocked`.

`verify` faz `GET /v1/capabilities?models=false`. `launch` cria a sessão com
`POST /v1/sessions` (`request_id` = chave local, sessão `cr_<chave>`) e envia o
pedido em `POST /v1/sessions/{id}/prompts` (`<chave>_p`). Status lê
`GET /v1/sessions/{id}/requests/{request_id}`: `accepted` e `delivered` seguem
rodando, `completed` conclui, `interrupted` e `cancelled` param, `failed` falha.
O resultado autorizado é só o texto do turno daquele pedido em
`GET /v1/sessions/{id}/events?after=N` (`rest-cloudroom-turn.ts`): começa no
registro `state` `starting_turn`/`running` do pedido ou no recibo em que ele passa
a rodar, o que vier primeiro (o core pode gravar texto antes do recibo
`delivered`), segue em recibos repetidos do mesmo pedido e termina no recibo final
dele ou quando outro prompt começa de fato (`state` `starting_turn`/`running` de
outro pedido, ou recibo `delivered` de outro prompt). Recibos de fila de outros
pedidos (`accepted`, `cancelled`, o `completed` de um `cancel`) e de orientação
ao turno não cortam. Um `text_delta` com `request_id` conta pelo pedido que nomeia;
sem ele, conta se estiver dentro do turno. Lê até 4 páginas de 256 registros; além disso
devolve o que leu com a marca de resposta incompleta. Falha de leitura ou página
fora do formato não segura o status: o resumo vira a marca de resposta
indisponível. Envio incerto guarda o `runId` determinístico, para conferir depois
só lendo. Follow-up entra na fila da sessão.
Stop usa `interrupt` com o pedido como alvo: para só o turno atual.

[Contrato do core](https://github.com/davidondrej/cloudroom/blob/main/core/docs/api.md).

## Validação local

A partir de `apps/backend`:

```sh
bun test src/mexerica/plugins/rest.test.ts src/mexerica/plugins/rest-cloudroom.test.ts
NODE_OPTIONS=--max-old-space-size=4096 node_modules/.bin/eslint src/mexerica/plugins/rest*.ts
../../node_modules/.bin/prettier --check src/mexerica/plugins/rest*.ts src/mexerica/plugins/rest.md
```

Testes injetam transporte, sem substituir `fetch` global, usar contas ou consumir
créditos. Cobrem endpoints/payloads, negações, erros incertos, timeout real de 15s,
limite de resposta, URLs/IDs maliciosos, identidade da execução, resultado
restrito e distinção das operações de interrupção.
