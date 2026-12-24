# Trello pelo MCP oficial (MEP-1957)

Primeiro fluxo: listar os quadros das áreas de trabalho que a pessoa autorizar. Fontes lidas em 24/12/2026.
**Nenhum login real foi feito.** O que está aqui vem de documentação, metadados públicos e testes com dados fictícios.

## Contrato

| Item                | Valor                                                                          | Fonte                                                                                                                                                                                     |
| :------------------ | :----------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Servidor            | `https://mcp.trello.com/v1`                                                    | [Suporte da Atlassian](https://support.atlassian.com/trello/docs/connect-trello-to-ai-assistants-with-trello-mcp/), [repositório oficial](https://github.com/atlassian/trello-mcp-server) |
| Login               | OAuth com PKCE S256, cliente público, registro dinâmico, renovação e revogação | Metadados de `mcp.trello.com` e `auth.atlassian.com`                                                                                                                                      |
| Permissões pedidas  | `read:board:trello` e `offline_access`                                         | Lista publicada nos metadados                                                                                                                                                             |
| Ferramenta liberada | `trelloReadBoard`, só com `action` igual a `list` ou `list_by_workspace`       | [Skill oficial trello-use](https://github.com/atlassian/trello-mcp-server/blob/main/skills/trello-use/SKILL.md)                                                                           |
| Área                | A pessoa escolhe na tela da Atlassian                                          | Suporte da Atlassian                                                                                                                                                                      |

O README oficial fala em uma área por conexão; a página de suporte já permite várias. O Mexerica não força uma só: vale o que a pessoa marcar.

Escrita, busca, membros, Inbox, Planner, listas, cartões e a abertura de um quadro são recusados no servidor. Ferramenta ou ação desconhecida também.

A recusa vale para o pedido, não para o conteúdo da resposta: segundo a skill oficial (§7), a listagem de quadros pode trazer uma prévia de campos aninhados, como nomes de listas.

## Convivência com a conexão atual

A conexão do Trello pelos Mexerica Plugins não muda e nenhuma conta migra. O servidor só oferece esta quando `trello` está em `MEXERICA_OFFICIAL_MCP_PROVIDERS`; até lá ela não vai para a lista, e nenhum app mostra um segundo cartão. App antigo ignora o serviço; app novo com servidor antigo não o recebe.

## O que só um login real confirma

1. A Atlassian aceita registrar o Mexerica e o endereço de retorno do nosso servidor. O administrador de uma organização pode bloquear o domínio.
2. As duas permissões bastam para listar quadros. A Atlassian não documenta qual permissão cada ação exige.
3. A resposta do login não traz permissão além da pedida; se trouxer, o login é recusado.
4. A lista traz só quadros das áreas marcadas.
5. Quais prévias vêm na resposta. Se vier mais do que nomes de listas, a resposta precisa ser reduzida aos campos do quadro antes da ativação.

## Manutenção

Quando a Atlassian mudar o README, a skill `trello-use` ou a página de suporte, confira as ações e as permissões. `trello.test.ts` guarda os metadados publicados: se um endereço mudar, o login para com aviso até alguém revisar `providers-trello.ts`.
