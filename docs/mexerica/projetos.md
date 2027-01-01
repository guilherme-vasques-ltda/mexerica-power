# Projetos com repositórios do GitHub

No Desktop, escolha **Mexerica Cloud** em **Destino** antes de enviar a primeira mensagem de um Trabalho. A opção aparece quando o servidor confirma a disponibilidade. O Trabalho continua no projeto e usa uma pasta própria no Mexerica Cloud. Os anexos escolhidos viajam com o pedido. Se o envio falhar, o rascunho e o destino escolhido ficam na caixa.

**Automático** prevê o destino antes do envio. Prefere usar as horas de Mexerica Cloud da equipe quando a conta e o projeto podem usá-las. Quando isso não é possível e a consulta confirma um Agente pronto deste computador, prevê esse Agente. Se o destino mudar na conferência final, revise a nova previsão e envie de novo. Use a escolha manual para enviar a outro computador autorizado ou para trabalhar com uma cópia ou um plano. Na pasta principal com requisitos de um pacote, Automático usa um Agente deste computador e confere os requisitos antes de enviar. Quando não houver confirmação do envio anterior, repita o mesmo rascunho para conferir.

Na lista de **Trabalhos**, consulte o saldo de horas da equipe e abra seus Trabalhos no Mexerica Cloud. **Pausar** coloca um computador ocioso em repouso. **Retomar** liga o computador e usa as horas da equipe após a confirmação. A consulta de estado é só leitura. O servidor vem com a criação de computadores no Mexerica Cloud desligada.

Um projeto reúne os repositórios do GitHub de um sistema, cada um numa branch, junto com as instruções da equipe para trabalhar nele e a definição de quem pode vê-lo. Uma tarefa ou um Bot aberto dentro do projeto já sabe quais repositórios usar. O agente clona ou atualiza esses repositórios no computador em que roda e segue as instruções do projeto.

Esta página trata do projeto da equipe, que fica no servidor. A [memória de projeto](memoria-de-projeto.md) é outra coisa: notas e decisões privadas, guardadas num computador. Os dois convivem. A unificação está planejada na MEP-501.

## Antes de começar

- O GitHub App do Mexerica precisa estar instalado na conta ou organização dona dos repositórios. Um administrador da equipe faz a instalação nas configurações da equipe.
- A lista de repositórios mostra só os que a instalação alcança. Para ver outros, mude o acesso do app no GitHub.

## Criar e editar

No Desktop, selecione um trecho em uma conversa particular sua e escolha **Criar projeto**. Dê nome ao projeto, descreva o objetivo e revise as decisões. **Adicionar outro** volta à conversa para marcar mais um trecho, e **Remover** tira uma decisão do rascunho. Confira **Só eu** antes de criar. A conversa do novo Agente abre com o objetivo e as decisões confirmadas. O histórico, os anexos e os participantes ficam na conversa de origem.

- **Desktop:** em **Tarefas → Adicionar projeto → Projeto do GitHub**, ou na engrenagem do grupo do projeto.
- **Android e iPhone:** em **Tarefas → Projetos**.

| Campo                  | O que é                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nome                   | Até 80 caracteres. Define a pasta `~/Mexerica/<nome>` em cada computador. A pasta é fixada na criação, então um projeto renomeado não muda de pasta      |
| Repositórios do GitHub | Até 20, cada um com a sua branch. A branch é validada como o git aceita                                                                                  |
| Instruções do projeto  | Até 8.000 caracteres. Valem para toda tarefa e todo Bot do projeto, ao lado das instruções da equipe. O `AGENTS.md` de cada repositório continua valendo |
| Pasta no Drive         | Só no Desktop, em servidor com o Drive da equipe ligado. Um atalho para uma pasta do Drive da equipe                                                     |
| Quem vê                | **Toda a equipe**, **Só eu** ou **Pessoas que eu escolher**                                                                                              |

Quem criou o projeto ou um administrador que o vê pode mudar ou apagar. Apagar um projeto não apaga conversas nem os clones já baixados. Se ele tem um [Bot próprio](#bot-do-projeto), esse Bot e os trabalhos que ele abriu são arquivados, mesmo os que ainda estão em andamento. Os outros trabalhos e Bots continuam, sem o projeto.

### Pasta no Drive

Quem pode editar o projeto escolhe uma pasta já existente do Drive da equipe, troca ou remove o atalho e salva. Quem vê o projeto usa **Abrir pasta** para consultá-la na vista de leitura do [Drive](drive.md).

- O atalho guarda só o caminho. Ele não cria, move nem compartilha nada, e não dá acesso: ao abrir, o servidor confere o acesso da própria pessoa ao Drive.
- Se a pasta for renomeada ou esvaziada, a página avisa. Escolha outra ou remova o atalho.
- O atalho não acompanha a pasta. Se outra pasta passar a usar o mesmo caminho, ele abre essa outra.
- Pastas pessoais, de grupos e de Bots não podem ser escolhidas. Os Bots do projeto não recebem a pasta.

## Bot do projeto

No Desktop, cada projeto privado (**Só eu**) tem **um Bot só dele**. Quem criou o projeto abre **Projetos**, escolhe o projeto e cai direto no chat desse Bot. O topo mostra o nome do Bot e o do projeto.

- **Um por projeto:** o Bot nasce na primeira vez que o projeto é aberto e é sempre o mesmo depois. Abrir de novo, em outra janela ou em outro computador, não cria outro. Um projeto que já existia ganha o Bot sem mudar o cadastro nem os repositórios ligados.
- **Só em projeto privado:** projeto visto pela equipe ou por pessoas escolhidas abre na página de grupos, como antes, também para quem criou. Se um projeto privado passa a ser visto por outros, o Bot e a conversa ficam guardados, só da pessoa, e voltam quando o projeto volta a ser privado.
- **Repositórios:** o Bot e os Trabalhos que ele abre alcançam pelo Mexerica só os repositórios do projeto que estão ligados para Bots. Sem nenhum, a tela avisa que não há código para trabalhar.
- **O que ele não recebe:** conexões, memórias e áreas pessoais de quem criou o projeto, e as notas do projeto. As memórias da equipe valem para ele como para os outros Bots.
- **O que ele enxerga:** as conversas do próprio projeto. Pesquisa, listas e histórico mostram a ele, e aos Trabalhos que ele abre, só o que é desse projeto.
- **Sem outros Bots:** ele abre Trabalhos, que ficam no projeto, mas não cria outro Bot. Quem cria Bots é a pessoa.
- **Fica no projeto:** ele não aparece na lista geral de Bots e não pode ser movido, compartilhado, arquivado nem virar tarefa enquanto o projeto existe. Avisos automáticos do GitHub e do Linear e a BERGA não passam trabalho para ele.
- **Nome:** é o do projeto e acompanha a mudança de nome, a menos que a pessoa tenha dado outro.
- **Projeto apagado:** o Bot e os Trabalhos que ele abriu são arquivados, mesmo os que ainda estão em andamento, e a confirmação avisa antes, também no iPhone e no Android. As conversas ficam com a pessoa, que pode ler, restaurar ou apagar. Se a exclusão for interrompida, o servidor termina o que faltou, sem apagar conversas.
- **Sem IA na equipe:** a tela diz o que falta e leva às configurações.

### Trabalhos

Ao lado do chat, **Trabalhos** lista o que está em andamento no projeto, com pesquisa e filtro. Escolher um abre o chat dele no lugar do chat do Bot, e a seta **Voltar** retorna à lista como estava. No chat do Bot, a mesma seta sai do projeto. Só abre ali um Trabalho do próprio projeto. Se ele não é desse projeto, ou deixou de ser, aparece a lista.

| Grupo              | Quando                                                                    |
| ------------------ | ------------------------------------------------------------------------- |
| **Esperando você** | Falta uma resposta, um login ou uma aprovação sua                         |
| **Deu erro**       | Falhou antes de terminar                                                  |
| **Fazendo**        | Está rodando agora                                                        |
| **Em revisão**     | O Bot terminou a parte dele. Fica aqui até a pessoa marcar como concluído |
| **Parado**         | A pessoa parou, foi interrompido ou foi adiado                            |
| **Pronto**         | A pessoa marcou como concluído. Começa fechado                            |

**Grupos**, no pé da lista, abre a página de grupos.

### Contexto

- **Visão geral:** repositórios, instruções, regras e as últimas notas.
- **Wiki:** as notas e os entregáveis do projeto. O Bot do projeto não lê as notas sozinho.
- **Regras:** até 30, com até 400 caracteres cada. Cada regra abre sozinha, com o caminho de volta para **Regras** no topo. As **em uso** vão para todas as conversas do projeto enquanto ele é privado. Os **rascunhos** ficam separados e não chegam a Bot nenhum. Uma regra nunca dá um acesso que a conversa não tinha. Só quem criou o projeto vê e muda as regras: se ele passa a ser visto por outros, elas ficam guardadas, sem valer, e o servidor não envia o texto a mais ninguém.

Em janela estreita, aparece uma tela por vez, e **Voltar** sobe um passo.

### O que ainda não tem

- iPhone e Android continuam com a tela de projetos de antes.
- A lista não mostra trabalho enviado sem confirmação nem trabalho na fila, porque o app ainda não recebe esses sinais.

## Trabalhar no projeto

- **Nova tarefa:**
  - No Desktop, o **+** do grupo abre uma tarefa no projeto. Quando ela roda neste computador, a pasta de trabalho é `~/Mexerica/<projeto>`.
  - No celular, use **Nova tarefa neste projeto**.
  - Na primeira mensagem, o agente confere cada repositório: clona o que falta, na branch do projeto, e busca as novidades do que já existe, sem mexer em alterações locais. Se faltar acesso a um repositório, ele diz qual e não troca de conta.
- **Bots:** no menu do Bot, **Projeto** coloca ou tira o Bot de um projeto. Um Bot com quem outras pessoas conversam (público, de canal, com convidados ou aberto para a equipe responder) só entra em projeto que a equipe toda vê.
- **Barra lateral:** cada projeto vira um grupo no topo de **Tarefas**, com as tarefas abertas nele.

## Conferir uma execução no Desktop

Abra **Fluxos de trabalho** no projeto. Ao lado da data de cada execução encerrada, **Tempo total** inclui a fila e as esperas por decisões. Se não houver horários válidos, o tempo fica oculto.

Na etapa concluída de um Bot, clique em **Ver resultado** para ler o resumo e a hora do registro. Por exemplo, volte à conferência de 42 inscrições para entender por que só 38 vagas foram confirmadas. O resumo pode ser abreviado. Ele registra o que o Bot informou e, por si só, não confirma a entrega de um arquivo.

**Resultado retido** preserva a privacidade. Uma etapa também pode ter terminado sem texto ou sem um registro disponível, especialmente em execuções antigas. Um cancelamento continua valendo se o Bot responder depois. Se precisar repetir uma parte, confira os novos resultados antes de aprovar. Quando as etapas originais estiverem indisponíveis, clique em **Tentar de novo**.

Na Caixa de entrada, **Precisa de atenção** indica **Resultado retido** quando a aprovação revisa uma etapa cujo resultado foi retido. Use **Abrir fluxo de trabalho** para conferir a execução.

## Preservar um comentário na revisão

Em **Gerenciar worktree → O que o Agente mudou**, clique em uma linha para comentar. Com Shift, estenda a seleção sem limpar o que você já escreveu. **Atualizar** preserva o campo quando a comparação continua igual. Se o trecho ficar indisponível ou a comparação mudar, copie o texto em **Rascunhos** e escolha em qual linha quer colá-lo. O texto fica no painel aberto. Use **Adicionar comentário** para colocar o comentário no campo de mensagem antes de enviar.

## Pela CLI

```bash
mexerica projects                                 # lista os projetos que você vê
mexerica projects "Loja Bling"                    # mostra pasta, repositórios, branches, instruções e, em projeto privado, as regras em uso
mexerica exec --project "Loja Bling" "Rode os testes da API"
```

`--project` vale só para uma tarefa nova. O nome ou o id é procurado entre os projetos que você vê. Um servidor sem projetos responde que eles não estão disponíveis.

## Compatibilidade

O servidor anuncia os projetos em `GET /teams/:teamId/mexerica-projects/capabilities` (`{ projects: 1, botProjects: 1 }`).

- Um app novo ligado a um servidor antigo recebe 404 e esconde tudo.
- A pasta no Drive é anunciada com `projectDriveFolder: 1`. Sem isso, o app esconde o campo e não o envia. Um app antigo que salva o projeto mantém a pasta escolhida.
- O Bot do projeto é anunciado com `projectBot: 1` e as regras com `projectRules: 1`. Sem isso, ou em projeto que não é privado, abre a página de grupos e nenhum Bot é pedido. Um app antigo que salva o projeto mantém as regras.
- Um app antigo ligado a um servidor novo continua como antes. As tarefas que ele abre ficam sem projeto.

## Privacidade e dados

- Os projetos ficam na coleção `mexerica_projects`, registrada para exclusão.
  - Quando a equipe é apagada, os projetos dela vão embora.
  - Quando uma conta é apagada, somem os projetos privados e só de membros criados por ela, o nome dela sai das listas de membros, e os projetos da equipe ficam, sem o autor.
- Os nomes dos repositórios, as branches e as instruções entram no contexto do agente das tarefas e dos Bots do projeto. Não ponha segredos nas instruções.
- O token do GitHub não fica no projeto. O agente pede um token curto ao servidor, pelo mesmo caminho de sempre.

### Esperar uma confirmação assinada

Em **Fluxos de trabalho**, use **Aguardar confirmação** quando a função estiver ativa no servidor. Escolha uma automação por webhook assinado da pessoa que criou o Fluxo, informe o acontecimento esperado e defina o prazo. Ao iniciar, informe a referência exata do pedido. A integração inclui, além da referência, a execução, a etapa e a tentativa informadas no detalhe da execução.

Por exemplo, o pedido fictício 482 começa a esperar às 9h. Você pausa e retoma às 9h10. A confirmação antiga que chega às 9h12 fica registrada na primeira tentativa. A espera iniciada às 9h10 continua com seu próprio prazo. Quando chega o aviso da tentativa atual, a etapa avança uma vez, ainda que o aviso seja reenviado.

O histórico mostra quando o aviso chegou e, se foi usado, quando liberou a etapa. Um aviso antecipado pode ser guardado para a espera correspondente desde que ainda seja válido quando a etapa começa. Se faltar a identificação de uma tentativa, a etapa pausa para conferência. Use **Retomar** para iniciar outra espera. Para continuar por decisão sua, pause a etapa e selecione **Pular etapa**. **Cancelar execução** encerra a espera. Um aviso tardio ainda pode aparecer no histórico, mas a decisão permanece. Se houver outra etapa de aprovação humana, uma pessoa ainda precisa respondê-la.

A entrega usa a autenticação do webhook assinado já configurado. O corpo da confirmação identifica o tipo `mexerica.workflow.confirmation.v1` e contém `deliveryId`, `event`, `request`, `runId`, `stageKey`, `attempt`, `round` e `expiresAt` em formato ISO com fuso UTC. Use o mesmo `deliveryId` ao reenviar. A primeira tentativa e a primeira rodada usam zero nesse contrato. Nenhuma parte do conteúdo bruto de um aviso aparece no histórico.

## Experimentar duas soluções no computador

Para comparar duas versões de uma página, escolha uma cópia isolada de um único repositório. Escreva o primeiro pedido, marque **Enviar dois pedidos em cópias separadas** e escreva o segundo. Por exemplo, peça uma página que comece pelo preço e outra que comece pelos benefícios. Use só texto, sem anexos ou plano prévio. Os dois pedidos usam o mesmo agente escolhido e podem ter custos separados.

Se já salvou um comando de verificação que termina sozinho, selecione-o em **Executar antes de iniciar cada cópia**. Ele será executado em cada pasta. Escolha apenas comandos que conhece. Se a verificação falhar, confira o rascunho e as pastas antes de tentar outra vez. Nenhum pedido deve sair de uma dupla enquanto falta preparar uma das cópias.

Abra as duas conversas na central de cópias. Compare o resultado e confira se o original mudou antes de incorporar uma versão. Se apenas o segundo pedido falhar ao abrir, confira a primeira conversa e repita só o segundo. Não há publicação automática.

## Conferir antes de distribuir

Na conversa particular com o Berga, peça “Mostre antes de enviar o que cada especialista vai receber”. Confira o destinatário, a ordem e o pedido no cartão. Para corrigir, recuse e explique o ajuste na conversa. Não aprove um pedido incompleto. A confirmação vale para distribuir o trabalho. Publicação, exclusão ou pagamento seguem sujeitos às próprias permissões.

## Recuperar arquivos de outro computador

Com os dois computadores conectados à sua conta, abra **Últimas alterações no outro computador** na conversa. Confira os arquivos da última resposta guardada naquele computador. Selecione os que devem voltar à versão anterior e confirme. Uma mudança de acesso, arquivo ou rodada pode exigir nova conferência. A recuperação usa as versões que o aplicativo guardou naquele computador. Ela pode alterar os arquivos no local original e não desfaz mensagens ou ações em outros serviços. Não restaure o disco inteiro para desfazer uma resposta.

### Conferir cópias e recuperar versões

Em **Comparar versões**, o aviso de mudança do original compara a versão salva de origem com a usada para criar a cópia. Confira também os arquivos ainda sem salvar. Quando há duas cópias disponíveis, o Conselho do Berga está ativo e os trabalhos estão parados, use **Pedir conselho**. Descreva cada proposta com suas palavras. A prévia inclui contagens de alterações. Os arquivos e conversas não são anexados. Confira os participantes e os limites antes de confirmar.

Na transferência de projeto, marque só os arquivos necessários. Arquivos grandes, links e formatos de credenciais reconhecidos ficam de fora. Confira a seleção mesmo assim. Se a conexão cair, repita a transferência e use apenas a pasta indicada na confirmação. O destino pode guardar uma pasta incompleta da tentativa anterior.

Em **Últimas alterações no outro computador**, desmarque os arquivos criados na última resposta para salvar as versões anteriores dos demais. Se o outro aplicativo oferecer a opção, escolha **Salvar versões anteriores em Downloads no outro computador**. A cópia fica lá, em um arquivo compactado, sem substituir o projeto. Selecione até 100 arquivos e 25 MB por vez. **Desfazer** continua alterando os arquivos no lugar.
