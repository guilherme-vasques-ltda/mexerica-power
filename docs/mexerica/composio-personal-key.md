# Conexão por chave no catálogo Composio

PostHog e Brave Search usam o [Connect Link hospedado](https://docs.composio.dev/docs/tools-direct/authenticating-tools#hosted-authentication-connect-link). A pessoa digita a chave somente no formulário HTTPS do Composio. O Mexerica não recebe o valor; guarda apenas as referências da conexão após verificar que ela está ativa e pertence ao titular, ao serviço e à configuração esperados.

## Estado padrão e preparo

O recurso vem desligado. Em ambientes em que o catálogo e o retorno HTTPS já estão configurados, o operador pode indicar o ID de uma configuração `API_KEY` existente e habilitada para cada serviço, em `MEXERICA_COMPOSIO_POSTHOG_AUTH_CONFIG_ID` ou `MEXERICA_COMPOSIO_BRAVE_SEARCH_AUTH_CONFIG_ID`. Não coloque a chave do usuário nessas variáveis. A configuração precisa usar a chave fornecida pelo titular no Connect Link, sem credencial compartilhada. Para PostHog, a chave deve ser pessoal, com acesso de leitura mínimo e na região do projeto; uma chave de ingestão não serve. Nenhuma configuração é criada pelo Mexerica.

Esta etapa permite cadastrar e revogar a conexão, **não** usá-la em bots. O servidor bloqueia execução para essas contas mesmo com uma política de todas as ações. PostHog ainda precisa do vínculo de projeto; Brave Search, do conjunto de operações permitidas.

## Contrato

O servidor anuncia `composioHostedPersonalKey` como lista de serviços preparados localmente em `GET /composio-catalog/capabilities`. A presença é necessária para oferecer o fluxo, não garante que a configuração remota esteja válida. `POST /start-personal-key` na rota de conexões da equipe recebe somente `toolkit` e, opcionalmente, `reconnect`, com sessão do titular. O retorno e a conclusão usam o contrato já existente.

Um cliente novo não oferece o fluxo se a capacidade estiver ausente (servidor antigo ou configuração desligada); o `/start` existente não abre conexões por chave. Clientes antigos mantêm os fluxos anteriores dos demais serviços. Antes de reverter para um servidor que ainda aceite despacho genérico dessas contas, revogue as conexões desta etapa: uma versão antiga não conhece o bloqueio novo.
