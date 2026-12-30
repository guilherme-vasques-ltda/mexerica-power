# Piloto de metas mensuráveis

## Experimento

No Desktop, abra o detalhe de um Agente de teste e crie a meta “No máximo cinco pedidos atrasados até sexta”. Selecione uma lista de **Minhas tarefas** com oito pedidos fictícios e prazo passado. Confirme o total na origem. Marque dois como concluídos e selecione **Verificar agora**. O número deve cair para seis. Uma lista inacessível deve pausar o acompanhamento, sem substituir a última medição válida. Com uma medição recente de cinco, a Torre mostra a oportunidade de encerrar.

Repita com uma meta manual de crescimento. Registre o valor com sua conta. Abra duas janelas e experimente salvar a mesma medição ou mudar a meta em simultâneo. O histórico deve manter os valores e alvos vigentes em cada data. Verifique que a lista de outra pessoa não pode ser lida e que nenhuma mensagem foi enviada.

## Agenda e fonte

A leitura automática ocorre ao confirmar a criação, depois em intervalos de uma hora ou de um dia, no pedido de conferência manual e no vencimento. O fuso é capturado na criação. Datas sem horário viram atraso depois do último dia válido nesse fuso. Em caso de falha, não se inventa um zero. A atualização tem uma revisão por meta para evitar duas observações simultâneas. A janela mínima entre consultas automáticas é de um minuto. Um valor manual diferente corrige a contagem mesmo nesse intervalo. Uma leitura indisponível deixa a última contagem datada no histórico, sem afirmar sucesso. O resultado no vencimento depende da leitura final. A integração usa o agendador das verificações existentes. No momento o atraso do servidor de mais de dois minutos sobre o vencimento fica sem confirmação.

São mantidas até 60 leituras recentes por meta e até 20 metas por pessoa e equipe. A medição manual fica atribuída à pessoa que a registrou. Arquivar o Agente, perder o acesso ou desligar a lista impede novas leituras. O usuário pode pausar, retomar, fechar ou remover. Fechar não muda tarefas. Remover uma meta encerrada apaga seu histórico.

## Limites da entrega

O piloto se restringe ao Desktop e a uma lista pessoal autorizada. A mesma fonte aparece nos detalhes do Agente, no calendário e na Torre. O trabalho automatizado mede e apresenta o resultado no aplicativo. Não usa modelo de IA, não tem custo por leitura e não gera aviso fora do aplicativo. As mudanças na lista são detectadas na próxima leitura, sem gatilho por evento. Criar diretamente pela conversa e propor intervenções com aprovação são etapas futuras. Não há leitor de conversas privadas, fontes externas ou ação automática para atingir o alvo.

A prova automatizada usa uma base local de teste. Os cenários cobrem duas medições concorrentes, valores zero e não disponíveis, meta revisada, fuso, mudança na lista, pausa e prazo. Uma revisão visual em janela estreita e um piloto com pessoas ainda devem confirmar se a interface e a frequência escolhida são suficientes.
