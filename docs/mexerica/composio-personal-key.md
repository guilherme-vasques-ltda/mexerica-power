# Conexão por chave no catálogo Composio

PostHog e Brave Search usam o [Connect Link hospedado](https://docs.composio.dev/docs/tools-direct/authenticating-tools#hosted-authentication-connect-link). A pessoa digita a chave somente no formulário HTTPS do Composio. Em configurações próprias, a [API de contas só mascara chaves se o projeto estiver configurado para mascará-las](https://docs.composio.dev/docs/changelog/2026/04/22). O Mexerica consulta a configuração do mesmo projeto, sem cache, antes de abrir o link e novamente antes da leitura da conta. Uma resposta ausente, inválida ou desabilitada impede a leitura. O Mexerica não usa nem armazena campos de autenticação: guarda apenas as referências da conexão após verificar que ela está ativa e pertence ao titular, ao serviço e à configuração esperados.

## Estado padrão e preparo

O recurso vem desligado. Em ambientes em que o catálogo e o retorno HTTPS já estão configurados, o operador pode indicar o ID de uma configuração `API_KEY` existente e habilitada para cada serviço, em `MEXERICA_COMPOSIO_POSTHOG_AUTH_CONFIG_ID` ou `MEXERICA_COMPOSIO_BRAVE_SEARCH_AUTH_CONFIG_ID`. Não coloque a chave do usuário nessas variáveis. A configuração precisa usar a chave fornecida pelo titular no Connect Link, sem credencial compartilhada. Para PostHog, a chave deve ser pessoal, com acesso de leitura mínimo e na região do projeto; uma chave de ingestão não serve. Nenhuma configuração é criada pelo Mexerica.

A chave de projeto do servidor precisa permitir ler `/org/project/config`, sem permissão de alterar configurações. O Composio não oferece uma leitura atômica que condicione o GET da conta ao mascaramento: mantenha o mascaramento ligado enquanto o fluxo estiver disponível e drene-o antes de alterar a configuração no fornecedor.

Se o início da conexão tiver resultado incerto, o servidor não repete a criação. Ele guarda uma referência aleatória da tentativa, lista contas com mascaramento ativo e revoga apenas a conta que corresponde à referência, ao serviço, à configuração e ao titular. Antes de revogar uma tentativa, verifica novamente a titularidade e preserva contas que já foram adotadas. Uma busca sem correspondência não comprova ausência: a tentativa fica reservada para nova verificação. Uma tentativa antiga sem referência requer conciliação pelo operador; não desvincule uma conta só por pertencer ao mesmo titular.

Esta etapa permite cadastrar e revogar a conexão, **não** usá-la em bots. O servidor bloqueia execução para essas contas mesmo com uma política de todas as ações. PostHog ainda precisa do vínculo de projeto; Brave Search, do conjunto de operações permitidas.

## Contrato

O servidor anuncia `composioHostedPersonalKey` como lista de serviços preparados localmente em `GET /composio-catalog/capabilities`. A presença é necessária para oferecer o fluxo, não garante que a configuração remota esteja válida. `POST /start-personal-key` na rota de conexões da equipe recebe somente `toolkit` e, opcionalmente, `reconnect`, com sessão do titular. O retorno e a conclusão usam o contrato já existente.

Um cliente novo não oferece o fluxo se a capacidade estiver ausente (servidor antigo ou configuração desligada); o `/start` existente não abre conexões por chave. Clientes antigos mantêm os fluxos anteriores dos demais serviços. Pendências por chave usam um campo de conclusão que a versão antiga não pode adotar.

Não sirva esse catálogo ao mesmo tempo com uma versão que ainda aceite despacho genérico dessas contas. Antes de reverter para ela, desabilite novos inícios, drene as requisições, confirme a revogação das pendências e das contas já criadas no Composio e só então roteie tráfego para a versão antiga. Essa versão não conhece o bloqueio de despacho novo.
