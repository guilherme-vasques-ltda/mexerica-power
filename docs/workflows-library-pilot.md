# Biblioteca de fluxos

## Percurso do piloto

Abra **Projetos**, escolha um projeto e entre em **Fluxos de trabalho**. Procure uma rotina pelo nome. A sequência de passos, a revisão e as execuções recentes ficam no cartão. Use **Novo rascunho** para começar do zero ou **Novo fluxo** para usar um dos modelos atuais. Na conversa privada de um projeto privado, peça ao Agente para procurar uma rotina existente antes de criar outra. Diga “Salve um rascunho para conferir as vendas, preparar um resumo e aguardar minha aprovação”. Use dados fictícios e autorize apenas as instruções que devem ser reaproveitadas.

Revise o rascunho no projeto. Adicione uma conferência, mova uma etapa com as setas e desfaça a última alteração. **Revisar alterações** mostra a sequência e permite ensaiar a leitura com um exemplo, sem executar etapas. Só salvar mantém o fluxo desligado. Em duas janelas, a segunda edição precisa ser refeita se a primeira já tiver sido salva.

Depois de revisar, ligue a rotina e escolha **Iniciar execução**. Informe mês e cliente só na entrada. Para conferir outro mês, abra o mesmo cartão, mantenha a versão e altere a entrada. A edição nunca modifica a versão de um trabalho que já começou. Se outra janela salvar e ligar uma versão diferente enquanto você prepara a entrada, o início é recusado. Confira os passos atuais antes de abrir outra execução. Uma cópia pede que você escolha outra conversa e fica desligada até você confirmar. A tecla Tab chega aos controles de mover, editar, remover e revisar. Em janela estreita os passos continuam em uma lista.

## Decisão de arquitetura

Manter a biblioteca no projeto e apontar a conversa para a mesma definição. O motor atual já guarda cópias das etapas em execuções abertas, limita concorrência, registra resultados, pede aprovação e revalida acesso ao projeto. Os rascunhos da conversa são privados por padrão. O servidor só grava a mudança de etapas quando a revisão coincide e desliga a rotina editada para que a pessoa revise antes de ligá-la. Somente o autor que ainda pode editar o projeto muda as etapas. O interruptor já existente de Workflows controla o piloto. O servidor divulga a capacidade da biblioteca ao Desktop na resposta da lista.

| Elemento              | Já funciona                                                                                | Próxima decisão                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Biblioteca e conversa | Rotina pesquisável, listagem vinculada à conversa, rascunho pelo Agente em projeto privado | Navegação independente e atalhos de conversa e lateral                                  |
| Quadro em sequência   | Etapas de Agente e aprovação alteráveis por teclado, comparação, desfazer local, cópia     | Estudar edição em conversa da mesma definição e comparar com editor lado a lado         |
| Versão e execução     | Revisão, conflito entre janelas, entradas repetíveis, versões dos trabalhos em curso       | Histórico de versões da própria definição, com restauração como nova revisão            |
| Resultado e falha     | Histórico dos trabalhos, pausa, cancelamento e recuperação do motor atual                  | Garantir ausência de duplicidade quando uma integração não confirmar efeitos            |
| Automação             | Início manual ou pedido na conversa para uma versão ligada                                 | Integrar convites de agenda e eventos ao motor existente, definir atraso e deduplicação |
| Transformação         | Agente e aprovação com prévia sem ações                                                    | Experimentar cálculo controlado e avaliar scripts isolados só depois                    |

O [Codync](https://github.com/leepokai/Codync) orientou a ideia de editar ao lado da conversa e o [OpenBot](https://github.com/openbot-hub/openbot) orientou o recorte do teste de uma etapa e de disparos perdidos. A implementação reaproveita o Mexerica. Não houve cópia do OpenBot, que tem licença não comercial.

## Como conferir a versão e o acesso

Abra a rotina ligada em duas janelas. Na primeira, prepare o pedido de maio. Na outra, mude apenas as instruções de uma etapa, mantendo o título. Compare o texto antigo com o novo, salve e ligue a rotina. Tentar iniciar pela primeira janela precisa resultar em zero execuções. Reabra a versão atual, confira as instruções e inicie uma vez. A nova execução deve registrar a versão atual e as instruções novas.

Na conversa, a listagem devolve a revisão. O Agente informa essa revisão ao iniciar. Se ela mudou, a pessoa deve rever as etapas antes de repetir o pedido. Uma versão editada não inicia sem essa conferência, mesmo em um aplicativo antigo. Fluxos sem edição de etapas continuam aceitando a chamada anterior. Arquivar a conversa ou perder o acesso ao projeto bloqueia novos trabalhos e a entrega de avisos de execução ainda pendentes.

## Como avaliar antes de ampliar

- Repita o ensaio de duas execuções de uma versão com entradas diferentes, primeiro em um projeto de teste privado. Compare os relatórios. Em seguida, trabalhe a partir de duas janelas na mesma versão e verifique que só uma grava.
- Use três linhas fictícias de vendas, uma sem preço. A prévia apenas mostra a configuração. No teste pelo motor, instrua o Agente a parar a linha inválida sem criar propostas. Confira a prova na aprovação e compare com os dados iniciais.
- Meça minutos até o primeiro rascunho utilizável, ajustes para o segundo uso e consumo informado pelo cartão. Não some economia de tempo antes de observar os dois caminhos. Compare a experiência com a lista de etapas no teclado e em janela estreita.
- Condições para ampliar. Nenhum efeito ao salvar, nenhum envio repetido, nenhuma cópia de acesso e nenhum resultado de uma versão sobrescrito por outra. Ainda faltam testes de campo sobre agendamento e eventos, histórico de versões da definição e comparação de tempo com pessoas usando a rotina.
- Antes de habilitar script escrito por Agente, provar limites de tempo e custo, entradas e saídas conferíveis, isolamento sem rede ou credenciais por padrão e proteção contra repetição de efeitos. O piloto não executa scripts livres.

A interface piloto está no Desktop. O servidor continua atendendo clientes que não anunciam a biblioteca. iOS, Android, extensão e CLI não ganharam o quadro nem a entrada da biblioteca.
