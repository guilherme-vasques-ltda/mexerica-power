# Consentimento para consultar o andamento de um plano

Ligado para todos. No chat privado com o Bot, o cartão de `plugin_status` de um
plano confirmado oferece "só desta vez" ou "7 dias". No Desktop, o cartão mostra a
escolha e as configurações do Bot listam e revogam o que está valendo. O Android faz
o mesmo no trabalho do Bot e nos detalhes dele. iOS e CLI ignoram o campo novo e
mostram o cartão avulso; a CLI avisa que os 7 dias se escolhem no app. Um app novo com servidor
antigo não recebe a oferta e também fica no avulso.

## Caminho de uma chamada

1. `permission.ts` entra no gancho `reads` da ponte de permissão, depois das
   recusas e do "sempre perguntar". Voz e leitura externa no turno retiram o gancho.
   Só vale a chamada principal do Claude Code, com `planId` e, no máximo, `label`.
2. `live.ts` reconhece o turno por `activeAudience`: mensagem da própria pessoa,
   no app, no chat privado. Automação, delegação e turno de retorno ficam fora.
3. Com regra válida, a ponte **reserva** um uso para o número daquela chamada, por
   60 segundos, e só então libera. Sem regra, abre o cartão. O prazo de sete dias
   só nasce de um clique assinado do app, com o prazo dentro da assinatura.
4. `execution.ts` lê o número em `params._meta["claudecode/toolUseId"]`, consome a
   reserva numa gravação condicional e entrega só estado e progresso.

Uma chamada com número e sem reserva segue a aprovação avulsa, como antes. Uma
chamada **sem** número enquanto há reserva no turno não lê e encerra a regra. O
número não é segredo: quem tiver o token do turno e o número obtém, no máximo,
aquela mesma leitura, uma vez. O token do turno já permitia chamar a ferramenta
diretamente; esta mudança não abre nem fecha esse caminho.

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
são excluídos com o Bot, a equipe ou a conta.

## Verificação local

No backend: `bun test --no-env-file src/mexerica/plan-status-approval/ src/mexerica/team-data/registry.test.ts`.
O teste Mongo requer `TEST_MONGODB_URI` de uma instância local descartável,
sem credenciais; sem essa configuração, ele é pulado.

No Desktop: `node --test src/mexerica/plan-status-approval/contract.test.ts`
e `bun test src/components/channels/BotChatToolApproval.test.tsx`.
Para a prévia, na pasta `apps/desktop`:
`node_modules/.bin/vite --config src/mexerica/plan-status-approval/fixture/vite.config.mjs`.
Use `?avulso` para comparar com o cartão sem suporte a prazo e `?claro` para o tema claro.
