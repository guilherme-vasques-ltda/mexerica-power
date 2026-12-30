# Trabalho e uso registrados dos Agentes

No Desktop, abra o menu do perfil no pé da barra lateral e vá a **Uso de recursos dos Agentes**. Em **Trabalho e uso registrados**, escolha o mês e o Agente. O mês usa o fuso do computador. A página mostra a data da consulta e considera os trabalhos da sua conta na equipe aberta.

- **Últimas conclusões registradas no mês** conta cada trabalho uma vez quando o relato mais recente ainda diz que ele está concluído e foi registrado no mês selecionado. A linha distingue os trabalhos que vieram de meses anteriores.
- **Trabalhos criados no mês e concluídos até hoje** acompanha os trabalhos com relato criados naquele mês, mesmo que tenham terminado depois. Ao chegar um registro de reabertura, o trabalho deixa de aparecer como concluído até receber outra conclusão.
- **Ajuda registrada** indica uma aprovação ou recusa humana identificada na conversa até o último relato de conclusão. Os outros casos ficam em **Sem dados suficientes sobre ajuda**. O sinal disponível vem de cartões respondidos depois do prazo que ainda guardam a escolha explícita. Esses cartões podem ser removidos depois de sete dias. O registro vincula a intervenção à conversa, sem identificar a execução específica. Perguntas encerradas, aprovações no prazo, correções, revisões e ajuda fora do app têm lacunas de histórico ou de vínculo temporal.
- **Autoria indefinida** inclui trabalhos sem vínculo claro com um Agente ou com vínculos conflitantes. O relatório mostra totais pessoais e nomes dos seus Agentes, sem títulos de trabalhos.
- **Custo de uso registrado** mostra o valor dos eventos medidos e com preço em USD para a sua conta, vinculados aos Agentes, junto da quantidade de registros sem preço. Custos fixos da equipe, eventos sem vínculo com um Agente e gastos externos ficam fora. Não há conversão de moeda.

O trabalho direto guarda apenas o relato mais recente. O caminho delegado também guarda relatos individuais, porém a fonte comum usada pela página é o relato recente de cada conversa. Um novo relato pode substituir o anterior, inclusive depois da virada do mês. Os números descrevem os relatos disponíveis na data da consulta. O histórico disponível não permite confirmar o total real de encerramentos em meses anteriores, nem calcular uma taxa retrospectiva ou economia. Se a busca ultrapassar o limite de leitura, a página omite as contagens.

Para interromper o diagnóstico em um servidor próprio, use `MEXERICA_WORK_USAGE=false`. O monitor local de CPU e memória tem seu próprio controle. A página descarta a seleção de mês e Agente ao fechar. No iPhone, Android, extensão e CLI o diagnóstico ainda não está disponível.

## Reconciliação fictícia

Fuso da amostra: `America/Sao_Paulo`. A última leitura de dezembro ocorre em 31/12 às 23h59 no horário local. Os 10 trabalhos do mês têm relatos de andamento ou conclusão. Os identificadores abaixo rotulam a amostra e os testes, sem identificar contas ou conversas reais.

| Trabalho | Criado   | Último registro em dezembro                                       | Entra nas conclusões de dezembro | Entra nos criados em dezembro e concluídos até a consulta |
| -------- | -------- | ----------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------- |
| old-1    | Novembro | Concluído, direto                                                 | Sim                              | Fora do grupo                                             |
| old-2    | Novembro | Concluído, direto                                                 | Sim                              | Fora do grupo                                             |
| old-3    | Novembro | Concluído, direto                                                 | Sim                              | Fora do grupo                                             |
| new-1    | Dezembro | Concluído, direto, com aprovação registrada                       | Sim                              | Sim                                                       |
| new-2    | Dezembro | Concluído, delegado                                               | Sim                              | Sim                                                       |
| new-3    | Dezembro | Concluído, delegado                                               | Sim                              | Sim                                                       |
| new-4    | Dezembro | Concluído, delegado                                               | Sim                              | Sim                                                       |
| new-5    | Dezembro | Concluído, delegado                                               | Sim                              | Sim                                                       |
| new-6    | Dezembro | Concluído, delegado, autoria indefinida por vínculos conflitantes | Sim                              | Sim                                                       |
| new-7    | Dezembro | Em aberto na consulta                                             | Não                              | Não                                                       |
| new-8    | Dezembro | Em aberto na consulta                                             | Não                              | Não                                                       |
| new-9    | Dezembro | Em aberto na consulta                                             | Não                              | Não                                                       |
| new-10   | Dezembro | Em aberto na consulta                                             | Não                              | Não                                                       |

- A primeira consulta mostra **9 conclusões**, das quais **3** são de antes do mês. Das **10** criadas em dezembro, **6** têm conclusão. Entre as 9, há **1** com ajuda registrada, **8** com evidência insuficiente e **1** com autoria indefinida. Ao filtrar o Agente com vínculo confirmado, os dois resultados ficam **8** e **5 de 9**.
- `new-7` termina em **01/01 às 00h00** locais, ou **03h00 UTC**. Na leitura de janeiro, dezembro fica com **9** últimas conclusões no mês e o grupo criado em dezembro passa a **7 de 10**. Janeiro tem **1** conclusão, vinda de um mês anterior.
- Quando `new-1` reporta reabertura em dezembro, as contagens caem para **8** e **5 de 10**. O novo relato de conclusão no mesmo mês restaura **9** e **6 de 10**, sem contar duas vezes.
- No mês vazio inexiste grupo de trabalhos criados para comparar. No teste do endpoint com MongoDB, somente os eventos com vínculo autorizado entram nos valores. Dois eventos com preço somam **USD 3** e um está sem preço. Uma despesa sem Agente, despesas de outras contas ou equipes, despesas de Agentes privados de outras pessoas e eventos além da virada ficam fora.
- Em uma amostra de cálculo separada, 12 trabalhos de 30 minutos a R$ 100 por hora equivaleriam a R$ 600. Revisão e correção de 9 minutos por trabalho equivaleriam a R$ 180. Com R$ 90 de gastos, a diferença seria R$ 330. Este exemplo é aritmético. A estimativa dependeria de premissas revisáveis, moeda, período e custo completo, e poderia resultar em valor negativo.

A amostra fecha para o diagnóstico de registros disponíveis. A decisão é seguir com o diagnóstico e manter a estimativa desligada. O próximo ponto de decisão exige histórico de transições, cobertura verificável de ajuda por origem, autorização para cada valor e custos completos com separação de despesas compartilhadas.

Os testes estão em [reconciliação](../../apps/backend/src/mexerica/work-usage/work-usage.test.ts) e [autorização e custos](../../apps/backend/src/mexerica/work-usage/work-usage.mongo.test.ts).
