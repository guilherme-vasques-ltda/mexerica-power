<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Plugins nativos: Paradev e T3 Code

Implementação em `mcp.ts`: exports `paradev` e `t3`, ambos `Adapter`.
As factories `createParadevAdapter` e `createT3Adapter` aceitam transporte simulado
para testes. MCP é detalhe interno do backend: nenhuma ferramenta MCP genérica,
conector, modelo, comando de shell ou código remoto é exposto ao assistente.

## Configuração exata

### Paradev

- `provider`: `paradev`.
- `project`: ID do projeto no host; com `host: cloud`, ID do ambiente cloud.
- `host`: ID da máquina registrada, obtido de `hosts_list`, ou literalmente `cloud`.
- `agent`: preset de agente ou ID da configuração do host; cloud aceita somente `claude` ou `codex`.
- `branch`: opcional, referência base do novo workspace (`baseBranch`).
- Credencial separada: API key `sk_live_…`, criada em Settings → API Keys. Enviada
  exclusivamente em `Authorization: Bearer …`; nunca em URL, logs ou confirmação.
- Endpoint fixo: `https://api.paradev.com/mcp`. Não configurar `endpoint`.

`verify` consulta `projects_list` no host ou `environments_list` no cloud e exige
que o ID esteja acessível. Não cria workspace. A API key possui acesso à
organização, portanto deve ficar no armazenamento seguro da integração.

`launch` chama uma única vez `workspaces_create`, com um agente e o prompt como
texto. Captura o workspace e, no host, a sessão retornada. Falha de lançamento
do agente depois da criação preserva o workspace e retorna `failed`.

`status` consulta `workspaces_get`; sessões conhecidas usam `agents_wait`, limitado
a um segundo. Resultado textual usa `agents_read` somente para agentes de terminal.
Sessões de chat e cloud sem sessão conhecida não retornam transcript nesta versão.
Estado da máquina (`awake`) não prova conclusão do agente: estado ausente vira
`unknown`. O ID da sessão em `Remote.runId` tem prefixo `terminal:` ou `chat:`.

Não há `followUp` ou `stop` no adaptador Paradev: `terminals_send` poderia escrever
em um shell quando o agente terminou; fechar terminal não equivale a uma parada
segura do agente. Arquivamento, exclusão e alteração do workspace não são chamados.
Workspaces cloud podem continuar consumindo recursos até serem geridos no Paradev.

### T3 Code

- `provider`: `t3`.
- `project`: ID explícito do projeto no ambiente T3.
- `endpoint`: URL MCP copiada de Settings → Sharing & access → MCP URL.
  Aceita exclusivamente `https://<um-label>.t3coderelay.com/mcp`.
- `branch`: opcional, referência base do novo worktree (`workspaceStrategy.baseRef`).
- Credencial separada: Bearer válido, inclusive access token previamente obtido
  pelo OAuth. O adaptador não inicia login nem renova tokens.
- Omitir `agent`, `host`, `captain`, `organization` e `acuLimit`. O T3 usa o agente,
  modelo e permissões definidos no projeto; não aceita um preset isolado no lugar
  do objeto oficial `modelSelection`.

OAuth pertence à camada de configuração. O fluxo oficial não exige client ID ou
secret fornecidos pelo usuário. A autorização determina leitura ou execução;
login válido não garante permissão de escrita. A documentação informa validade de
30 dias da conexão e revogação em Sharing & access. Cloud precisa de T3 Connect.
Endpoints localhost, HTTP, Tailscale e domínios próprios não são aceitos por este
adaptador, mesmo quando suportados pelo T3, para manter uma lista de hosts confiável.

`verify` lê o projeto via `t3_project_read`. `launch` cria um worktree e uma thread
com `t3_thread_launch`. `followUp` usa `t3_thread_send` em modo `queue` para uma nova
execução. Ambos recebem `clientRequestId`. Sem o novo número, o envio fica incerto.
`status` usa `t3_thread_read` para ver até 20 execuções e 20 itens. A fila remota continua
sendo acompanhada sem novo envio. O resultado autorizado só inclui mensagens da mesma execução.
O link de revisão é validado para o projeto e precisa corresponder à execução concluída.
`stop` usa `t3_thread_interrupt` para a execução conhecida, sem parar a conversa inteira
ou cancelar descendentes. Uma solicitação de interrupção ainda não concluída
retorna `unknown` até nova consulta. Não usa ferramentas restritas a agentes internos
como `delegate_task` ou `create_threads`.

## Transporte e falhas

- HTTPS, TLS padrão e domínio verificado; sem redirecionamentos.
- DNS resolvido antes de cada POST, todos os IPs classificados e conexão fixada
  ao IP aprovado por `pinnedRequest`. Rejeita rede privada mesmo com o override
  global BYOS ativado. DNS lento não permite conexão após expiração.
- Até 20 segundos por requisição, incluindo leitura do corpo; máximo de 1 MiB.
- Inicialização MCP, notificação `initialized`, sessão e versão negociada;
  respostas JSON ou SSE. Sem reconexão automática ou repetição de mutações.
- Schemas Zod validam campos consumidos. IDs, referências e configuração são
  validados antes do uso. Links arbitrários recebidos não são devolvidos.
- Erros remotos nunca são apresentados diretamente. Resumos limitados a 12 mil
  caracteres removem a credencial utilizada e padrões Bearer/API key.
- HTTP 400/401/403/404 permite `Rejected`. Após envio, timeout, 429/5xx, resposta
  malformada ou erro de ferramenta resultam em `unknown`; o chamador deve persistir
  essa ambiguidade e **não reenviar automaticamente**. `requestId` no retorno sem ID
  confirmado é correlação local, não prova de criação remota.
- Testes usam apenas transporte simulado e credenciais fictícias; nenhuma conta real.

## Fontes oficiais verificadas

- [Paradev MCP: endpoint, API key e catálogo](https://docs.paradev.com/mcp-server)
- [Schema e execução de workspaces_create](https://github.com/ParadevAI/Paradev/blob/main/packages/tools/src/operations/workspaces/create.ts)
- [projects_list](https://github.com/ParadevAI/Paradev/blob/main/packages/tools/src/operations/projects/list.ts)
- [environments_list](https://github.com/ParadevAI/Paradev/blob/main/packages/tools/src/operations/environments/list.ts)
- [agents_wait](https://github.com/ParadevAI/Paradev/blob/main/packages/tools/src/operations/agents/wait.ts)
- [agents_read](https://github.com/ParadevAI/Paradev/blob/main/packages/tools/src/operations/agents/read.ts)
- [Envelope MCP do Paradev](https://github.com/ParadevAI/Paradev/blob/main/packages/mcp/src/define-tool.ts)
- [T3: outside agents, autenticação e limitações](https://t3.codes/docs/outside-agents)
- [T3 Connect e acesso remoto](https://t3.codes/docs/remote-access)
- [T3: launch e leitura de projeto](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/project/tools.ts)
- [T3: schemas de mensagens, leitura e interrupção](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestratorMcp.ts)
- [T3: ferramentas de orquestração](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/orchestrator/tools.ts)
- [T3: construção do hostname gerenciado](https://github.com/pingdotgg/t3code/blob/main/infra/relay/src/deploymentConfig.ts)
- [Uso de t3coderelay.com confirmado no repositório oficial](https://github.com/pingdotgg/t3code/issues/26840)
