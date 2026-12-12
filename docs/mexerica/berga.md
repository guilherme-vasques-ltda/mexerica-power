# BERGA e a Torre de controle

O BERGA fica na barra lateral do Mexerica Desktop. Abra a conversa e diga o resultado que quer obter. Cada pessoa tem uma conversa privada por equipe. Trocar de equipe troca o histórico, os especialistas disponíveis e as permissões. Um bot que já se chame BERGA continua independente.

## Primeiro pedido

> Confira se a Aurora devolveu o contrato. Se estiver assinado, separe dois horários para uma reunião. Deixe a resposta para eu revisar.

1. Abra o BERGA. Se ainda não houver uma IA disponível, conecte um computador ou abra a Torre para acompanhar o trabalho existente.
2. O BERGA consulta os especialistas. Se faltar um, revise a proposta na Torre. O especialista começa sem conexões. Libere somente as que o trabalho exige.
3. Na Torre, expanda o pedido. A primeira tarefa pode ficar com o Inbox e a segunda com a Agenda. As etapas que dependem de outra esperam pelo relatório dela.
4. Abra a etapa para conferir a execução. Perguntas ficam na Caixa de entrada. Uma ferramenta pode pedir aprovação na própria sessão de trabalho.
5. O resultado consolidado volta à conversa de origem. **Parar pedido** impede novas etapas e pede a interrupção das que já começaram. Ações já concluídas permanecem válidas.

![Torre de controle com um pedido expandido, pendências e especialistas. Dados de demonstração.](images/berga-torre.png)

A Torre reúne os pedidos e as tarefas que você já pode ver. Uma tarefa delegada continua sob o bot que a executa, com a mesma sessão nativa. Ela aparece uma vez dentro do pedido. A indicação **Estado a confirmar** significa que faltam informações sobre a execução.

Se você pedir ajuda a um bot fora da especialidade dele, ele pode oferecer um repasse. Confira o destinatário e o texto antes de confirmar na Torre. A resposta só volta ao chat privado original enquanto ele continuar privado. Para envolver o bot de um colega, use uma conversa em grupo.

## Regras e limites

- **Computador e regra** permite escolher máquinas, modelos, esforço e limites mensais para cada especialista. Uma alternativa automática precisa estar autorizada, usar o mesmo provedor e manter o mesmo tipo de hospedagem. Quando o custo de uma execução não é medido, prefira limitar o número de execuções.
- O BERGA aceita até cinco pedidos simultâneos por pessoa e equipe, com até seis etapas por pedido. Uma pergunta aberta renova o prazo de duas horas. Um pedido sem resposta ocupa uma vaga até você responder ou pará-lo. Uma aprovação temporária de ferramenta tem o prazo do próprio runtime.
- As tarefas coordenadas não herdam o acesso total do especialista. O servidor restringe as ferramentas de coordenação e recusa outros pedidos de execução que passam pela ponte de permissões. O provedor ainda controla o que seu processo pode acessar sem perguntar. Use uma máquina e uma conta adequadas ao trabalho.
- A troca de provedor mantém a conversa no Mexerica. O novo modelo recebe um resumo e as mensagens recentes. Arquivos locais podem não estar disponíveis em outra máquina. A importação de históricos externos aceita sessões compatíveis do Claude Code e do Codex.

## Avisos

Em **Ajustes de avisos**, escolha as fontes, o horário de silêncio e o modo Foco. Calendário, e-mail e Git começam desligados. Os avisos dependem de gatilhos ou recursos já conectados e autorizados. Sem fonte ativa, a ausência de avisos não indica que está tudo em dia.

O horário da reunião é estimado pela antecedência do gatilho. Os avisos de e-mail podem sugerir que você confira uma renovação. Eles não comprovam uma cobrança e não fazem pagamentos.

## Operação do servidor

O Desktop mostra as entradas quando o servidor anuncia a versão 1 em `GET /teams/:teamId/berga/capabilities`. Para delegar, habilite a fila Redis e o processamento nativo de tarefas. Se a fila estiver desligada, o servidor recusa a delegação antes de criar o pedido. A recuperação usa o processamento dos relatórios de tarefas.

Para testar, use uma equipe de teste com dois especialistas próprios. Abra a Torre em uma segunda janela, encaminhe o pedido acima e interrompa uma etapa antes de ela terminar. Confira as sessões sob cada especialista, a ausência de duplicatas e a entrega do resumo no chat de origem. Repita com uma pergunta pendente, uma troca de provedor e um segundo membro da equipe para verificar que cada pessoa continua vendo apenas seu trabalho autorizado.
