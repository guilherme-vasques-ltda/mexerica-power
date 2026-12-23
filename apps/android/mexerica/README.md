# Mexerica no Android

O que a pessoa vê com a marca Mexerica, sem reescrever os arquivos que vêm da origem.

- `res/`: arte do Mexerica (ícone do app, ícones alternativos, logo da tela de entrada, ícone de notificação) e os nomes dos ícones no seletor. Entra nos builds debug e release por cima dos recursos de mesmo nome em `app/src/main/res` (`app/build.gradle.kts`).
- `render-brand-art.py`: gera os PNG de `res/` a partir de `brand/assets/logo`. Rode da raiz do repositório depois de mudar a arte.
- Textos: cada build grava em `app/build/generated/res/mexericaBrandStrings*` os textos de `app/src/main/res/values*/strings*.xml` que dizem "Nuphos", já com "Mexerica" (mesma regra do `brandText` do Desktop). Texto novo que chegar da origem já sai com a marca.

A arte segue `brand/LICENCA-DA-ARTE.md`.

## Cartão Mexerica Plugins no chat

`app/src/main/java/ai/nuphos/android/mexerica/ChatConnect*.kt` desenha o cartão que conecta um serviço pelo chat (MEP-159), com o mesmo comportamento do Desktop (`apps/desktop/src/mexerica/chat-connect`). Só aparece quando o servidor anuncia `chatConnect >= 2` em `/composio-catalog/capabilities`; senão a pergunta comum continua. O login abre numa Custom Tab e volta por `mexerica://composio-connection`, que só conclui o cartão cujo `state` o iniciou. Pontos de ligação no código da origem: uma linha em `BotQuestionCard.kt` e o host `composio-connection` no `AndroidManifest.xml`.

Com `chatConnect >= 3`, o cartão sem serviço (`mexericaConnect: {}`) vira a etapa de servidor MCP próprio (`ChatConnectMcp*.kt`). Só administrador da equipe escolhe ou cadastra um servidor; o valor dos cabeçalhos fica num campo de senha, vai só no corpo de `POST /teams/:teamId/mcp-servers` e é apagado depois do envio. A chave usada nas permissões e no `chat-answer` é a da linha `mcp:<id>` (ou `mcp:<id>:<versão>`) das permissões do Bot desta conversa (ou do primeiro); sem nenhum Bot para ler, o servidor não pode ser liberado pelo chat. Sem ações classificadas, só grava `mode: "all"` depois do consentimento explícito. O app não altera `mcpServerIds`.

## Catálogo e Minhas conexões nos Conectores

`CatalogScreenContract.kt`, `CatalogModel.kt` e `CatalogSection.kt` (MEP-79) desenham, no fim da tela de Conectores, "Minhas conexões do catálogo" e "Adicionar do catálogo", com o mesmo comportamento do Desktop (`apps/desktop/src/mexerica/composio/`). Só aparecem quando `GET /composio-catalog/capabilities` anuncia `composioCatalog` e `composioConnections`; num servidor mais antigo o app pergunta só as capacidades e a tela não aparece, sem erro. Cada conexão mostra o nome e o número da MEP-74 (`personal-credentials/connection-names/composio-<serviço>`), com Renomear (só quando o servidor deixa), Reconectar (só em `needs_reconnect` e só para serviços que entram pelo login simples) e Remover com confirmação. A lista do catálogo cresce com "Mostrar mais" (`nextCursor`); só `composio_managed` conecta, os demais aparecem desabilitados com o aviso. O login abre numa Custom Tab e volta por `mexerica://composio-connection`, roteado por `ChatConnectReturns` como o cartão do chat (uma chave de progresso própria, `catalog|<equipe>`). Ficam de fora na primeira versão: logotipos remotos (aparece a inicial do serviço), Sentry/PostHog/Brave Search (projeto e chave) e os servidores MCP de consulta. Ponto de ligação no código da origem: um `item` em `ui/connectors/ConnectorsPage.kt`.

## Widgets de Bot

Os widgets da tela inicial mostram e leem (TalkBack) só o nome e o estado de cada Bot, nunca o texto das mensagens (MEP-165). O texto sai de `app/src/main/java/ai/nuphos/android/mexerica/MexericaWidgetText.kt`; o ponto de ligação no código da origem é o `WidgetText` em `widget/BotWidgetViews.kt`. As descrições em inglês ficam em `res/values/mexerica_widget_strings.xml`, por cima das da origem.

## WhatsApp do Bot

`app/src/main/java/ai/nuphos/android/mexerica/whatsapp/` desenha o WhatsApp de um Bot nos detalhes dele (MEP-174), só para o dono: aviso de risco, pareamento por código, estado do número, configurações, a transcrição (áudios, vídeos e "De quem transcrever"), os contatos (lista paginada de `GET .../contacts`, com uma chave por contato que manda `PATCH .../contacts/:contactId { marked }`; só os marcados acordam o Bot), o aviso de quando o Bot não conseguiu responder (`turnRefusal`) e Desconectar. Os contatos só aparecem quando as capabilities trazem `inbox`; um 404 em `/contacts` também os esconde. As escolhas usam o seletor com menu suspenso das configurações de voz (`Choice`, em `voice/SpeechVoicePicker.kt`). Só aparece quando `GET /mexerica-whatsapp/capabilities` responde; num servidor sem WhatsApp, ou com ele desligado, os detalhes ficam como eram. A transcrição só aparece quando `GET /agent/mexerica-transcription/capabilities` anuncia `transcription.version` 1; com `{}`, ou com 404 na rota do Bot, a seção some. Com `ready:false` as chaves ficam apagadas e a nota manda configurar a chave nas configurações de voz (no Android elas ficam no perfil, sem seção própria de transcrição para onde levar um link); com `pending` aparece "Aplicando ao WhatsApp…". sem `turnRefusal`, nenhum aviso. O pareamento é só por código: o QR mostrado no próprio celular não serve para o WhatsApp do mesmo aparelho. Os textos ficam em `res/values*/mexerica_whatsapp_strings.xml`, e cada valor do servidor vira texto em `WhatsappText.kt`. Nada é registrado em log: nem número, nem código. Ponto de ligação no código da origem: uma linha em `ui/chats/ChannelScreen.kt`.

## Ferramentas do Bot

`app/src/main/java/ai/nuphos/android/mexerica/bottools/` desenha o cartão "Ferramentas do bot" nos detalhes do Bot (MEP-191), só para o dono e independente do WhatsApp: duas chaves, transcrição e tradução, que começam desligadas e valem em qualquer conversa com o Bot. Só aparece quando `GET /agent/mexerica-transcription/capabilities` traz `transcription.botTools` 1 e `GET .../bots/:botId/tools` responde; 404 ou 403 escondem o cartão. A chave de tradução só aparece quando o anúncio traz `translation`. O `PUT` manda sempre os dois valores, e um erro devolve a chave ao valor anterior. Textos em `res/values*/mexerica_bot_tools_strings.xml`. Ponto de ligação no código da origem: uma linha em `ui/chats/ChannelScreen.kt`.

## Andamento de um plano por 7 dias

`app/src/main/java/ai/nuphos/android/mexerica/planstatus/` (MEP-775) põe no cartão de `plugin_status` a escolha "Só desta vez" (já marcada) ou "7 dias", quando o pedido em `runtimeState.requests` traz `toolCall.planStatus` com `plan-status-approval-v1`. Sem a oferta, ou em outro formato, fica o cartão avulso. "7 dias" some depois de `waitUntil`. A resposta vai para `POST /agent/conversations/:botId/tool-approvals/:toolCallId`; só "7 dias" manda `duration`. Nos detalhes do Bot, só para o dono, o cartão "Autorizações para ver o andamento de planos" lista e revoga o que vale, e some quando não há nada. Textos em `res/values*/mexerica_plan_status_strings.xml`. Pontos de ligação no código da origem: `session/ChatSession.kt` (`planStatusRequest` e `decidePlanStatus`), `ui/chat/ConversationScreen.kt` (`ApprovalActions`) e uma linha em `ui/chats/ChannelScreen.kt`.

## Imagens externas no chat

`ExternalImagePolicy.kt` e `ui/components/ExternalImage.kt` (MEP-479) decidem quais imagens do Markdown e do HTML das mensagens o app busca sozinho: só as do servidor configurado. Qualquer outra imagem https aparece como um cartão "Toque para carregar imagem de <domínio>" e só carrega depois do toque (a escolha vale até o app fechar); http, file, content e data nunca carregam. Pontos de ligação no código da origem: `ui/components/MarkdownText.kt` (o `imageTransformer` e `NuphosMarkdownImage`).
