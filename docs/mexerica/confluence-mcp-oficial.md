# Confluence pelo MCP oficial (MEP-1961)

Primeiro fluxo: ler uma página que a pessoa indica pelo link. Fontes lidas em 24/12/2026.
**Nenhum login real foi feito.** O que está aqui vem de documentação, metadados públicos e testes com dados fictícios.

## Contrato

| Item                | Valor                                                                          | Fonte                                                                                                                                   |
| :------------------ | :----------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| Servidor            | `https://mcp.atlassian.com/v2/mcp`                                             | [Guia da Atlassian](https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/) |
| Login               | OAuth com PKCE S256, cliente público, registro dinâmico, renovação e revogação | Metadados de `mcp.atlassian.com` e `auth.atlassian.com`                                                                                 |
| Permissões pedidas  | `read:confluence:agent-interface` e `offline_access`                           | [Ferramentas](https://support.atlassian.com/atlassian-ai-gateway/docs/supported-tools/) e metadados                                     |
| Ferramenta          | `getConfluenceContent`                                                         | Mesma página, grupo `read_confluence`                                                                                                   |
| Argumentos enviados | `cloudId` (endereço do site), `contentId`, `detail: full`, `content_format`    | [Skills oficiais](https://github.com/atlassian/atlassian-mcp-server/tree/main/skills)                                                   |
| Site                | A pessoa marca na tela da Atlassian                                            | Guia da Atlassian                                                                                                                       |

A Atlassian deixa escolher o site, não o espaço. Por isso o limite de espaço e página é nosso:

1. O Bot só pode passar um link completo, que já diz site, espaço e página.
2. A própria pessoa precisa ter digitado esse link no app, logada. O servidor confere isso no registro da resposta em andamento, não no remetente escrito na mensagem: vale o link que ela mandou no chat individual com o Bot, na mensagem que ele está respondendo ou em uma anterior. Conversa de trabalho não abre página, porque pode ser compartilhada a qualquer momento, com o que já foi lido. Também não abre se outra pessoa puder ler o que o Bot diz em qualquer chat, já que ele guarda uma sessão só para todos: vale a regra dos Mexerica Plugins (`botAudience`), conferida antes da leitura e antes da entrega. O acesso do próprio Bot também precisa ser particular: Bot criado de um Trabalho que tinha sido compartilhado não abre página. Conta salva sem a permissão de leitura do Confluence, ou com qualquer outra a mais, não lê nada até ser conectada de novo. Antes de ler, o servidor marca o Bot (`markBots`); daí em diante, ele recusa pessoas novas, acesso da equipe, grupos e canais externos com esse Bot. Link vindo de cliente MCP externo, Bot, convidado, chave da CLI, resposta de cartão ou de dentro de uma página não vale. A marca vale para o Bot e para o chat onde a página foi lida (`page-rooms.ts`): a cópia da conversa nasce com a mesma marca e não entra em conversa que outras pessoas leem; outro Bot só entra nesse chat se for da mesma dona e estiver só com ela, e passa a seguir a regra; o Trabalho auxiliar aberto a partir dessa conversa e o Bot que ela criar já nascem com a marca, e esse Bot não nasce público; nenhum outro Bot lê esse histórico, nem pela lista de conversas, pela busca, pelas memórias ou pelo registro de atividade, nem manda trabalho a esse Bot. Exceção nas memórias: a que a própria dona escolher para a lembrança automática. A cópia é reconhecida pelo identificador das mensagens. Texto copiado à mão fica fora dessa regra.
3. O servidor monta o pedido do zero. Nada do que o Bot escreve segue para a Atlassian.
4. O pedido vai para o site do link, e a resposta só é entregue se o número for o da página pedida, que é único no site, e se o tipo for página ou live doc; post de blog, comentário, banco de dados e outros tipos são descartados. O espaço é conferido entre o link que o Bot passou e o que a pessoa digitou. A resposta da Atlassian não traz o endereço da página nem a chave do espaço, só o número dele; por isso, página que mudou de espaço continua abrindo pelo link antigo, como no navegador. Se um dia a resposta trouxer o endereço e ele não bater com o link, ela é descartada.

A mesma permissão cobre outras leituras do Confluence, como comentários e lista de espaços. Elas são recusadas aqui, assim como busca, Jira, Trello, escrita e os executores `executeRead`, `executeWrite` e `executeDestructive`.

**Gasto:** só as ferramentas marcadas como Enriched usam créditos Rovo, e `getConfluenceContent` não é uma delas. `ai_summary` nunca é pedido.

## Convivência

A conexão do Confluence pelos Mexerica Plugins, o Jira e o Trello não mudam, e nenhuma conta migra. Cada login tem registro, permissão e revogação próprios. O serviço vem ligado por padrão onde os conectores oficiais têm chave e endereço público. Para desligar só ele, escreva em `MEXERICA_OFFICIAL_MCP_PROVIDERS` os serviços que ficam, sem `confluence`; `MEXERICA_OFFICIAL_MCP=false` desliga todos. Enquanto ele é oferecido, o app mostra um cartão só e só mostra a conexão do Confluence pelos Mexerica Plugins a quem já tem conta lá; essas contas continuam. App antigo ignora o serviço; app novo com servidor antigo não o recebe.

## O que um login real mostrou

Conferido em 25/12/2026, com conta de teste e páginas inventadas:

1. A Atlassian aceita registrar o Mexerica e o endereço de retorno do nosso servidor. O administrador de cada organização precisa liberar o domínio, e há um [relato aberto](https://github.com/atlassian/atlassian-mcp-server/issues/254) de domínio liberado que continuou bloqueado.
2. A resposta do login trouxe só as duas permissões pedidas. Se trouxer outra, o login é recusado.
3. A resposta traz `id`, `title` e `body.value` dentro de `data`, sem `externalUrl`. A Atlassian não publica esse formato. Se faltar um desses campos, a leitura é recusada.
4. `cloudId` aceita o endereço do site, como diz a descrição pública da ferramenta.

## Manutenção

Quando a Atlassian mudar a página de ferramentas ou o [changelog](https://developer.atlassian.com/cloud/rovo-mcp/changelog/), confira a ferramenta, a permissão e se ela segue fora das Enriched. `confluence.test.ts` guarda os metadados publicados: se um endereço mudar, o login para até alguém revisar `providers-confluence.ts`.
