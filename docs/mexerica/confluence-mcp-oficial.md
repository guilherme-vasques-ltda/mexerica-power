# Confluence pelo MCP oficial (MEP-1961)

O Bot busca, lê, cria e edita no Confluence Cloud da própria pessoa. Fontes lidas em 25/12/2026.
O login e a leitura de uma página foram provados com uma conta de teste. **Busca, escrita e os cartões de confirmação ainda não rodaram contra a Atlassian real**, só em testes com dados fictícios.

## Contrato

| Item               | Valor                                                                          | Fonte                                                                                                                                   |
| :----------------- | :----------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| Servidor           | `https://mcp.atlassian.com/v2/mcp`, chamado com `?tools=all`                   | [Guia da Atlassian](https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/) |
| Login              | OAuth com PKCE S256, cliente público, registro dinâmico, renovação e revogação | Metadados de `mcp.atlassian.com` e `auth.atlassian.com`                                                                                 |
| Permissões pedidas | `read`, `search` e `write:confluence:agent-interface`, mais `offline_access`   | [Ferramentas](https://support.atlassian.com/atlassian-ai-gateway/docs/supported-tools/) e metadados                                     |
| Ferramentas        | As de Confluence dessa página, listadas em `providers-confluence.ts`           | Mesma página                                                                                                                            |
| Site               | A pessoa marca na tela da Atlassian                                            | Guia da Atlassian                                                                                                                       |

## Regras

1. Só passam as ferramentas listadas em `readTools` e `writeTools`. Jira, Trello, ferramenta nova e os executores `executeRead`, `executeWrite` e `executeDestructive` são recusados, e a lista de ferramentas que o Bot recebe já vem sem eles.
2. Criar e editar seguem a aprovação da conversa, como nos outros conectores; com Acesso total, rodam sem perguntar.
3. `confluence.ts` abre um cartão na conversa, mesmo com Acesso total, para link público, permissões do conteúdo e as ferramentas que gastam créditos (infográfico e Maui app). O cartão mostra o pedido inteiro; pedido grande demais para ele, ou num lote, é recusado. Sem resposta em 45 segundos, nada é enviado.
4. Conta conectada quando o conector só lia continua lendo. Para buscar ou escrever, a pessoa desconecta e conecta de novo.
5. A conta só funciona nos turnos da própria dona. O que o Bot leu pode aparecer nos grupos em que ele está, e o cartão do conector avisa.

## Convivência

A conexão do Confluence pelos Mexerica Plugins, o Jira e o Trello não mudam, e nenhuma conta migra. Cada login tem registro, permissão e revogação próprios. O serviço vem ligado por padrão onde os conectores oficiais têm chave e endereço público. Para desligar só ele, escreva em `MEXERICA_OFFICIAL_MCP_PROVIDERS` os serviços que ficam, sem `confluence`; `MEXERICA_OFFICIAL_MCP=false` desliga todos. Enquanto ele é oferecido, o app mostra um cartão só e só mostra a conexão do Confluence pelos Mexerica Plugins a quem já tem conta lá; essas contas continuam. App antigo ignora o serviço; app novo com servidor antigo não o recebe.

## O que um login real mostrou

Conferido em 25/12/2026, com conta de teste e páginas inventadas:

1. A Atlassian aceita registrar o Mexerica e o endereço de retorno do nosso servidor. O administrador de cada organização precisa liberar o domínio, e há um [relato aberto](https://github.com/atlassian/atlassian-mcp-server/issues/254) de domínio liberado que continuou bloqueado.
2. A resposta do login trouxe só as permissões pedidas, que eram leitura e `offline_access`. Se trouxer outra, o login é recusado.
3. A resposta traz `id`, `title` e `body.value` dentro de `data`, sem `externalUrl`. A Atlassian não publica esse formato.
4. `cloudId` aceita o endereço do site, como diz a descrição pública da ferramenta.

## Manutenção

Quando a Atlassian mudar a página de ferramentas ou o [changelog](https://developer.atlassian.com/cloud/rovo-mcp/changelog/), confira as ferramentas, a permissão de cada uma e quais gastam créditos (Enriched): essas entram na lista de confirmação de `confluence.ts`. `confluence.test.ts` guarda os metadados publicados: se um endereço mudar, o login para até alguém revisar `providers-confluence.ts`.
