# Consentimento para consultar o andamento de um plano

O adaptador está desligado por padrão e não está ligado ao runtime. A API e os
cartões existentes continuam avulsos. Não há rota de leitura ou gerenciamento
nova, opção anunciada pelo servidor nem alteração em clientes antigos.

Os testes do adaptador exercitam chamada, relógio, clique e banco simulados.
Um teste separado verifica índices e transições em MongoDB local descartável.
A prévia Desktop, em `apps/desktop/src/mexerica/plan-status-approval/fixture`,
usa os componentes reais com dados fictícios. iOS e Android continuam usando
as suas superfícies de aprovação avulsa e Ferramentas do Bot.

## Fronteira para uma futura ligação

`pluginPlanStatusApproval` é o ponto de composição com a persistência e as
conexões reais. Não é uma rota nem aceita o objeto de prova de um cliente ou
modelo. Só seria seguro chamá-lo depois de o adaptador confirmar **a mesma
invocação** no pedido de `allow_once` e no leitor local de `plugin_status`. O
token de toda a execução, o ID informado nos argumentos MCP e o ID do plano
não comprovam essa correspondência.

A futura ligação tem de usar as checagens de `ownerReadTurn`, do clique
autenticado e das restrições existentes, fornecendo a versão atual de
responsabilidade, não apenas a identidade. Um retorno da pessoa anterior não
pode restaurar a mesma versão. O ponto de entrada deve manter as recusas
existentes, não registrar o piloto para voz, acesso total, terminal,
automações, subagentes, delegações ou chamadas de origem ambígua, e não
aceitar um prazo vindo de clientes sem suporte. Sem essas garantias, o
adaptador não pode ser montado. O caminho de leitura externa e a política de
automação não participam.

O `read` revalida o plano e a conexão antes de iniciar, aceita apenas o
`planId` vinculado pelo servidor e devolve só estado e progresso das etapas.
Uma regra guarda o escopo exato, incluindo versões do responsável, política,
conexão e permissão do Bot. Só um plano já confirmado pode ter prazo; a
regra é vinculada à sua estrutura confirmada, não à revisão mutável de
progresso. Cada leitura ainda exige que o instantâneo e a revisão observada
sejam atuais antes de entregar o resultado. Para cada uso autorizado o único
resultado de permissão possível é `allow_once`. A lista só é consultável pelo
responsável e não exibe regras cuja autoridade ou escopo não são mais atuais.

## Persistência e tempo

O recibo da espera e a concessão são o mesmo documento. Negar, cancelar,
aprovar, iniciar, liberar e revogar comparam a revisão do documento. A
revogação e o início disputam a mesma transição; uma revogação entre início e
conclusão também impede a entrega. Índices únicos protegem a espera, a regra
ativa de um escopo e o uso em documentos diferentes. Após o vencimento ou
128 usos, uma nova confirmação por sete dias pode ocupar a vaga, sem apagar
o histórico que impede repetição de uma chamada. O limite de usos não limita
a lista de autorizações de planos distintos.

Uma espera dura até dois minutos e sete dias são 168 horas desde a aprovação.
O prazo é avaliado no uso, inclusive antes da entrega, sem depender do TTL.
Uma falha de auditoria não entrega progresso. O registro guarda identificadores,
versões, instantes e decisões, sem argumentos livres ou texto do plano. Os
recibos expiram em até quinze dias, não são exportados para outra instalação e
são excluídos com a equipe ou a conta.

## Verificação local

No backend: `bun test --no-env-file src/mexerica/plan-status-approval/ src/mexerica/team-data/registry.test.ts`.
O teste Mongo requer `TEST_MONGODB_URI` de uma instância local descartável,
sem credenciais; sem essa configuração, ele é pulado.

No Desktop: `node --test src/mexerica/plan-status-approval/contract.test.ts`
e `bun test src/components/channels/BotChatToolApproval.test.tsx`.
Para a prévia, na pasta `apps/desktop`:
`node_modules/.bin/vite --config src/mexerica/plan-status-approval/fixture/vite.config.mjs`.
Use `?avulso` para comparar com o cartão sem suporte a prazo.
