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

Segundo a skill oficial (§7), a listagem pode trazer prévias, como nomes de listas. Por isso `trello-boards.ts` remonta a resposta só com `id`, `name`, `url`, `closed` e a paginação. O resto é descartado.

A resposta inteira é recusada quando:

- não há exatamente uma coleção, ou algum item dela não é um quadro com identificador no formato oficial;
- falta a paginação documentada (`pageInfo` ou `hasMore`/`nextCursor`);
- em `list_by_workspace`, algum quadro é de outra área.

A Atlassian não publica o nome do campo que guarda os quadros nem um exemplo de resposta. Se o formato real for outro, a lista não funciona até alguém ajustar o código; nenhum conteúdo passa.

## Áreas e renovação

- **Áreas:** o suporte diz que só as áreas marcadas ficam acessíveis. O login não nos informa quais foram, então em `list` não temos como conferir. Uma [cópia pública da descrição da ferramenta](https://docs.scalekit.com/agentkit/connectors/trellomcp/) diz que `list` cobre "all workspaces".
- **Renovação:** o servidor anuncia `refresh_token`, mas não achei prazo documentado para este serviço. Se a renovação falhar de vez, a pessoa entra de novo.

## Endereço de retorno

- `127.0.0.1` e `localhost` estão na [lista de domínios aceitos](https://support.atlassian.com/security-and-access-policies/docs/available-atlassian-rovo-mcp-server-domains/). Um [relato de 24/12/2026](https://github.com/atlassian/atlassian-mcp-server/issues/246), com outro app no mesmo servidor de login, diz que a troca do código recusa `127.0.0.1`.
- O domínio do Mexerica não está nessa lista. Numa organização administrada, o administrador precisa adicioná-lo.

## Convivência com a conexão atual

A conexão do Trello pelos Mexerica Plugins não muda e nenhuma conta migra. O servidor só oferece esta quando `trello` está em `MEXERICA_OFFICIAL_MCP_PROVIDERS`; até lá ela não vai para a lista, e nenhum app mostra um segundo cartão. App antigo ignora o serviço; app novo com servidor antigo não o recebe.

## O que só um login real confirma

1. A Atlassian aceita registrar o Mexerica e o endereço de retorno do nosso servidor. O administrador de uma organização pode bloquear o domínio.
2. As duas permissões bastam para listar quadros. A Atlassian não documenta qual permissão cada ação exige.
3. A resposta do login não traz permissão além da pedida; se trouxer, o login é recusado.
4. A lista traz só quadros das áreas marcadas.
5. O formato real da resposta é um dos que `trello-boards.ts` conhece.
6. A renovação funciona e mantém as mesmas áreas; a revogação encerra o acesso.

## Manutenção

Quando a Atlassian mudar o README, a skill `trello-use` ou a página de suporte, confira as ações e as permissões. `trello.test.ts` guarda os metadados publicados: se um endereço mudar, o login para com aviso até alguém revisar `providers-trello.ts`.
