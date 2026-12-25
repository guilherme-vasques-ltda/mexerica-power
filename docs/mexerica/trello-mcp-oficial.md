# Trello pelo MCP oficial (MEP-1957)

Ler e escrever no Trello pelo servidor oficial da Atlassian. Fontes lidas em 24 e 25/12/2026.
**Nenhum login real foi feito.** O que está aqui vem de documentação, metadados públicos e testes com dados fictícios.

## Contrato

- **Servidor:** `https://mcp.trello.com/v1` ([suporte da Atlassian](https://support.atlassian.com/trello/docs/connect-trello-to-ai-assistants-with-trello-mcp/), [repositório oficial](https://github.com/atlassian/trello-mcp-server)).
- **Login:** OAuth com PKCE S256, cliente público, registro dinâmico, renovação e revogação, segundo os metadados de `mcp.trello.com` e `auth.atlassian.com`.
- **Permissões pedidas:** todas as que o servidor publica. Se a pessoa conceder menos, vale o que ela concedeu; permissão que não pedimos recusa o login.
- **Áreas:** a pessoa escolhe na tela da Atlassian. O README oficial fala em uma área por conexão; o suporte já permite várias. O login não nos informa quais foram marcadas.

## Ferramentas

`providers-trello.ts` lista cada uma. O que não está na lista é recusado no servidor, mesmo que a Atlassian a marque como leitura.

- **Leitura:** `trelloReadBoard`, `trelloReadCard`, `trelloReadChecklist`, `trelloReadInbox`, `trelloReadList`, `trelloReadMember`, `trelloReadPlanner`, `trelloReadWorkspace`, `trelloSearch`.
- **Escrita:** `trelloWriteBoard`, `trelloWriteCard`, `trelloWriteChecklist`, `trelloWriteInbox`, `trelloWriteList`, `trelloWritePlanner`.

As ações de cada ferramenta foram conferidas numa [cópia pública das descrições](https://docs.scalekit.com/agentkit/connectors/trellomcp/). Nenhuma apaga de vez; há arquivar.

## Confirmação

Não há camada nova. A chamada passa pelo mesmo pedido de aprovação de qualquer conector: com Acesso total na conversa, ela roda sem perguntar; em turno automático sem ninguém para aprovar, é recusada, salvo o que o dono liberou na automação. Quando existe uma escolha salva para o Bot nesta conexão, a escrita exige `create` e `edit`.

## Endereço de retorno

- `127.0.0.1` e `localhost` estão na [lista de domínios aceitos](https://support.atlassian.com/security-and-access-policies/docs/available-atlassian-rovo-mcp-server-domains/). Um [relato de 24/12/2026](https://github.com/atlassian/atlassian-mcp-server/issues/246), com outro app no mesmo servidor de login, diz que a troca do código recusa `127.0.0.1`.
- O domínio do Mexerica não está nessa lista. Numa organização administrada, o administrador precisa adicioná-lo.

## Convivência com a conexão atual

Nenhuma conta dos Mexerica Plugins migra, e as já conectadas continuam funcionando. O Trello oficial vem ligado por padrão e, enquanto o servidor o oferece, o cartão dele toma o lugar do outro para novas conexões. Para voltar ao cartão antigo, preencha `MEXERICA_OFFICIAL_MCP_PROVIDERS` com os serviços que ficam, sem `trello`. App antigo ignora o serviço; app novo com servidor antigo não o recebe.

## O que só um login real confirma

1. A Atlassian aceita registrar o Mexerica e o endereço de retorno do nosso servidor.
2. As permissões pedidas bastam para cada ação. A Atlassian não documenta qual cada uma exige.
3. A resposta do login não traz permissão além das pedidas.
4. Só as áreas marcadas ficam acessíveis, antes e depois de renovar.
5. A renovação funciona e a revogação encerra o acesso. Não achei prazo documentado para a renovação.

## Manutenção

Quando a Atlassian mudar o README, a skill `trello-use` ou a página de suporte, confira as ferramentas e as permissões. `trello.test.ts` guarda os metadados publicados: se um endereço mudar, o login para com aviso até alguém revisar `providers-trello.ts`.
