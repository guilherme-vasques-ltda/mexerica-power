# Avisos, recados e Não perturbe

Parte do design system. Princípios, cores e checklist: [DESIGN.md](../DESIGN.md).

## Atualização do Desktop

Quando estiver pronta, aparece uma faixa discreta no topo da janela com a versão, o efeito de reiniciar sobre o trabalho em andamento e as ações **Reiniciar agora** (`Button` primário) e **Depois** (`ghost`). A faixa anuncia o estado sem tomar o foco. **Depois** dispensa a faixa só para essa versão, também nas outras janelas e após reabrir o app. O atalho no trilho continua disponível.

No Mac, se uma versão já preparada for cancelada, a faixa diz que ela ainda será instalada ao sair, com **OK** (`ghost`). Falha de rede não mostra esse aviso.

## Não perturbe

`mexerica/notice-silence/NoticeSilenceRow.tsx` (Desktop): **Não perturbe** é a primeira linha de **Avisos e foco**, com ou sem a Berga. Título de 13 px `text.main`, ajuda de 12 px `text.tertiary` e um `Button` `secondary` `sm` à direita. Desligado, o botão abre um `Menu` com 1 hora, 2 horas, até as 8h (sempre com a hora e, noutro dia, o dia da semana) e, depois de um separador, até eu desligar. Ligado, a linha ganha, em `text.secondary`, até quando vai, e o botão vira a volta imediata; o foco do teclado passa de um botão para o outro e o resultado é anunciado ao leitor de tela. Ela volta sozinha na hora marcada. Falha ao salvar vira toast e a linha continua no que valia; falha ao ler mostra "Tentar de novo"; servidor antigo não mostra a linha. Aviso novo do sistema no Desktop sai sempre por `openNotice` (`electron/mexerica/notice-gate.ts`), com o tipo dele, nunca por `new Notification` direto.

No celular, `Mexerica/Notifications/NoticeSilenceSection.swift` (iOS) e `mexerica/notifications/NoticeSilenceRows.kt` (Android) mostram o mesmo **Não perturbe** na folha da conta, num grupo próprio logo acima de **Notificações**, com a mesma ajuda no rodapé, os mesmos textos e a mesma ordem de opções. Desligado, uma linha **Pausar avisos** abre o menu do sistema (`Menu` no iOS, `DropdownMenu` no Android). Ligado, o grupo mostra até quando vai e a linha **Voltar a avisar agora**. Falha ao salvar aparece no próprio grupo, na cor de erro, e o que valia continua; falha ao ler mostra "Tentar de novo"; servidor antigo não mostra o grupo. Push novo do servidor diz sempre o tipo dele e pergunta a `mayRing` (`mexerica/silence/ring.ts`) antes de tocar.

## 5.34 Recado da equipe

`mexerica/team-notice/*` no Desktop, `mexerica/teamnotice/` no Android e `Mexerica/TeamNotice/` no iPhone: um recado curto que quem administra a equipe mostra para todos. Só aparece quando o servidor tem a rota; com servidor antigo, nada aparece.

- **Faixa (Desktop):** dentro do cabeçalho, logo abaixo da barra superior, uma só por janela mesmo com a tela dividida. Fundo `surface.muted` sem borda, ícone `Megaphone` quieto e `IconButton` **Dispensar**, que passa o foco ao próximo controle. **Celular:** cartão no topo da lista de conversas, abaixo dos convites.
- O texto é puro (sem link, HTML ou Markdown), aparece inteiro e quebra linha; nunca corta nem rola. A direção segue o texto. A faixa usa `role="status"` e não rouba o foco.
- Sem cor de alerta: aviso de segurança ou de conexão vem antes dele em destaque.
- Fechar vale para aquele recado, naquele aparelho. Um recado novo volta a aparecer; vencido, some sozinho.
- **Escrever (Desktop, Configurações › Geral):** texto de até 200 caracteres com contador, prazo em `AppSelect` (1, 3, 7 ou 30 dias; 7 é o padrão). Com um recado no ar, a primeira opção mantém o fim atual e já vem escolhida. **Publicar** (primário) e **Tirar o recado** (discreto). Quem não administra só lê.

## Desfazer a dispensa na Caixa de entrada

No Desktop, **Dispensar** em **Precisa de atenção** tira aquele aviso da Caixa deste aparelho. O comprovante **Aviso dispensado** oferece **Desfazer** por cinco segundos, inclusive quando a lista fica vazia. O tempo pausa enquanto o ponteiro ou o foco do teclado permanece no aviso. A dispensa seguinte substitui esse comprovante. Ao desfazer, confira se aquele aviso ainda aguarda a pessoa e reponha só ele. Um aviso já resolvido informa que ficou indisponível. Trocar de conta ou de equipe encerra a ação. O botão só muda o que aparece na Caixa. A tarefa ou rotina segue no seu estado atual.

## E-mail de conclusão de rotina privada

Em **Editar automação**, a seção **E-mail ao concluir** mostra o endereço da conta. Ativar pede o código por e-mail. A confirmação vale para aquela rotina e aquele endereço. **Desativar** revoga a escolha. O aviso externo contém só a confirmação de que o resultado está pronto e um link para o Mexerica. Durante **Não perturbe**, o envio espera por até um dia. Cada pessoa recebe até 20 por dia, somando todas as rotinas. A seção mostra o estado do último aviso, inclusive quando ele passou do limite do dia.

## Conferências de páginas

**Conferência de página na Caixa de entrada (Desktop):** quando chega um retorno válido de 14 ou 28 dias, **Precisa de atenção** mostra o calendário em `status.attention`, o prazo em palavras e **Minhas páginas** (`secondary`, `xs`). O aviso respeita Foco, horário de silêncio e Não perturbe. Tem uma linha por prazo e sai quando a decisão é salva ou a publicação deixa de corresponder à conferência.
