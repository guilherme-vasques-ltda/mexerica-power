# Computadores, pastas isoladas e navegador

Parte do design system. Princípios, cores e checklist: [DESIGN.md](../DESIGN.md).

## Agente compartilhado no celular

Se faltar a ferramenta, mostre **Indisponível** na lista de membros e explique que o computador está conectado. Oriente o dono a trocar de ferramenta. Para outra pessoa, indique quem pode ajudar. Reserve a faixa de computador desconectado para uma desconexão.

## Agente indisponível no Desktop

Se o computador conectado informar a lista de ferramentas e faltar a ferramenta escolhida, mostre **Indisponível** junto ao nome dela. Mantenha a opção de tentar novamente ou trocar a ferramenta. Preserve os estados de computador desconectado e de Box em pausa. Não exiba diagnósticos internos na faixa da conversa.

Para um Agente compartilhado, a lista de membros explica que o computador está conectado e a ferramenta está indisponível. Oriente o responsável a trocar a ferramenta e os demais membros a pedir ajuda a ele. Mantenha os detalhes técnicos privados.

## Login do terminal no Desktop

Ao adicionar uma ferramenta neste computador, mostre **Usar o login deste computador** como ação secundária se houver um login compatível disponível. Antes do botão, avise que alterar o login pode afetar tanto o terminal quanto a ferramenta. O aviso e o botão podem ocupar linhas separadas. Mantenha o fluxo normal de entrada e não mostre a opção para um computador remoto. Só vincule após o clique e a nova conferência da sessão e do arquivo. Se a conferência falhar, retome o login normal.

## Tela remota do Mac

Se o Mac recusar a abertura, mostre no Desktop, no iPhone e no Android o motivo conhecido no idioma da pessoa. Diferencie a parada manual da falta de permissão para gravar a tela ou usar a acessibilidade. Preserve o aviso genérico quando não houver um motivo reconhecido.

No iPhone e no Android, use o mesmo aviso na prévia e na tela cheia. Ao encerrar a conexão, libere o controle, as teclas e o acesso à área de transferência. Mantenha o botão para tentar de novo.

Quando a pessoa encerra o compartilhamento no Mac, desconecte todos os visualizadores. Ao tentar reabrir durante os dois minutos seguintes, explique a espera. Uma falha de captura encerra apenas a conexão afetada e permite nova tentativa.

## 5.9 Parar Agentes na barra do topo

`mexerica/computer-use/ComputerUseControl.tsx`, na barra do topo do Desktop, antes do indicador de diagnóstico. Não aparece quando nenhum Agente usa o computador.

- Com um Agente usando a tela, os apps ou o terminal neste computador no último minuto: botão `ghost` `sm` "Parar Agentes", com a mão (`Hand`) em `text-warning`. Ele para todos os Agentes aqui e corta o que já foi pedido.
- Parado: `role="status"` com o ícone `CirclePause` em `text-warning`, o texto "Agentes parados neste computador" e o botão `secondary` `xs` "Retomar".
- Retomar existe só no próprio computador. O celular e o Agente nunca retomam.
- Falha ao parar ou retomar vira `toast.apiError`. A explicação longa fica no `Tooltip`, nunca em `title=`.

## Painel de ferramentas do Desktop

Em **Nova aba**, os favoritos reais vêm primeiro, em grade adaptável. Abaixo ficam até seis recentes, os atalhos do espaço de trabalho, **Avançado** (computador disponível, terminais e monitoramento) e os grupos de conexões. Avançado começa recolhido. A preferência de cada grupo vale por equipe. A estrela altera os favoritos da conta na equipe, sem fixar uma sessão de computador ou terminal da IA.

A busca inclui grupos recolhidos, histórico do painel e endereços. Setas percorrem resultados, Esc limpa a busca e Ctrl ou ⌘ com clique ou Enter pede outra aba. Cada painel controla seu próprio foco.

A faixa mantém **+** e a contagem fora da rolagem. As abas inativas cedem espaço primeiro, com nome completo no menu e controles de som, iPhone e fechamento acessíveis. O contador lista as abas e permite duplicar a ativa, fechar as outras e reabrir a última disponível. Com foco no título, setas seguem a direção visual, Shift com seta reordena, Home e End vão às pontas e Delete fecha.

## 5.20 Som por aba no navegador

O navegador embutido do Desktop usa `IconButton` com `Volume2` ou `VolumeX` na barra e, quando uma aba está silenciada ou reproduz som, também na faixa de abas. A faixa reserva o espaço do botão para o título não mudar de largura e mantém o indicador de iPhone e o botão de fechar em posições separadas. O botão tem foco visível, nome acessível estável e estado pressionado quando silenciado; a dica e o menu da aba dizem **Silenciar aba** ou **Ativar som da aba**.

Abas pessoais começam com som liberado. Abas que um Agente abre começam sem som, incluindo as janelas filhas. O controle vale só para a aba e, quando aberta por um Agente, para suas janelas filhas. A escolha dura até fechar a aba, mesmo ao recarregar a página ou ao restaurar a aba numa nova sessão do Desktop. Não muda o som de voz ou de chamadas.

## Telas (seção 6)

**Mexerica Cloud** (`mexerica/computers/`): em Computadores, o Box vinculado usa o mesmo catálogo, mas suspensão substitui o estado do host e esconde ações e medidores; não há exclusão ou retomada genérica. O cartão comercial existe apenas na prévia local: preço mensal com código de moeda, região, tamanho e aviso de que IA não está incluída. A confirmação usa o modal comum. Uma alteração fecha o modal e pede nova revisão; falta de vaga, pagamento, ativação, renovação e saída nunca oferecem uma segunda compra enquanto há pedido. Nas telas móveis, o Box vinculado aparece em modo de leitura, sem ação comercial.

Espera em degraus com falha acionável (Desktop, `mexerica/computers/box-wake-phase.ts` e `BoxWake.tsx`, no cartão do Box): quando a espera depende de algo de fora que costuma demorar (acordar um Box pausado), o texto muda pelo tempo, não por nova chamada, e o tempo conta desde o clique, também enquanto o servidor ainda não aceitou o pedido. Se o pedido é recusado, o cartão volta ao estado da lista e mostra o erro. Até 15 s, o verbo da ação ("Retomando…"); de 15 s a 2 min, "Está demorando mais que o normal…"; a partir de 2 min, "Não foi possível acordar" sem spinner e com **Tentar de novo** (`secondary` `sm`, ícone `RotateCcw`). O spinner só gira nos dois primeiros degraus. Falhar na tela não encerra o acompanhamento: se a coisa volta depois, o cartão mostra que voltou. Tentar de novo recomeça os degraus e não repete o trabalho já em andamento. Repouso normal nunca é chamado de "offline".

- Uso de recursos dos Agentes (`mexerica/resource-monitor/`): abre como página pelo item com o ícone `Activity` no menu do perfil (as iniciais, no pé da barra lateral), logo acima de Estatísticas. A busca filtra nome de trabalho ou Agente. A tabela põe os maiores valores de memória primeiro; o cabeçalho permite alternar para CPU e anuncia a coluna ordenada. Os números são tabulares e uma leitura ausente não vira zero. A seleção usa `Checkbox`, com a contagem perto de **Parar trabalhos** (principal) e **Encerrar trabalhos** (secundário). Só **Encerrar trabalhos** abre a confirmação do sistema, com Cancelar como padrão, a contagem e o aviso sobre trabalho em andamento.
- Simulador de celular no painel lateral (`mexerica/mobile-simulator/MobileSimulatorPanel.tsx`), aberto pelo menu da conversa de projeto e desligável em Ajustes › Aparência: sem nenhuma das ferramentas, `EmptyState` com ícone `Smartphone` de 36 px, o nome da função, uma frase do que faz e as linhas do que instalar (`role="status"`, cor do texto do vazio) com "Tentar de novo". Com uma ferramenta pronta, a falta da outra vira uma linha: `text-secondary` quando o sistema não tem como (iPhone fora do Mac) e `role="alert"` com `text-status-danger` quando falta instalar. O aparelho se escolhe num `AppSelect` com o nome e o estado em palavras ("Pixel 9 · Desligado") e, embaixo, o sistema ("iPhone · iOS 27.2"). Ações com verbo: "Ligar" (primário), "Desligar" só no que este painel ligou, "Abrir no Simulator" no iPhone no Mac e Claro/Escuro em botões `ghost` com `aria-pressed`. A tela do aparelho fica centralizada, até 288 px de largura, com borda `line-control` e raio 2xl, numa visão ao vivo a 3 quadros por segundo que mantém o último quadro enquanto o próximo carrega e para sozinha quando o painel ou a aba não estão visíveis, quando a janela está sem foco há mais de 30 segundos ou quando o aparelho está desligado; só a pausa por inatividade mostra a linha "Pausado" (`role="status"`, `text-tertiary`) com o botão `ghost` "Retomar". Depois de 3 falhas seguidas a visão para, mostra o erro em toast uma vez e oferece "Tentar de novo". No Android, tocar na imagem envia um toque nas coordenadas do aparelho e a barra abaixo da tela traz "Voltar", "Início", "Girar", o campo "Digitar texto" com "Enviar" e, só depois de uma tentativa inválida, a dica "Use letras, números, espaços e . , @ _ -". No iPhone a barra some e fica a linha "Para tocar e digitar no iPhone, use Abrir no Simulator." (`role="status"`, `text-tertiary`). Erro de ação vira toast com frase escrita à mão; a aba fica dentro de um error boundary próprio, para a falha do simulador nunca derrubar o chat.

Registro de atividade (o que um Agente fez no computador, `mexerica/local-activity/ActivityRow.tsx`): cada linha é uma frase em linguagem da pessoa ("O Agente Mike abriu um site no navegador (capy.ai)"), com um ícone de 16 px pelo tipo (navegador, controle do computador, Cofre, arquivos, terminal), quem pediu ("Pedido por: Você") e o resultado em palavras com `StatusBadge` ("Feito", "Terminou com erro", "Não feito: motivo curto", "Sem detalhes"). O que não chegou a rodar é dito como pedido ("pediu para…"). O comando gravado fica recolhido em "Ver detalhes técnicos". Nome de computador que parece nome de rede é mostrado como palavras (`friendlyComputerName`, em `mexerica/computers/computer-name.ts`), sem mudar o nome gravado.

**Agente Manutenção** (`mexerica/specialists/MaintenanceDialog.tsx`): fica fora da lista de Agentes. Abre por **Ver espaço**, no aviso de disco e no cartão do Mac da própria pessoa em Computadores, num `Modal` de 520 px. Mostra uma frase do que ele faz, o espaço livre em 15 px e os itens em três grupos com título, motivo em 12 px `text.tertiary`, idade e ganho ("até 3 GB") em números tabulares: "Dá para refazer", "Em uso recente" e "Só você decide". Mede ao abrir quando a última análise tem mais de 10 minutos, com os gomos de `BotMotion`, o aviso de que pode levar alguns minutos e "Lugares medidos: 9 de 39"; a lista cresce enquanto mede, sem limite de tempo, e fechar a janela para a medição. "O que ele fez" fica recolhido, com data e quem pediu. O `Switch` desliga o Agente; desligado, a janela diz isso e não mede. Conversas, cópias de projetos (worktrees), pastas de trabalho e outros arquivos de Codex, Claude, Capy, Devin e Cursor são itens separados; sob a idade, em 12 px `text.tertiary`, vem quantos há, quantos estão parados e, nas pastas, uma linha por consequência: "Com trabalho que só existe neste Mac", "Sem cópia conhecida em outro lugar" e "Não deu para conferir". Os termos do Git ficam em **Ver detalhes**, recolhido. No próprio Mac medido, ele lista as pastas com trabalho só ali; em outro aparelho, diz para abrir lá. Esses nomes não vão ao servidor nem ao Berga. No chat, a análise terminada do Berga vira um cartão `surface.raised` (`SpaceCard.tsx`) sob a resposta, com "Espaço em {Mac}" e o botão **Ver espaço**, que abre esta janela. No próprio Mac medido, os caches e compilações que as ferramentas refazem sozinhas e estão parados há mais de 5 dias ganham um `Checkbox` já marcado, antes do nome; os outros itens alinham sem caixa. Quando só parte do lugar está parada, uma linha em 12 px diz "Sem uso há mais de 5 dias: até 2 GB". O rodapé ganha **Liberar até {tamanho}** como ação principal, e Fechar vira `secondary`; ela abre a confirmação do sistema, com o nome e o tamanho de cada item marcado e Cancelar como padrão. Enquanto remove, os gomos de `BotMotion` e "Removendo o que você aprovou". No fim, um recibo com borda `line-control` (`role="status"`) diz o que saiu, o espaço livre antes e depois e, em 12 px, o que ficou e por quê; a lista é medida de novo e a remoção entra em "O que ele fez". Em outro aparelho não há caixas: a janela diz em qual Mac abrir.

## Central de pastas isoladas (Configurações › Este computador)

Lista somente de leitura (`mexerica/project-workspaces/IsolatedCopiesSection.tsx`), logo abaixo do registro de atividade. A lista aparece na hora, com uma linha por pasta (uma cópia de vários repositórios é uma linha só): nome do projeto, branch em `code`, caminho em `text.tertiary` e o estado em palavras. O estado chega depois, linha a linha: enquanto isso a linha diz "Verificando…". O tamanho só existe para cópia de um repositório e só no Linux, onde o app prova que mediu a pasta certa; enquanto mede diz "Calculando tamanho…" (números tabulares) e, no Windows, no macOS ou quando a medida falha, estoura o limite ou muda durante a leitura, diz "Tamanho indisponível", nunca "0". A cópia de vários repositórios mostra só a contagem de projetos, sem soma de tamanho. Ações por linha: **Abrir pasta** (só cópia de um repositório) e **Abrir conversa** (só com conversa). Com um Agente trabalhando na pasta, a linha leva o selo "Em uso". A central não apaga, não conclui e não para nada; cópias já finalizadas não aparecem. Vazio é uma frase; erro de carga usa `LoadFailed`; falha ao abrir vira toast (`toast.apiError`).

### Perfis no navegador integrado

Na barra da aba, o botão com o ícone de pessoa e o nome abre o modal **Perfis do navegador**. A seleção abre outra aba e conserva a conta das que já existiam. **Pessoal** pertence à conta e à equipe deste computador. **Navegador anterior** exige confirmação para vincular os dados antigos. **Temporário** fica fora de histórico, restauração e extensões. Um perfil do Agente é identificado na própria aba e na prévia da conversa.

**Abas do navegador** reúne busca, grupos salvos, favoritos e histórico do perfil. A prévia de importação informa destino, itens, duplicatas e descartes. **Dados do navegador** separa zoom, busca, página inicial, permissões pontuais, limpeza de cache e exclusão dos dados do site. A exclusão menciona subdomínios e pede confirmação com Cancelar como padrão. As extensões mostram versão, sites declarados e controles de ativação, fixação e remoção do perfil aberto.

### Comentários na prévia privada (Desktop)

Ao abrir uma página pelo cartão do Agente, a faixa do navegador mostra a versão do Drive em uso. **Publicada na web** e **Última revisão** abrem a versão indicada para conferência. **Comentar na página** marca um elemento. A caixa mostra a versão e **Adicionar ao chat** prepara o pedido sem enviar. Durante a marcação, a troca de versão fica desativada. Outra versão abre sem marcas. Sem referência segura, não há ação de comentar.

Na lista de agentes, mostre a versão do motor depois do nome e do estado quando o computador a informar. Cartões de conexão mantêm o nome da conta.

Na prévia privada do Desktop, **Revisar · Comentários** reúne até cinco marcas da versão em uso. **Comentar na página** abre a seleção. Cada marca recebe número, miniatura e texto editável. A pessoa remove uma linha ou cancela o conjunto. **Adicionar à conversa** leva o original e as capturas na ordem para um rascunho privado, sem enviar. Não trocar de revisão durante a escolha. Falha de leitura preserva o lote na aba para nova tentativa. Trocar de conta ou página descarta as marcas.

**Comparar propostas** abre um par explícito de revisões privadas no cartão da Página. A prévia alterna entre A e B. A escolha tem seu próprio estado em texto e continua visível após a troca da prévia. A pessoa pode escolher uma opção e explicar o que aproveitar da outra, ou escrever o que deve mudar sem escolher nenhuma. **Preparar resposta privada** verifica os dois arquivos e abre a caixa de mensagem da conversa com o Agente. Uma nova revisão não muda o par do cartão. Escape fecha a comparação e devolve o foco ao cartão.

## O que funciona no destino antes de mover

No Desktop, a confirmação **Mover para…** (`mexerica/conversation-move/DestinationServicesList.tsx`) traz a lista **O que funciona em {nome}**, em grupos: Conexões, Skills e Computador. Cada linha tem ícone de 16 px, nome, estado em palavras (Disponível, Somente leitura, Indisponível ou Não verificado) e, em 12 px `text.tertiary`, o motivo. A lista rola até 256 px e recebe foco pelo teclado. Só uma perda ou dúvida em conexão, skill ou WhatsApp abre a confirmação por si. Não abrem sozinhos: recurso do computador não verificado, **Outras conexões** e o que a própria conversa já deixa de fora (não permitido ou não escolhido). A nova conferência ao confirmar espera até 15 s. Se algo mudar até a confirmação, a janela continua aberta com a lista nova e uma frase em `status.warning` (`role="status"`). Sem a lista do servidor, a janela fica como antes.
