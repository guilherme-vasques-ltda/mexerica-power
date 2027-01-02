<!-- Mexerica design system. Fonte única das regras visuais e de texto de todas as superfícies. -->

# DESIGN.md: o design system da Mexerica

Vale para tudo que a pessoa vê: Desktop, iOS, Android, CLI, extensão do Chrome, páginas do servidor e e-mails.

**Como usar:** leia este arquivo e, da lista abaixo, só o arquivo da tela que você vai mudar. Mudou visual, componente, texto ou padrão de tela, atualize o arquivo dela no mesmo PR.

- Componente, diálogo, estados, layout: [design/componentes.md](design/componentes.md)
- Cor fora da tabela, fonte, espaço, raio, sombra, movimento, ícone: [design/tokens.md](design/tokens.md)
- Texto e tradução: [design/textos.md](design/textos.md)
- Acessibilidade, claro e escuro, arte, anti slop completo, exceções: [design/regras.md](design/regras.md)
- Conversa, tabelas com VoiceOver no iPhone, navegação até a última mensagem, resposta do Agente e relatórios em PDF: [design/chat.md](design/chat.md)
- Caixa de mensagem, menções no Android e no iPhone, fila, fotos salvas, tabelas e anexos numerados no Android, envio e anexos: [design/chat-compositor.md](design/chat-compositor.md)
- Aprovações, origem do destinatário no Gmail, revisão de respostas do WhatsApp (grupo, citação e contexto mais recente) e perguntas: [design/aprovacao.md](design/aprovacao.md)
- Berga e Torre de controle: [design/berga.md](design/berga.md)
- Agentes: escolher o modelo Gestão Tributária BR no Desktop, criar, editar a foto no iPhone e Android, copiar instruções, configurar skills e tentar carregar novamente: [design/bots.md](design/bots.md)
- IA, modelos, conexões de IA, uso e [ajustes de modelo salvos no Desktop](design/chat-compositor.md#ajustes-de-modelo-salvos): [design/ia.md](design/ia.md)
- Conectores, contas de computadores da equipe, verificação de servidores MCP, contas Microsoft, consulta do Todoist e Mexerica Plugins: [design/conectores.md](design/conectores.md)
- Capy, Devin, Grok, Muse, Dots e apps conectados: [design/agentes-externos.md](design/agentes-externos.md)
- Projetos, código, fluxos, entregáveis: [design/projetos.md](design/projetos.md)
- Automações: [design/automacoes.md](design/automacoes.md)
- Barra lateral, listas e localização de não lidas: [design/barra-lateral.md](design/barra-lateral.md)
- Busca: [design/busca.md](design/busca.md)
- Tarefas, notas, pessoas, reuniões: [design/pessoal.md](design/pessoal.md)
- E-mail: [design/email.md](design/email.md) e [quando o Berga confere cada compromisso](design/berga.md#compromissos-por-e-mail)
- Arquivos, Drive, armazenamento: [design/arquivos.md](design/arquivos.md)
- Computadores, Agente compartilhado sem ferramenta disponível no Desktop, confirmação do login do terminal, interrupção da tela do Mac e avisos no Desktop, no iPhone e no Android, pastas isoladas, navegador e comentários na prévia privada: [design/computadores.md](design/computadores.md)
- Configurações, instruções pessoais e da equipe, conta, clientes MCP, equipe, Sobre: [design/configuracoes.md](design/configuracoes.md)
- Prévia de planos, pessoas e créditos no Desktop: [design/billing.md](design/billing.md)
- Avisos, recados, Não perturbe: [design/avisos.md](design/avisos.md)
- Voz, ditado na Caixa de Entrada do iPhone e Android e ligação ao vivo: [design/voz.md](design/voz.md)
- Skyberga, controles por sistema, prévias opt-in no Windows e Linux/X11 e Live: [design/skyberga.md](design/skyberga.md)
- Convites de Agentes no celular, navegação, widgets, CarPlay: [design/celular.md](design/celular.md)

Os números de seção valem nos dois lugares: 2 a 4 em `tokens.md`, 5 e 6 no arquivo da área, 7 em `textos.md`, 8 a 12 em `regras.md` (12 também em `celular.md`). Dados: [tokens.json](design/tokens.json) (gerado) e [inventario.md](design/inventario.md) (inconsistências conhecidas).

## Desktop

Em [Arquivado](design/barra-lateral.md), a descrição vale para os itens arquivados da equipe. Por padrão, trabalhos parados continuam abertos.

Nos [Trabalhos](design/chat.md#55-chat), o cartão do navegador acompanha a resposta do Agente que usou a página. Ao concluir, a resposta guarda um resumo de suas etapas.

Em [Agentes completos](design/bots.md), Agenda e Triagem de E-mail aparecem primeiro. A busca aceita comandos e palavras sem acento. As rotinas chegam desligadas.

Em [Preferências de memória](design/configuracoes.md), a pessoa escolhe separadamente se os Agentes podem salvar informações de conversas privadas e se quer receber sugestões de revisão a cada noite.

Em [Privacidade](design/configuracoes.md#511-modo-privacidade-para-compartilhamento-de-tela-broadcast-mode), salve nomes e termos que quer ocultar ao compartilhar a tela. A lista fica neste computador e some dos ajustes enquanto o modo apresentação está ligado.

No Desktop, a [atividade do Berga](design/berga.md) explica um bloqueio repetido na linha do trabalho. Nos [compromissos por e-mail](design/berga.md#compromissos-por-e-mail), o horário abre os detalhes do prazo e o título abre a mensagem. O laranja indica onde a pessoa precisa agir. As [decisões do projeto](design/berga.md#decisões-do-projeto) abrem na conversa privada do Berga ou na Wiki do projeto. A prévia mostra o que mudou antes de confirmar. Os [fluxos](design/projetos.md) mostram o tempo total e permitem abrir resultados por etapa. No rascunho, a conferência da ordem das aprovações mostra o caminho que pode terminar depois de uma alteração sem revisão. No [editor de automações](design/automacoes.md), a prévia de instruções usa exemplos fictícios e fica separada das ações que executam a rotina. No [mês do Calendário](design/automacoes.md), quatro ou mais horários futuros da mesma automação no dia ocupam uma linha que abre o dia. A lista de pedidos mostra o trabalho e o orçamento em linhas próprias. Ao abrir o orçamento, o diálogo identifica a revisão e devolve o foco ao fechar.

Na janela do Trabalho, o título em [Revisão](design/projetos.md) abre a proposta acompanhada no GitHub.

Em [Contexto → Regras](design/projetos.md), a data de término de uma regra vem com o fuso em que ela vale. O primeiro pedido de um Trabalho privado tem uma prévia das regras e um registro consultável após o envio. A lista de Trabalhos retoma a posição ao voltar ao projeto.

Na [Atividade do Diretor](design/berga.md#berga-no-chat-e-na-torre-de-controle), a explicação de cada verificação aparece junto do resultado e dos trabalhos encontrados.

Em [Agentes completos](design/bots.md), a ficha de Contabilidade Brasil mostra as rotinas opcionais. A pessoa pode testar o Conta com `/demo` sem conectar uma conta.

No [chat](design/chat.md) do Mexerica Games, experimente uma proposta no Estúdio de jogos e compare roteiro, mapa e regras antes de aplicar. Envie o resultado de um teste ao Agente só quando quiser. As mídias ficam no dispositivo. Em janelas estreitas o Estúdio ocupa o painel. O botão Fechar volta à conversa.

No [chat direto](design/chat.md) do [Agente Mexerica Motion](design/bots.md), o Estúdio de vídeo abre ao lado da conversa ou ocupa o painel em janelas estreitas. A pessoa escolhe quando aplicar cada roteiro. Projetos de várias cenas exibem os tempos e as mídias necessárias antes da exportação. Ao revisar, a pessoa compara cada mudança e pode desfazer a aplicação. Nos filmes do Mexerica e da livraria Vira Página, trocar a proporção preserva o conteúdo e a mixagem. No comercial SAMBA, a pessoa altera cada título no instante em que ele aparece e pode trocar clipes, voz, música e efeitos separadamente. No SAMBA e em projetos gerais sem estilo, a pessoa sincroniza palavras com o áudio local e escolhe uma transição de saída. A comparação de versões visuais mantém o som e a posição da prévia. A aba Plano mostra os três quadros da cena escolhida. As marcações de foco e as sobreposições de inspeção ficam fora do vídeo exportado.

Em uma instalação nova, o tema inicial é Claro. Uma atualização preserva a preferência anterior, inclusive acompanhar o sistema. Valide também no escuro, com movimento reduzido, com a lista recolhida e com a coluna de apoio aberta.

Na [Torre](design/berga.md), a linha do pedido indica em texto quantas etapas estão trabalhando e quantas aguardam resposta.

O centro é para a conversa ou o app em uso. Escolher o [Berga](design/berga.md) na [lista de Conversas](design/barra-lateral.md) ou pelo atalho da barra superior abre a conversa na área principal, com um único [campo de mensagem](design/chat-compositor.md).

Em [Notas](design/pessoal.md), o mural dá prioridade ao texto e às cores escolhidas pela pessoa. No [Calendário](design/automacoes.md), a semana ocupa a folha e a sugestão de horário aparece dentro do formulário. A cor identifica a origem de cada evento e o ícone indica o estado.

No iPhone e no Android, a lista de membros distingue uma ferramenta indisponível de um computador desconectado. Veja [Computadores](design/computadores.md).

Quando outra pessoa salva o mesmo painel, o Desktop mantém o editor aberto e pede que a pessoa copie suas alterações antes de recarregar. A tentativa recusada não executa o painel.

Nos painéis, a variação percentual de um indicador tem sinal e cor neutra por padrão. Quando o indicador informa se um valor maior ou menor é melhor, o texto e a cor indicam melhora ou piora. Um empate diz **Sem mudança**. Sem período de comparação, aparece só o valor atual.

Quando falta a ferramenta de uma [automação](design/automacoes.md), o aviso informa que o computador está conectado e indica o horário perdido.

A [leitura de dados pessoais](design/pessoal.md) por uma rotina com horário exige uma revisão separada em [Editar automação](design/automacoes.md). O resultado aparece no histórico privado da própria rotina.

Nos [fluxos de trabalho](design/projetos.md), a troca de Agente de uma etapa com falha mostra o pedido e o resultado que vão junto. Dá para revisar a orientação antes de passar a etapa.

Em [Conecte sua IA](design/ia.md), um teste inconclusivo mantém as ferramentas como não verificadas. O aviso permite distinguir uma tentativa sem confirmação de um limite conhecido da conexão.

## 1. Princípios

1. **Calmo e de trabalho.** A Mexerica é onde times conversam com agentes o dia todo. A tela é quieta: superfícies neutras, texto bem legível e uma cor de destaque só onde algo pede ação ou atenção.
2. **O Laranja é a única cor quente com significado.** Ele marca a ação principal, a seleção e a marca. Não é decoração, fundo de seção nem gradiente.
3. **Superfície separa, linha não.** Áreas se separam por degraus de superfície (canvas, painel, folha, elevada). Linha é para controle (campo, botão secundário, menu), não para dividir a tela.
4. **Hierarquia por tamanho, peso e espaço, não por enfeite.** Um título se destaca por ser maior ou mais pesado e por ter espaço em volta, não por um selo, um ícone em quadradinho ou um gradiente.
5. **Uma coisa importante por vez.** Uma ação primária por vista. Cartão só para uma coisa que a pessoa age sobre ela. Modal só quando precisa interromper.
6. **Dizer em palavras.** Estado, erro e contagem aparecem em texto, não só em cor, ícone ou barra.
7. **Todas as plataformas andam juntas.** Uma mudança de marca, cor, texto ou comportamento vale para Desktop, iOS, Android, CLI, extensão e servidor. Se o PR cobre só uma parte, ele diz quais ficaram de fora.
8. **Personalidade com moderação.** As Mexeriquinhas e o tom amigável aparecem em momentos certos (boas-vindas, estado vazio, espera, comemoração), nunca no caminho de quem está trabalhando.

## 3. Tokens

Use sempre o token pelo papel (`surface.sheet`, `action.primary`). Hex, `rgb()` ou cor nomeada do Tailwind numa tela é erro. Cor nova entra primeiro em `packages/design-tokens/src/tokens.mjs` e é espelhada nas outras plataformas.

### 3.2 Cores por tema

Há duas paletas. O **escuro (Ardósia)** e o **claro**, que é o claro neutro do Desktop (cinza frio). Por decisão do dono (18/12/2026, MEP-1115), o claro do Desktop vale para todas as plataformas: Desktop, iOS, Android e extensão. O claro Creme que ainda existe em `themes.light` do pacote de tokens não aparece em tela: o Desktop o substitui por `lightPalette.ts`, e as outras plataformas espelham o resultado. Nenhuma tela nova usa o Creme.

| Token              | Escuro (Ardósia) | Claro           | Para que serve                                                |
| ------------------ | ---------------- | --------------- | ------------------------------------------------------------- |
| `surface.canvas`   | `#0F1113`        | `#F4F5F6`       | Mesa: o fundo da janela.                                      |
| `surface.panel`    | `#1D2024`        | `#F9FAFB`       | Caixa da lista ao lado do canvas.                             |
| `surface.sheet`    | `#171A1D`        | `#FFFFFF`       | Folha onde o conteúdo principal vive.                         |
| `surface.raised`   | `#23272B`        | `#FFFFFF`       | Menu, popover, compositor, cartão que pede ação.              |
| `surface.sunken`   | `#282C31`        | `#EEEFF1`       | Poço: campo, bolha, botão desabilitado.                       |
| `surface.hover`    | `#30353B`        | `#E9EBED`       | Hover opaco de controle.                                      |
| `surface.muted`    | `#F3F4F6` a 8%   | `#242424` a 6%  | Esqueleto, código em linha, chip não selecionado.             |
| `state.hover`      | `#F3F4F6` a 5%   | `#242424` a 4%  | Hover translúcido de linha e botão fantasma.                  |
| `state.selected`   | `#F58A1F` a 18%  | `#F47A3F` a 14% | Linha ou item selecionado.                                    |
| `text.primary`     | `#F3F4F6`        | `#242424`       | Texto principal e títulos.                                    |
| `text.secondary`   | `#AEB4BC`        | `#494B4E`       | Texto de apoio.                                               |
| `text.tertiary`    | `#9AA1AA`        | `#5E6064`       | Metadado, hora, ícone quieto.                                 |
| `text.inverse`     | `#171A1D`        | `#FFF8EE`       | Texto sobre `action.primary` e `status.danger`.               |
| `text.link`        | `#F58A1F`        | `#9A4805`       | Link no meio do texto.                                        |
| `line.control`     | `#32373D`        | `#DCDDE0`       | Borda de controle. Nunca divisória de área.                   |
| `line.focus`       | `#9AA1AA`        | `#B4530A`       | Anel de foco.                                                 |
| `line.brand`       | `#F58A1F`        | `#F58A1F`       | Fio laranja sob a barra do topo e marca de item ativo.        |
| `action.primary`   | `#F58A1F`        | `#B4530A`       | Botão primário, interruptor ligado.                           |
| `status.success`   | `#7DBB5B`        | `#3A7023`       | Concluído, conectado.                                         |
| `status.warning`   | `#F5A623`        | `#A04606`       | Atenção sem urgência, limite perto.                           |
| `status.danger`    | `#F06757`        | `#B91C1C`       | Erro, ação destrutiva.                                        |
| `status.attention` | `#F47A3F`        | `#B83A0A`       | Pede a pessoa: não lido, pergunta esperando.                  |
| `diff.added`       | `#7DB7F2`        | `#155C9E`       | Linha adicionada no modo de cores para daltonismo (azul).     |
| `diff.removed`     | `#F2A65A`        | `#9A4A00`       | Linha removida no modo de cores para daltonismo (laranja).    |
| `data.1`           | `#7C9CCB`        | `#2F4F7F`       | Série de gráfico e mapa de calor (intensidade por opacidade). |

### 3.3 a 3.8 Medidas

- **Fonte (Desktop, px):** 11 micro, 12 legenda, 12,5 descrição, 13 corpo, 14 controle, 15 destaque, 18 título, 22 título de página. Peso 400 texto, 500 botão, 600 título. iOS usa `Theme` com Dynamic Type; Android, `MaterialTheme.typography`.
- **Espaço:** 2, 4, 6, 8, 12, 16, 20, 24, 32. **Raio:** 4 selo, 6 campo, 8 menu, 10 botão, 12 cartão, 14 folha e cartão no celular, 20 diálogo grande.
- **Sombra:** só `--sheet-shadow`, `--surface-shadow`, `--surface-shadow-raised` e `--composer-shadow`. **Camada:** só a escala de `lib/layers.ts`.
- **Movimento:** 150 a 340 ms, sem quique, saída mais rápida que entrada, movimento reduzido sempre respeitado.
- **Ícone:** Lucide, na cor do texto ao lado. Emoji não é ícone e ✨ não é "IA".

## 5. Componentes

Antes de criar, procure: Base UI, depois `src/components/ui/*` e `src/components/*`. Ação é `Button` ou `IconButton`; escolha, `AppSelect`; liga e desliga, `Switch`; diálogo, `Modal`; aviso, `toast`; vazio, `EmptyState`; carregando, esqueleto. A tabela completa está em [componentes.md](design/componentes.md).

Nas [sugestões de mensagem](design/chat-compositor.md), a primeira opção ocupa o campo vazio em texto secundário. Aceitar preenche o rascunho. A pessoa decide quando enviar.

Na Caixa de entrada, [a sugestão de um período](design/aprovacao.md) cita o pedido privado original e só segue para o trabalho quando a pessoa confirma.

Uma [aprovação de fluxo](design/aprovacao.md#56-aprovação) na Caixa de entrada indica quando o resultado que ela revisa foi retido.

## 6. Estados

Vazio, carregando, erro, desabilitado e sucesso são estados diferentes, previstos em toda tela. Leitura que falhou diz que não carregou e oferece **Tentar de novo**; nunca vira lista vazia.

Em [Fluxos de trabalho](design/projetos.md), uma lista incompleta informa quantos fluxos não carregaram, mantém os cartões disponíveis e oferece **Tentar de novo**. Ao editar, compare as instruções de cada etapa antes e depois da mudança. Ao iniciar, vale a versão que a pessoa viu ao abrir a janela. **Reusar instruções** preenche o rascunho vazio, com confirmação separada.

O [Suporte](design/configuracoes.md) do Desktop aparece em Configurações → Ajuda somente quando o servidor oferece o chat. O contato por e-mail continua disponível.

Uma conexão aberta pela menção do Todoist mantém a [caixa de mensagem](design/chat-compositor.md) no lugar e pede a [confirmação de acesso](design/conectores.md) antes de voltar ao rascunho.

## 7. Texto

O app fala com quem não programa: frase curta, voz ativa, uma frase de explicação.

- **Botão:** verbo e objeto, até 3 palavras ("Conectar conta"). Nunca "OK" ou "Clique aqui".
- **Erro:** o que houve e o que fazer. A mensagem técnica fica em "Ver detalhes".
- Equipe da Mexerica é "equipe", nunca "workspace"; essa palavra é só para o espaço de outro serviço (Slack, Notion, Linear) ou a pasta de trabalho local.

### 7.3 Marca e palavras proibidas

- O produto é **Mexerica** e o catálogo é **Mexerica Plugins**. O nome da origem e o do fornecedor por trás nunca aparecem.
- Peça interna é invisível: nada de "Mexerica Engine", "runtime", "harness", id, `mcp__` ou nome de modelo interno. Diga "a IA", o provedor ou o modelo.
- **Canal** (Channel) é a conversa em grupo no Desktop; iPhone e Android ainda dizem "grupo", pastas e grupos de trabalhos continuam "grupo", e o canal de outro serviço leva o nome dele ("canal do Slack").
- **Conversas** é o destino que reúne as conversas individuais e em grupo. **Agente** é o assistente que a pessoa configura e **Agentes** é o filtro da lista. Traduza nos 21 idiomas. Berga mantém o nome próprio. Trabalho é o que o Agente faz. Tarefa é o que a pessoa faz. A lista inteira está em [textos.md](design/textos.md), 7.2.

- Toda tela tem um detalhe da Mexerica em um controle útil. Use gomo, folha ou a cor da fruta. Ícones planos, fundo liso e animação opcional com alternativa estática.

### 7.4 Idiomas

- Todo texto visível sai nos 21 idiomas no mesmo PR, natural em cada um; confira com `node scripts/i18n-check.mjs`.
- Não traduza `Skills`, `MCP`, `API`, `CLI`, `prompt`, `token`, `webhook`, `OAuth`, `SDK`, `URL`, `Berga`, `Drive` nem nome de marca. Em `pt-BR`, "token" de acesso é "chave".
- Preserve variáveis (`{var}`, `%@`, `%1$s`). O layout aguenta texto 30% maior e o Urdu da direita para a esquerda.

## 13. Checklist de revisão de UI para PR

Confira só na tela que mudou. No PR basta uma linha dizendo que seguiu o DESIGN.md e o que ficou de fora.

- [ ] Cor, fonte, espaço e raio só por token ou escala; componente reusado, não refeito.
- [ ] Uma ação primária por vista e os estados da seção 6 previstos.
- [ ] Conferido no escuro, no claro e, no Desktop, no estilo Clássico. Contraste de texto 4,5:1 (3:1 em texto grande e ícone que informa).
- [ ] Teclado completo, foco visível, Esc fecha e devolve o foco, botão de ícone com rótulo, movimento reduzido.
- [ ] Texto conforme a seção 7, nos 21 idiomas, com o Urdu espelhado.
- [ ] Sem cara de gerado: gradiente, brilho, emoji, cartão dentro de cartão, grade de três cartões, texto vago ou dado inventado ([lista completa](design/regras.md)).
- [ ] Arte de `brand/` dentro da licença.
- [ ] Uma captura com dado fictício (nos dois temas se mudou cor) e as plataformas que ficaram de fora.

## 14. Como manter

- Mudou token: altere o código, espelhe nas plataformas, rode `node design/gerar-tokens.mjs` e atualize a tabela 3.2 ou `tokens.md`. `scripts/design-md.test.mjs` confere.
- Regra nova substitui a antiga, em uma linha, no arquivo da área. Aqui só entra o que vale para toda tela.
- Corrigiu um item de `inventario.md`: tire-o da lista.

As orientações de prévia de PDF, exportação de quadros e controles da equipe ficam em [Arquivos](design/arquivos.md), [Projetos](design/projetos.md) e [Configurações](design/configuracoes.md).

- As Wikis do Projeto e da Empresa mantêm públicos separados. Busca, citações, revisão e salvamento seguem os fluxos de Projetos, Configurações e Chat.

O cuidado com a confirmação de remoção e a atualização da Wiki durante uma busca está em [Projetos](design/projetos.md) e [Configurações](design/configuracoes.md).
Ao salvar uma seleção ou manter um original da equipe aberto, verifique novamente o acesso com a janela ativa. Veja [Chat](design/chat.md) e [Configurações](design/configuracoes.md).
