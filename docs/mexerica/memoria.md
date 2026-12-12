# Memórias no Mexerica

Use **Configurações → Memórias** para ver o que o agente pode consultar e escolher o que guardar. Um exemplo ajuda a separar os escopos. “Prefiro receber o resumo na sexta” pertence ao perfil. “A API do Titanos calcula o desconto” pertence ao Titanos. “Mariana testa a tela na quarta” cabe no caderno do canal que combinou o trabalho.

## Onde fica cada informação

- **Pessoal** reúne fatos da pessoa dentro da equipe selecionada. O uso automático é opcional. Até seis itens podem acompanhar as tarefas privadas no perfil e até dois outros podem entrar por relevância. Uma nova equipe começa com um conjunto separado.
- **Equipe** reúne fatos compartilhados e Playbooks. Uma regra oficial publicada pode ser consultada pela [Wiki](drive.md). O agente deve verificar a vigência antes de usar um registro. Uma lembrança nunca aprova uma despesa, uma publicação ou uma ação externa.
- **Projetos** organiza o conhecimento que o Mexerica mantém sobre um sistema. As tarefas são unidades de trabalho. Um projeto pode agrupar até oito pastas ou repositórios. A [configuração de Titanos e Mexerica](memoria-de-projeto.md) mostra como ler as fontes do Git e como compartilhar somente o texto escolhido.
- **Cadernos de bots** guardam notas do bot e de seu dono. O dono pode editar pelo Desktop. Em uma interação privada autorizada, o bot pode pesquisar e registrar uma nota a pedido do dono.
- **Cadernos de canais** guardam decisões, resumos, prazos, responsáveis e pendências. Uma pessoa com permissão de escrita registra os dados. O servidor recusa textos com sinais de credenciais nos dois tipos de caderno. O bot só consulta o canal interno que originou aquele turno. Pode retornar até cinco registros. Uma pessoa nova no canal não recebe o histórico anterior à sua entrada. Sem prova da audiência, a leitura é negada.
- **Global** corresponde às orientações de fábrica revisadas e versionadas com o produto. Não há um banco global pesquisável com conversas, nomes, projetos ou preferências de clientes.

## Corrigir, pausar e esquecer

1. Na memória pessoal ou da equipe, abra um fato para conferir sua origem, histórico e validade. Uma correção guarda até 20 versões anteriores. A correção remove a seleção automática anterior. Confira o novo texto antes de fixá-lo de novo. O servidor rejeita edições sobre uma revisão vencida.
2. Marcar um fato como incorreto o tira da recuperação do agente. Uma data de validade vencida tem o mesmo efeito. A interface de gestão continua disponível. A confiança indica o retorno explícito sobre a versão. Quantidade de leituras não comprova qualidade.
3. Em **Preferências**, pause a memória naquela equipe ou marque uma tarefa privada como temporária. Bloquear uma origem também exclui da busca os fatos provenientes dela e os Playbooks com qualquer caso dessa origem. O bloqueio é individual. Uma informação que já foi compartilhada com outras pessoas deve ser corrigida ou retirada no escopo compartilhado.
4. Use **Remover** para uma retirada reversível. Em um caderno, a ação equivalente coloca a entrada em **Esquecidos**. Para uma purga, confirme **Apagar para sempre**. A purga remove o texto, as revisões e as referências derivadas do fato. Ficam identificadores técnicos e hashes de conteúdo para barrar a reinserção idêntica no mesmo escopo. Uma paráfrase ainda pode descrever o mesmo fato.
5. O histórico dos chats, documentos, edições manuais de Skills, textos já copiados para outro projeto e cópias exportadas anteriormente têm ciclo próprio. A revogação vale para novas consultas. Para deixar de usar um contexto já entregue ao modelo, comece outra sessão.

Os controles de correção de fatos se aplicam ao provedor nativo. Playbooks têm a própria retirada e restauração. O caderno separa data de expiração do registro e prazo da atividade descrita.

## Revisar o que mudou

A revisão periódica começa desligada. Ative-a em **Preferências**. O servidor verifica uma página de até oito memórias pessoais por hora e por conta na equipe. A cada minuto cada processo pode reservar até quatro contas elegíveis. O cursor percorre os registros. A leitura de evidências limita-se às tarefas de origem e a seis tarefas recentes, com até 16 mensagens da pessoa por tarefa. Não há chamada de modelo nessa rotina.

A revisão depende de um fato salvo e de texto literal verificável do dono em tarefa privada. Exclui mensagens intermediadas, externas ou suspeitas de conter segredos ou dados sensíveis. Os filtros são heurísticos. Frases longas e paráfrases podem ficar de fora. A rotina identifica possíveis duplicatas, vencimento ou desuso por 180 dias, divergências, correções repetidas e procedimentos recorrentes. A aba **Revisões** mostra as evidências antes da decisão.

O servidor revalida o texto, a origem, a revisão e o acesso ao aceitar. Só a pessoa pode aplicar uma correção, retirar um item ou propor um método. Dispensar uma sugestão evita que a mesma evidência na mesma revisão volte a aparecer. Uma evidência nova pode gerar outra proposta.

## Transformar experiência em método

1. Abra **Métodos**. Um Playbook ativo da equipe ou um procedimento recorrente aceito em **Revisões** serve como candidato.
2. Revise as etapas. Use **Copiar** e cole o texto em linhas próprias na solicitação de cada uma de três tarefas privadas distintas. Inclua o objetivo e os limites de execução. A mensagem deve ser enviada pela pessoa no app. A lista considera as conclusões recentes disponíveis, até 20 tarefas entre os últimos 100 registros elegíveis.
3. Verifique o resultado de cada tarefa. Só confirme se o procedimento funcionou. O servidor exige o texto da revisão na última mensagem da pessoa antes da conclusão, um registro de execução com saída e término normal e a confirmação manual. A conclusão técnica não mede o resultado de negócio. Uma declaração do próprio modelo é insuficiente.
4. Aprove a revisão para busca privada. Promover a **Skill** é uma ação separada. Reprovar reinicia as confirmações e exige conclusões posteriores. Mudar a fonte invalida a aprovação. Retirar a Skill conserva uma edição manual independente.

A Skill pessoal contém apenas uma referência aleatória e instruções para consultar a versão vigente via `method_search`. O texto privado não entra no pacote. Em cada leitura, o servidor verifica a revisão, a aprovação e as provas. A ferramenta atende ao dono em tarefas privadas e interações privadas autorizadas com seu bot. Um grupo não recebe esse método.

## Como a integração funciona

- **Público do turno.** O servidor cruza conta, equipe, execução, sessão, origem e canais ativos. O perfil e o projeto automáticos ficam restritos a uma solicitação direta do dono em tarefa privada do app. O projeto também exige a pasta e o dispositivo local correspondentes. O BERGA preserva seu controle próprio. Um agendamento isolado e ativo do dono pode ler memória da equipe. Webhooks, lotes mistos e chamadas sem origem confiável ficam sem memória privada.
- **Controle de exposição.** A autorização ocorre antes de buscar e volta a ser conferida antes de devolver os dados. O caderno registra uma fotografia dos leitores, dos bots e das respectivas entradas no canal. Mudanças de participantes alteram a geração de acesso. Não se reconstrói uma audiência antiga usando a lista atual.
- **Busca.** A busca textual do MongoDB recebe flexões e até oito alternativas de um vocabulário limitado em português e inglês. Uma busca sem resultados permite uma tentativa distinta naquele turno e escopo. O agente é orientado a consultar métodos aplicáveis antes de pesquisa externa paga. Esta orientação não substitui controles de gasto.
- **Custo e privacidade.** Saudações conhecidas e comandos dispensam a recuperação automática. Por até cinco minutos, o backend evita enviar fatos idênticos já admitidos naquela sessão. O Desktop faz o mesmo com blocos de projeto após uma resposta concluída na conexão. Os caches guardam impressões digitais, sem texto. Eventos de busca e inclusão registram contagens, tamanho e uma estimativa de tokens por caracteres. Não são uma medição de cobrança do provedor. O retorno de qualidade fica associado ao próprio registro.
- **Armazenamento.** O núcleo em `apps/backend/src/lib/agent/memory-native` usa `agent_memories` para fatos e `agent_team_memories` para Playbooks. O contrato de provedor fica em `memory-slots`. O MongoDB precisa aceitar transações. Escritas concorrentes no mesmo conjunto usam controle de revisão e serialização para preservar correções, pausa e esquecimento.
- **Extensões.** Em `apps/backend/src/mexerica`, `memory-control` guarda configurações, referências de evidência e andamento da revisão. `notebooks` separa bot e canal. `shared-projects` guarda o texto compartilhado e concessões próprias. `memory-methods` guarda confirmações, aprovações e recibos das Skills. A revogação lógica retira o acesso, e uma fila remove posteriormente o pacote inalterado no armazenamento. Uma falha temporária de armazenamento pode adiar a limpeza do arquivo.
- **Transferência e exclusão.** As coleções auxiliares têm regras em `mexerica/team-data` para exclusão por conta e equipe. Cadernos, aprovações e projetos compartilhados não integram o ZIP da equipe. A transferência de fatos de equipe preserva a validade e as marcas de esquecimento sem exportar o histórico de correções. O backup do bot respeita as exclusões.
- **Superfícies.** A API autenticada agrupa as operações em `/agent/memories`, `/agent/memory-settings`, `/agent/memory-reviews`, `/agent/memory-methods`, `/agent/notebooks` e `/agent/teams/:teamId/shared-projects`. O Desktop usa a ponte IPC em `electron/mexerica`, a central em `src/mexerica/memory-center` e o catálogo em `electron/project-memory`. A aplicação não pede ao modelo um identificador de equipe, dono ou canal para escolher a audiência.
- **Medição.** O [ensaio reproduzível de busca](../../apps/backend/scripts/memory-eval/README.md) compara palavras-chave, sinônimos e um modelo local. A busca semântica está restrita ao experimento.
