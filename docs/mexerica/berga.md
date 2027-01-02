# Berga e a Torre de controle

O Berga fica na barra lateral do Mexerica Desktop. Abra a conversa e diga o resultado que quer obter. Cada pessoa tem uma conversa privada por equipe. Trocar de equipe troca o histórico, os especialistas disponíveis e as permissões. Um bot que já se chame Berga continua independente.

## Primeiro pedido

> Confira se a Aurora devolveu o contrato. Se estiver assinado, separe dois horários para uma reunião. Deixe a resposta para eu revisar.

1. Abra o Berga. Se ainda não houver uma IA disponível, conecte um computador ou abra a Torre para acompanhar o trabalho existente.
2. O Berga consulta os especialistas. Se faltar um, revise a proposta na Torre. O especialista começa sem conexões. Libere somente as que o trabalho exige.
3. Na Torre, encontre o pedido pelo nome curto que o Berga deu a ele e expanda. A primeira tarefa pode ficar com o Inbox e a segunda com a Agenda. As etapas que dependem de outra esperam pelo relatório dela.
4. Abra a etapa para conferir a execução. Perguntas ficam na Caixa de entrada. Uma ferramenta pode pedir aprovação na própria sessão de trabalho.
5. O resultado consolidado volta à conversa de origem. **Parar pedido** impede novas etapas e pede a interrupção das que já começaram. Ações já concluídas permanecem válidas.

![Torre de controle com um pedido expandido, pendências e especialistas. Dados de demonstração.](images/berga-torre.png)

A Torre reúne os pedidos e as tarefas que você já pode ver. Uma tarefa delegada continua sob o bot que a executa, com a mesma sessão nativa. Ela aparece uma vez dentro do pedido. A indicação **Estado a confirmar** significa que faltam informações sobre a execução.

No Desktop, a linha de um pedido pode mostrar **2 em andamento · 1 aguardando**. Você vê que parte do pedido continua enquanto outra espera. A espera pode ser uma pergunta para você, uma habilidade ou conta que falta, ou algo de fora da conversa. Uma etapa futura, como enviar o material depois de concluir a revisão, fica fora dessas contagens. Abra o pedido para ver os nomes das etapas e responder na conversa quando necessário.

Se você pedir ajuda a um bot fora da especialidade dele, ele pode oferecer um repasse. Confira o destinatário e o texto antes de confirmar na Torre. A resposta só volta ao chat privado original enquanto ele continuar privado. Para envolver o bot de um colega, use uma conversa em grupo.

## Trabalho para o Agente de um projeto

Desligado por padrão. Quem administra o servidor liga com `MEXERICA_BERGA_PROJECTS=true`, e a área de Projetos precisa estar ligada.

- O Berga vê só os projetos que a pessoa vê.
- Ele passa trabalho ao Agente de um projeto **Só eu**, criado pela própria pessoa e aberto ao menos uma vez.
- O servidor confere o acesso no pedido e de novo antes de cada etapa. Se o projeto deixar de ser **Só eu** ou for apagado, nenhuma etapa nova começa.
- O Agente do projeto não lê nada fora dele. Por isso, uma etapa dele não pode depender do resultado de outro Agente.
- O resultado volta à conversa do Berga, e o trabalho aparece também no projeto.

## Etapa com método obrigatório

Se você pedir que um Agente siga uma Skill específica do pacote dele, o Berga confere se ela e as conexões necessárias estão disponíveis. Se faltar algo, o Berga avisa na conversa de origem, inclusive se o problema surgir depois que o pedido começou. As etapas independentes continuam e a que precisa de atenção aparece em espera na Torre.

Depois de restaurar a Skill ou liberar a conta indicada para o Agente, peça ao Berga para conferir de novo na mesma conversa. Se você desconectar a conta Microsoft que indicou, a etapa continua esperando por essa conexão, mesmo que haja outra conta Microsoft disponível. Se a versão mudou, confirme a mudança. A etapa continua no mesmo pedido. Se o Agente já terminou uma tentativa e o Berga estava conferindo o resultado, a conferência continua. A administração do servidor pode desativar a verificação de métodos obrigatórios.

## Aprovações automáticas

> Você aprovou 5 de 5 repasses iguais. Posso aprovar os próximos seguindo esse critério?

Depois de cinco aprovações manuais consecutivas em até 30 dias, o Berga sugere uma regra na Torre. **A quinta aprovação só gera a sugestão.** Até você aceitar, o Berga continua perguntando.

![Aprovações automáticas agrupadas por Bot, com dados de demonstração.](images/berga-autonomia.png)

1. Em **Aprovações automáticas**, clique em **Revisar**. Confira a origem, o destino, o título, as instruções completas e as datas das decisões.
2. Confirme se quiser automatizar o mesmo repasse na mesma conversa privada. Se o título ou as instruções mudarem, o Berga volta a perguntar. Uma mudança nas permissões de conexão ou na configuração do especialista também exige nova confirmação.
3. A regra vale por **10 usos ou 30 dias**, o que acontecer primeiro. Veja o uso e o vencimento na Torre. Você pode revogar a regra ali a qualquer momento. Uma recusa reinicia a sequência. Se dispensar a sugestão ou revogar a regra, o Berga só volta a sugeri-la depois de cinco novas aprovações manuais.

No Desktop, a lista fica agrupada pelo Bot que pede. **Aprendendo** mostra quantas aprovações seguidas já contam, sem o texto do pedido, que só aparece quando a sugestão é feita. **Sugerida**, **Ativa**, **Pausada**, **Expirada**, **Limite de usos atingido** e **Revogada** dizem o motivo do estado. Um Bot sem registro aparece em **Ainda sem histórico**: isso não diz nada sobre a qualidade dele. A lista só mostra os seus próprios registros, e abri-la não muda nenhum.

Para o app, `GET /berga/tower` devolve em `autonomy` os campos opcionais `learning` (até 50 registros em contagem, os mais recentes), `originIds` (todos os Bots com registro) e `changedAt` em cada regra pausada ou revogada. Um servidor anterior não os envia, e o app mostra só as regras que recebe.

Reenvios e decisões automáticas ficam fora da contagem. Cada regra pertence à pessoa e à equipe que a criou. Autorizar um repasse permite iniciar a tarefa. As permissões das ferramentas continuam valendo. A regra não concede acesso total, autorização para pagamentos, publicações ou envio de mensagens externas.

No Claude via ACP, a Torre também pode sugerir uma regra para uma consulta interna específica na conversa privada, como ver a Torre, listar os bots ou listar os ambientes de execução. Quando o provedor não identifica a chamada de forma verificável, a aprovação continua manual. Isso inclui as consultas via Codex.

## Tarefas paradas (diagnóstico e modo assistido)

Em **Tarefas paradas**, clique em **Verificar agora** para inspecionar tarefas privadas próprias que ficaram paradas por mais de 3 minutos sem execução ativa, fila pendente ou pergunta aberta. Tarefas compartilhadas, delegadas ou com Acesso Total ficam fora da análise.

A verificação usa a IA do Mexerica (ou, sem ela, uma sessão isolada do Claude Code com perfil estritamente sem ferramentas `mexerica-toolless-turn.1`, recusando provedores sem essa garantia) sem tocar no histórico da Berga. A privacidade e o estado da tarefa são revalidados imediatamente antes e depois da classificação. Ela gera propostas na Torre (**Resposta sugerida** ou **Precisa da sua decisão**) — nenhuma mensagem é enviada automaticamente.

No modo assistido (`autopilotAssisted: 1`), cada proposta de **Resposta sugerida** permite editar o texto e clicar em **Enviar resposta** diretamente da Torre. O servidor adquire reserva exclusiva da sessão (`claimAgentRunForSession`), recusa imediatamente se a tarefa estiver ocupada, com fila pendente, estado incerto no Redis, pergunta aberta/adiada, atividade mais nova, compartilhada ou com Acesso Total (sem nunca enfileirar), garante idempotência por `messageId` determinístico, atribui a mensagem como `Berga Autopilot` (`agent.resource`, sem conceder Acesso Total ou permissões extras) e grava o histórico estruturado em `mexerica_berga_autopilot_audit`.

Com o agendador assistido (`autopilotSchedule: 1`), você pode ativar opcionalmente **Verificações automáticas** em **Tarefas paradas → Agenda** (desligado por padrão, salvo por pessoa e equipe em `mexerica_berga_autopilot_settings`). O servidor verifica tarefas privadas paradas no intervalo escolhido (15, 30, 60 ou 120 min), respeita o horário de silêncio, o modo Foco e o limite diário de verificações por fuso horário local, e gera propostas na Torre.

Com a autonomia limitada (`autopilotAuto: 1`), depois de ativar **Verificações automáticas**, você pode optar explicitamente por **Respostas automáticas limitadas** após confirmar o diálogo de consentimento. O limite é de 1 a 3 respostas por dia (padrão 3); um limite maior salvo antes passa a valer 3. O servidor só emite autorização de uso único e curto prazo para propostas recém-criadas após o consentimento, de **alta confiança** e restritas a continuações simples (`awaiting_confirmation`) ou novas tentativas após falhas temporárias (`transient_failure`). No modo autônomo, o servidor **nunca envia o texto gerado pela IA**: ele envia apenas uma mensagem fixa e segura do próprio servidor para continuar ou tentar novamente o último passo sem ações destrutivas, externas ou que exijam aprovação. Tarefas compartilhadas, delegadas, com Acesso Total, decisões, perguntas abertas ou adiadas, rascunhos com segredos ou sinais de risco e tarefas fora do intervalo por tarefa ou acima do limite diário de respostas ficam retidas para revisão humana. Cada resposta é atribuída como `Berga Autopilot` (`berga-autopilot:auto`, `agent.resource`), não conta como turno humano verificado (evitando loops) e fica registrada em **Atividade** (`GET /autopilot/audit`). Pausar ou desligar funciona mesmo com revisão defasada em outro dispositivo (e desativar **Verificações automáticas** revoga automaticamente o modo autônomo).

No Desktop, consulte **Atividade recente** se um trabalho parou. Depois de três tentativas automáticas seguidas pelo mesmo motivo, sem uma mensagem sua, a próxima tentativa fica retida. Clique em **Abrir trabalho** e oriente o Bot. Só abrir não envia nada. Uma tentativa pode ter ficado sem confirmação de entrega. Quando o servidor não informar o motivo, você ainda verá o aviso geral de revisão.

Em **Tarefas paradas → Regras** (`autopilotRules: 1`), o Berga sugere regras operacionais a partir de mensagens suas dos últimos 30 dias em tarefas privadas. A busca (`POST /autopilot/rules/suggest`) respeita a pausa e as exclusões dos controles de memória (`mexerica_memory_controls`). O intervalo entre buscas é de 30 segundos. As regras ficam em `mexerica_berga_autopilot_rules`, separadas de `agent_memories`.

Cada sugestão mostra as citações verificadas e o link **Abrir tarefa**. Você escolhe **Ativar** ou **Dispensar** (`POST /autopilot/rules/:id/answer`). O Berga nunca ativa uma sugestão por conta própria. Ao dispensar ou revogar uma regra, você impede que as mesmas mensagens sejam usadas em novas sugestões, mesmo que a redação ou a categoria mude.

Se uma tarefa de origem for apagada, compartilhada ou excluída nos controles de memória, a sugestão fica oculta e o servidor bloqueia a ativação. Regras já ativas continuam visíveis sem a citação afetada. Você pode revogá-las em um clique, inclusive enquanto o aprendizado estiver pausado.

O limite é de 12 regras ativas por pessoa em cada equipe. O servidor classifica a tarefa primeiro sem regras e só aplica as regras se o resultado for `nudge`. Elas nunca podem transformar `needs_user` ou `finished` em `nudge`, elevar a confiança, liberar um motivo para envio automático ou tornar um rascunho arriscado elegível para o modo autônomo.

## Histórico

**Histórico**, no topo da Torre e nos detalhes da Berga, mostra em um só lugar o que foi feito em seu nome nesta equipe, do mais novo para o mais antigo: respostas a tarefas paradas, trabalho passado aos seus Bots e pedidos a serviços externos. Cada linha diz o que foi feito, por quem, com qual aprovação, para onde foi e como terminou. Dá para filtrar por período, Bot e tipo.

- Só você vê o seu histórico. A janela só lê: não desfaz nem repete uma ação.
- Uma ação sem confirmação aparece como **Sem confirmação**, nunca como concluída. Quando o registro não diz mais quem aprovou, a linha não mostra aprovação.
- As respostas ficam guardadas por 90 dias e os pedidos a serviços externos, por 7 dias. Se uma parte não puder ser lida, a janela diz qual.
- Ações feitas direto em conectores do Mexerica Plugins (e-mail, agenda e outros) ainda não aparecem aqui.

O servidor junta os registros que já existem (`GET /berga/history`), sem gravar nada novo, e anuncia o recurso com `history: 1`. Em um servidor mais antigo, o botão não aparece.

## Regras e limites

- **Computador e regra** permite escolher máquinas, modelos, esforço e limites mensais para cada especialista. Uma alternativa automática precisa estar autorizada, usar o mesmo provedor e manter o mesmo tipo de hospedagem. Quando o custo de uma execução não é medido, prefira limitar o número de execuções.
- O Berga aceita até cinco pedidos simultâneos por pessoa e equipe, com até seis etapas por pedido. Uma pergunta aberta renova o prazo de duas horas. Um pedido sem resposta ocupa uma vaga até você responder ou pará-lo. Uma aprovação temporária de ferramenta tem o prazo do próprio runtime.
- As tarefas coordenadas não herdam o acesso total do especialista. O servidor restringe as ferramentas de coordenação e recusa outros pedidos de execução que passam pela ponte de permissões. O provedor ainda controla o que seu processo pode acessar sem perguntar. Use uma máquina e uma conta adequadas ao trabalho.
- A troca de provedor mantém a conversa no Mexerica. O novo modelo recebe um resumo e as mensagens recentes. Arquivos locais podem não estar disponíveis em outra máquina. A importação de históricos externos aceita sessões compatíveis do Claude Code e do Codex.

## Corrigir um pedido delegado

No Desktop, use **Avisar o Berga** nas ações da sua mensagem em um trabalho privado delegado por ele. Revise o trecho e o destino antes de confirmar. Para atualizar só um ponto, escolha a correção anterior a substituir.

O Berga considera a correção no próximo resumo daquele pedido ou na próxima conversa privada com você. Se o pedido já terminou, abra a conversa para pedir revisão. A confirmação fica associada ao pedido e exige uma decisão separada para alterar os Combinados ou voltar a trabalhar. A opção depende do servidor e pode ser desligada com `MEXERICA_BERGA_CORRECTIONS=false`.

## Conselho privado

[Como comparar alternativas e guardar uma decisão](conselho-berga.md).

## Modo Diretor

O **Modo Diretor** amplia as Tarefas paradas. Ele já vem ligado, em **Aprendizado**, e acorda a cada 60 minutos. Você pode trocar o intervalo (de 5 minutos a 1 dia) ou desligar o modo na janela **Modo Diretor**. O servidor ativa o Diretor na primeira vez que você abre a Torre ou os avisos. Ele continua funcionando com o app fechado.

A cada acordada, o servidor primeiro filtra as tarefas só com código, sem chamar modelo. Ele considera apenas as tarefas que você vê na Torre, incluindo as delegadas, as compartilhadas com você, as que falharam, as que pediram sua decisão e as que terminaram. A tarefa precisa estar parada há pelo menos 3 minutos e ter tido atividade nos últimos 7 dias. Se nada mudou desde a última olhada, nenhum modelo é chamado. O Diretor guarda o que já viu e não repete uma tarefa até ela mudar. **Varrer tarefas** ignora essa memória uma vez. **Reiniciar conversa** apaga a memória.

Em cada acordada, o Diretor toma no máximo uma decisão com modelo. Ela só vale para uma tarefa privada sua e usa a mesma verificação das Tarefas paradas. Em Aprendizado, o resultado é uma **Resposta sugerida**, e o envio depende de você. O resto aparece em um cartão único na Torre, o **Resumo do Diretor**, com até 5 itens: **Destravado**, **Precisa de você**, **Terminado** ou **Pulado**. O cartão avisa só quando há uma decisão, uma falha ou uma tarefa parada há mais de 2 horas. Ele respeita o horário de silêncio, o modo Foco e o limite diário de avisos (padrão 3).

O modelo vem da sua escolha em **Modelos**. O padrão é "Igual ao Berga". Você pode adicionar até 3 reservas, que entram quando um modelo ou plano atinge o limite. O nível máximo nunca é usado. Também há um limite diário de acordadas com modelo (padrão 12), e a **Trava de limite** pausa o modelo quando a IA do Mexerica passa de 80% ou 90% do uso do dia. O **Papel** e a **Mensagem da acordada** podem ser editados. Mesmo assim, eles só restringem o julgamento, como as Regras. As **Lições** (escopo de tarefa, projeto ou geral) também valem só dessa forma.

O Diretor usa a última mensagem que você escreveu para decidir se vale avaliar um trabalho parado. Atividade automática pode aparecer no resumo, mas só uma nova mensagem sua permite reavaliar um pedido já conferido, mesmo quando não houve sugestão. Se a avaliação falhar, o Diretor pode verificar o mesmo pedido mais duas vezes dentro dos limites do modo.

Você também pode ajustar o Diretor conversando com o Berga no chat privado: pedir para ver ou mudar os ajustes e para listar, ensinar ou editar lições. Só você, e só nesse chat, consegue fazer isso. Texto de tarefa, mensagem ou arquivo nunca muda os ajustes. O Berga mostra o antes e o depois de cada mudança, e tudo aparece na **Atividade**. Para remover uma lição, use a janela **Modo Diretor**.

O Diretor nunca age sozinho. Ele não faz o trabalho e não arquiva, para, apaga nem inicia tarefas. Também não responde a pedidos de permissão. Texto de tarefa, e-mail ou página é tratado como dado, nunca como ordem. O modo **Autônomo** fica guardado, mas funciona como Aprendizado até o Berga ganhar as ferramentas com aprovação. A janela **Atividade** mostra o que o Diretor olhou, o que fez e o que deixou para você, com o motivo de cada caso.

No Desktop, a **Atividade** explica quando o horário de silêncio, o modo Foco, os limites, a falta de um modelo ou um erro impediu toda ou parte da verificação. Se o Diretor chegou a resumir alguns trabalhos, você pode abrir os resultados na mesma entrada.

## Avisos

Em **Ajustes de avisos**, escolha as fontes, o horário de silêncio e o modo Foco. Calendário, e-mail e Git começam desligados. Os avisos dependem de gatilhos ou recursos já conectados e autorizados. Sem fonte ativa, a ausência de avisos não indica que está tudo em dia.

O horário da reunião é estimado pela antecedência do gatilho. Os avisos de e-mail podem sugerir que você confira uma renovação. Eles não comprovam uma cobrança e não fazem pagamentos.

No Desktop, abra **Torre de controle → Para você** e escolha **Responder** em um aviso opcional. Escreva **Agora não** para deixar só aquele aviso de lado. Se escrever **Não quero**, o Berga mostra o assunto e pede confirmação antes de ocultar avisos opcionais semelhantes. Respostas ambíguas, citações e relatos sobre outra pessoa não criam preferência. Avisos obrigatórios continuam visíveis e as permissões para agir são independentes.

Use **Ajustes de avisos → O que o Berga aprendeu → Desfazer** para voltar a ver os avisos do assunto. No iPhone e no Android, você também pode desfazer a preferência na Torre. O servidor anuncia a opção de responder no cartão e a habilita por padrão. Para desativar novas respostas escritas, configure `MEXERICA_BERGA_NOTICE_REPLIES=false`.

## Operação do servidor

O Desktop mostra as entradas quando o servidor anuncia a versão 1 em `GET /teams/:teamId/berga/capabilities` (exibe **Tarefas paradas** quando `autopilot: 1` está anunciado, libera o envio assistido com `autopilotAssisted: 1`, exibe **Agenda** com `autopilotSchedule: 1`, libera **Respostas automáticas limitadas** com `autopilotAuto: 1` e exibe **Regras** com `autopilotRules: 1`; exibe **Modo Diretor** com `director: 1` e as lições com `directorLessons: 1`; as variáveis `MEXERICA_BERGA_AUTOPILOT_SCHEDULER=false`, `MEXERICA_BERGA_AUTOPILOT_AUTO=false` e `MEXERICA_BERGA_DIRECTOR=false` desligam cada recurso globalmente no servidor). Para delegar, habilite a fila Redis e o processamento nativo de tarefas. Se a fila estiver desligada, o servidor recusa a delegação antes de criar o pedido. A recuperação usa o processamento dos relatórios de tarefas.

Para testar, use uma equipe de teste com dois especialistas próprios. Abra a Torre em uma segunda janela, encaminhe o pedido acima e interrompa uma etapa antes de ela terminar. Confira as sessões sob cada especialista, a ausência de duplicatas e a entrega do resumo no chat de origem. Repita com uma pergunta pendente, uma troca de provedor e um segundo membro da equipe para verificar que cada pessoa continua vendo apenas seu trabalho autorizado.

### Quando uma etapa espera pelo limite de uso

Na Torre do computador, **Limite de uso atingido** indica que uma etapa delegada está aguardando disponibilidade. Abra o pedido para identificar o especialista. Não precisa repetir o pedido. Uma pergunta que depende de você tem prioridade. O aviso sai na atualização seguinte à retomada. O Power não muda de serviço por causa desse aviso.

Antes de aprovar um encaminhamento no Desktop, confira o Agente e o pedido completo no cartão. A conversa de origem pode ser aberta ali. Se o texto não chegar, a aprovação fica indisponível.

O cartão mostra quando o Agente respondeu à tentativa automática de recuperação. Antes dessa resposta, a retomada continua sem confirmação.

Na conferência antes da distribuição, os métodos exigidos mostram o pacote, a skill e os provedores escolhidos, sem identificar contas. O acesso segue os ajustes de cada Agente; a confirmação não amplia permissões. Para corrigir uma etapa, recuse a prévia e envie o pedido corrigido em uma nova mensagem, para uma nova conferência.

No computador, use **Editar** na prévia para corrigir o texto de cada especialista. Clique em **Copiar**, recuse o pedido original, cole a nova mensagem na conversa e confira a próxima prévia. Só aprove a versão que quiser executar. Ao retomar, uma mudança de computador ou de instruções pode exigir nova conferência.
