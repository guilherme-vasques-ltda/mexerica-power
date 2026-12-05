# Chave própria e pedido de preparo no catálogo

Esta etapa estende o [fluxo de chave pessoal](composio-personal-key.md) aos demais serviços do catálogo do Mexerica Plugins que pedem a chave da própria pessoa (`personal_key`) e registra pedidos de preparo para os serviços que ainda não estão prontos (`needs_setup`). PostHog, Brave Search, Sentry e PostHog MCP mantêm o fluxo e o despacho restrito que já tinham; nada muda para eles.

## Flag

`MEXERICA_COMPOSIO_GENERIC_KEYS` vem **desligada**. Sem ela, o servidor não anuncia o recurso, as rotas de pedido respondem 404 (`composio_setup_requests_disabled`), nenhuma conexão por chave é concluída nem usada, e o app não mostra nada novo. Ela só tem efeito junto com o catálogo e as conexões do catálogo ligados.

## Fluxo da chave

1. A pessoa escolhe um serviço `personal_key` e toca em Conectar. O servidor usa **uma** configuração de autenticação por serviço (coleção `mexerica_composio_generic_key_configs`), criada na primeira vez. Se duas criações disputarem, a perdedora usa a vencedora e registra o id da sua cópia órfã (`composio.generic_key.orphan_config`). O servidor nunca apaga configuração sozinho.
2. A chave é digitada somente na página HTTPS do Mexerica Plugins. O servidor e o app nunca a recebem.
3. Antes de ler a conta, o servidor exige que o projeto mascare chaves e confere que a configuração da conta ainda é a armazenada. Ao concluir, recusa se a flag foi desligada ou se a configuração mudou. A conexão é gravada com `genericKey` e com o status próprio `active_key`, que versões anteriores não leem como ativo; a lista a devolve como `active` com `key: true`, para o app reconectar pelo mesmo fluxo. Uma tentativa iniciada pela primeira versão do fluxo (sem `genericKey`) é recusada.
4. Para usar a conta, o servidor repete essas conferências e esconde do bot qualquer texto de erro vindo do serviço.

## Limpeza manual de configurações

Duas situações deixam uma configuração de autenticação sem uso no fornecedor: a perdedora de uma disputa (`composio.generic_key.orphan_config`) e uma resposta de criação que não confere (`composio.generic_key.unexpected_auth_config`). O log traz o serviço e o id. Confira no painel do fornecedor que a configuração não é a armazenada em `mexerica_composio_generic_key_configs` nem tem contas conectadas, e só então apague à mão.

## Serviços só com token

O fluxo de chave própria sempre pede o esquema `API_KEY`. Com a flag ligada, o catálogo só anuncia como `personal_key` (conectável) o serviço cujo esquema inclui `API_KEY`; o que oferece só `BEARER_TOKEN` é anunciado como `needs_setup` (o app oferece "Pedir preparo") e a rota de início recusa com 409 `composio_service_needs_setup`. Com a flag desligada nada muda. Os serviços com fluxo próprio (posthog, brave_search, sentry e semelhantes) não mudam.

## Saída da equipe

Quando a pessoa sai da equipe, é removida dela pelo administrador ou quando a equipe é excluída (pelo dono ou pelo operador), o servidor apaga as conexões e as tentativas do catálogo do Mexerica Plugins daquele par pessoa-equipe e revoga as contas no fornecedor. Vale para todos os serviços do catálogo, com ou sem chave própria, e não depende da flag. A exclusão global da pessoa continua pelo fluxo que já existia. As conexões da mesma pessoa em outras equipes não mudam. Os pedidos de preparo ficam guardados.

1. **Só a participação que terminou.** O registro da equipe guarda cada entrada da pessoa separadamente. Entrar de novo acrescenta uma entrada nova no fim da lista, e sair só marca a entrada antiga; nenhuma entrada é removida nem reordenada. Por isso a posição da entrada entre as entradas da pessoa (1ª, 2ª…) a identifica. As datas gravadas nela não entram na conta, então o relógio de cada réplica não muda o resultado, e duas entradas com a mesma data continuam diferentes. Quando a tentativa é reservada, ela grava a entrada em que foi aberta (`membership`), e a conexão herda essa entrada na conclusão. Uma tentativa de outra entrada, mesmo concluída depois que a pessoa voltou, é recusada com 403 e a conta é revogada. A saída e a varredura apagam:
   - pessoa fora da equipe ou equipe excluída: tudo do par;
   - pessoa que já voltou: só as linhas de outra entrada.

   As linhas gravadas antes desta versão não têm `membership`, e a data não é usada para adivinhar a entrada delas. Se a pessoa só teve uma entrada na equipe, elas passam a ser dessa entrada: a varredura grava o vínculo, e uma tentativa antiga concluída agora vira conexão dessa entrada. Se a pessoa já teve mais de uma entrada, a origem é ambígua: a conexão é revogada, a tentativa é recusada com 403, e a pessoa precisa conectar de novo. O mesmo vale para o que uma réplica anterior a esta versão gravar durante a troca de versão, se a pessoa já voltou à equipe alguma vez.

2. **Revogação durável com nova tentativa.** Numa única transação, sob o lock da pessoa: a saída é marcada (`mexerica_composio_departures`, só quando a pessoa está fora), cada conta da participação encerrada entra na fila `mexerica_composio_revocations` (o id da conta é a chave única, então repetir a saída não duplica nada nem zera as tentativas), as conexões dela são apagadas e as tentativas são paradas. Depois o servidor tenta apagar cada conta no fornecedor. A linha só sai da fila quando o fornecedor confirma (404 conta como já apagada). Cada linha é reservada no momento em que é pega, com prazo de 5 minutos contado ali e um id de reserva, e só quem tem a reserva a conclui; duas réplicas não fazem o mesmo pedido ao mesmo tempo. Uma falha espera mais a cada vez (1 minuto, dobrando até 6 horas). Depois de 12 tentativas, a linha recebe `failedAt`, e o log `composio.departure.revoke_failed` traz só o motivo da saída, o número de tentativas e o status HTTP, sem id de conta nem texto do fornecedor. Para tentar de novo, remova `failedAt` e ponha `nextAttemptAt` no passado. As tentativas paradas seguem o caminho de revogação que já existia: elas mesmas são o registro durável, com a conferência do alias antes de apagar, e somem quando o fornecedor confirma.
3. **Mesmo lock das gravações.** A transação da saída segura a mesma linha (`mexerica_composio_members`) que toda gravação de conexão segura. Uma gravação que já tem o lock termina antes e é apagada pela saída. A que vem depois lê o registro da equipe sob o lock e é recusada com 403 `composio_team_membership_ended`. Para uma equipe que este servidor não conhece, vale a marca de saída. Assim, uma conexão começada antes da saída e concluída depois falha (e a conta é revogada), e um início em andamento revoga a conta que recebe de volta. Voltar à equipe libera de novo, porque a pessoa passa a ter uma entrada ativa.
4. **Ids normalizados.** As rotas de conexão passam o id da equipe e o da pessoa para minúsculas antes de ler ou gravar. Ao subir, antes da primeira leitura, as conexões, as linhas de `mexerica_composio_members` (mantendo `removedAt`) e os pedidos de preparo antigos são convertidos. Antes de mover os pedidos de preparo, o índice único da primeira versão (pessoa e serviço, sem a equipe) é removido, porque com ele a troca colidiria com o pedido da mesma pessoa em outra equipe. Um pedido só é apagado quando existe o gêmeo pela chave completa (equipe, pessoa e serviço em minúsculas, com outro `_id`); qualquer outra colisão mantém o pedido e devolve o erro. Cada troca só vale se o registro ainda tem a grafia lida, então duas réplicas migrando juntas não perdem o pedido. As tentativas guardam os ids como foram gravadas, porque a conta no fornecedor foi aberta, é procurada e é conferida com eles. A conclusão compara os ids sem diferenciar caixa, e a conexão é gravada com os ids em minúsculas e o id original no fornecedor. A saída procura as linhas do par sem diferenciar caixa. Toda leitura do catálogo (rotas de conexão, lista do Bot e escolha da conexão numa ação) espera essa conversão e usa os ids em minúsculas, então a primeira leitura depois de subir já acha as linhas antigas, mesmo que o Bot mande os ids em outra caixa.

O uso pelo Bot não espera a limpeza. A cada uso, o servidor lê o registro da equipe e só aceita a conexão da entrada atual da pessoa (ou uma linha antiga, se a pessoa só teve uma entrada). Isso vale para a lista de conexões que o Bot vê (inclusive a do prompt inicial), para a escolha da conexão numa ação e para a configuração de projeto pelo dono. Sem registro da equipe neste servidor, nada é aceito: a lista do Bot fica vazia, como já era recusada toda ação de uma equipe sem registro.

Na execução, depois de gravar o registro da ação, a ordem é: token e participação com a entrada da conexão, a linha da conexão, a permissão do Bot e, por último, de novo a participação com a entrada da conexão. Entre essa última leitura e o início do pedido nada mais é aguardado; o pedido sai logo depois dela. Uma saída gravada a qualquer momento antes dessa última leitura barra a chamada sem pedido ao fornecedor. Fica só uma janela, que não para a chamada: uma saída gravada depois dessa última leitura, ou uma permissão fechada depois da leitura da permissão (a releitura da participação é a única espera entre as duas), até o pedido chegar ao fornecedor.

Nesse caso a chamada conta como entregue, e a revogação que vem depois não a desfaz. O resultado de uma chamada entregue volta ao Bot sem nova autorização, porque é só a resposta dela. Na configuração de projeto, a participação é lida antes do primeiro pedido ao fornecedor (a verificação da conta) e de novo logo antes da consulta. Segurar o lock da pessoa durante a chamada ao fornecedor fecharia essa janela, mas manteria uma transação aberta durante um pedido de rede.

Se o servidor cair entre a mudança na equipe e a revogação, ou se a saída for feita por uma réplica anterior a esta versão, a varredura periódica (a cada 5 minutos) usa a mesma regra e faz a mesma saída (`via: reconcile`), mesmo que a pessoa já tenha voltado. Essa parte roda com o catálogo ligado ou desligado. A parte local roda sempre; os pedidos ao fornecedor saem sempre que a chave do fornecedor estiver configurada. Sem a chave, os pedidos esperam na fila. Uma equipe que não existe no banco não é tocada. A reconciliação e a fila falham separadamente: se a reconciliação falha, o log `composio.departure.sweep_failed` traz só a parte (`step`) e o nome do erro, e as revogações já enfileiradas são processadas mesmo assim. Cada varredura que termina todas as partes registra `composio.departure.sweep_done`, mesmo sem nada para limpar, só com contagens (`pairs` e `revoking`); é esse evento que confirma uma varredura antes de trocar de versão.

### Limites conhecidos

- **Custo da reconciliação.** A cada 5 minutos, para cada par pessoa-equipe com linhas no catálogo, a varredura faz até quatro contagens sem diferenciar caixa. Os índices comparam a grafia exata, então essas contagens podem não usar o índice. Uma varredura lenta pode se sobrepor à seguinte. Não há perda nem pedido duplicado, porque cada linha da fila tem reserva própria e a saída roda sob o lock da pessoa, mas o trabalho se repete.
- **Grafia da equipe na permissão do Bot.** A lista do Bot, a escolha da conexão e a autorização final leem a permissão com o id da equipe como o Bot o recebeu, e a permissão é comparada pela grafia exata. Se a permissão foi salva em minúsculas e o Bot recebe a equipe em maiúsculas, ele não lista nem usa a conexão. A falha é segura (nada a mais é liberado), e o app usa os ids em minúsculas.
- **Tempo da resposta da saída.** A resposta de sair, remover ou excluir a equipe espera os pedidos ao fornecedor, um por vez, com até 30 segundos cada. Com muitas contas, ela pode levar minutos. A mudança na equipe e a fila já foram gravadas antes, então nada se perde se a resposta cair. Levar esses pedidos para o consumidor da fila fica para depois.

## Pedido de preparo

`POST /composio-connections/setup-requests` (qualquer membro logado, só para serviço `needs_setup`) registra o pedido; há no máximo 20 por pessoa e um por pessoa, equipe e serviço. `GET` da mesma rota exige administrador da equipe e lista só os pedidos dela, 100 por página, com `nextCursor` (passe-o em `?cursor=`). Remover todas as conexões da pessoa também apaga os pedidos dela. O catálogo devolve `setupRequested: true` nos serviços já pedidos pela pessoa na equipe informada em `?team=` (sem `team` não há marca).

## Contrato app e servidor

- O servidor anuncia `composioGenericKeys: true` em `GET /composio-catalog/capabilities`, só com a flag ligada e as conexões do catálogo ativas.
- App novo, servidor antigo ou flag desligada: sem a capacidade o app mantém o aviso antigo e não oferece Conectar por chave nem Pedir preparo; o `/start` existente nunca abre conexão por chave.
- App antigo, servidor novo: o app antigo não conhece os campos novos (`key`, `setupRequested`) e os ignora; não abre o fluxo de chave.
- Dado criado pelo servidor novo (conexão `genericKey`) não é adotado pelo fluxo antigo.

## Réplica antiga

Uma réplica de versão anterior não adota uma tentativa de chave própria desta versão: o hash do código fica vazio nos campos que ela lê, então ela não conclui a conexão. A conexão já concluída fica com o status `active_key`: a réplica antiga a lista no prompt do bot, não a executa (só executa status `active`) e pode marcá-la como `needs_reconnect`. O app antigo descarta a linha na lista. Ainda assim, não ligue a flag com réplicas antigas no ar e, antes de voltar de versão, siga o passo a passo em `deploy/mexerica/README.md`.

## Para reverter

Desligue a flag. As conexões `genericKey` deixam de ser usadas e de ser concluídas por esta versão; os pedidos ficam guardados. Para voltar a uma versão anterior, se a chave própria já foi usada, revogue antes as contas e limpe as conexões e tentativas `genericKey` (passo a passo em `deploy/mexerica/README.md`). Uma versão anterior não revoga na saída da equipe e não confere a entrada da conexão: se a pessoa saiu e voltou e a limpeza ainda não passou, ela usa a conexão da entrada encerrada, com a flag ligada ou desligada. Por isso, antes de voltar, feche o tráfego, espere uma varredura confirmada por `composio.departure.sweep_done` nesta versão e confira a fila (passo a passo em `deploy/mexerica/README.md`); a fila vazia sozinha não prova que a limpeza passou. A conversão dos ids para minúsculas não é desfeita: uma versão anterior acha as linhas quando recebe os ids em minúsculas, a forma usada pelo app. Apague as configurações criadas no fornecedor só depois de revogar as contas.

## Pergunta em aberto (não provada)

O corpo de `POST /auth_configs` está em uma única função, `genericKeyAuthConfigBody`. A referência pública mostra `authScheme` no exemplo HTTP e `auth_scheme` no exemplo do SDK. Ninguém testou contra a conta real. O servidor valida a resposta campo a campo e confere a configuração devolvida na criação (serviço pedido, esquema de chave e não gerenciada pelo fornecedor) antes de abrir qualquer link; um formato errado recusa a conexão, não a enfraquece.

Perguntas para confirmar na conta real, antes de ligar a flag:

1. O corpo aceito usa `authScheme` ou `auth_scheme`?
2. A resposta de `POST /auth_configs` e o `GET /auth_configs/{id}` trazem `auth_scheme`, `is_composio_managed` e `toolkit.slug` com esses nomes?
3. O projeto mascara as chaves para toda configuração criada pela API?
