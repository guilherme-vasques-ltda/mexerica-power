# Pele Mexerica no Desktop: desenho

Data: 02/12/2026. Decisões tomadas com o dono nesta data.

## Objetivo

O Desktop passa a ter a cara da Mexerica: cores, fonte e logo da marca, uma barra de ícones à
esquerda no lugar das abas e do rodapé, e as Mexeriquinhas 3D como rosto dos bots.

O app continua sendo atualizado a partir do upstream. Por isso o código novo fica em arquivos
nossos (`apps/desktop/src/mexerica/`) e os arquivos do upstream recebem o mínimo de mudança.

## Regra geral: nada é removido

Decisão do dono em 02/12/2026: "sempre mantendo todos os recursos, funcionalidades, não remover
nada. O que não está aqui, deixe no mesmo estilo, adapta, mas não remove nada. Tudo deve
funcionar corretamente."

- Todo recurso que o app tem hoje continua existindo e alcançável depois da mudança. O que muda
  é o lugar e a aparência.
- Tela, botão ou painel que este documento não cita é adaptado ao estilo novo (cores, fonte,
  caixas, ícones), nunca apagado.
- Cada PR lista, na descrição, os recursos que mudaram de lugar e onde foram parar.

## Fora de escopo

- iOS e Android. Seguem como estão até a MEP-9.
- Desenhos novos. Entram só os 22 conjuntos 3D de `brand/assets/mexeriquinhas/`; as 119 funções
  do catálogo compartilham esses desenhos.
- Mexeriquinhas em vetor e o renderizador Open Bot Avatar. Foram prototipados e descartados.
- Mudança no conteúdo da lista de bots, no chat, nos painéis e nas telas de ajustes.

## Entrega

Três PRs, nesta ordem. Cada um deixa o app funcionando.

1. Pele: paleta, fonte e logo.
2. Layout: barra de ícones, faixa do topo e caixa da lista.
3. Mexeriquinhas 3D nos bots (Desktop e servidor no mesmo PR, porque o contrato muda).

## Parte 1: paleta, fonte e logo

### Paleta

A troca é feita só nos valores de `packages/design-tokens/src/tokens.mjs`. Nenhuma tela muda de
classe. Cores da marca: Laranja `#F58A1F`, Folha `#5C9B3A`, Marrom `#2A1C14`, Creme `#FFF8EE`,
Noite `#1B1511`. O tema escuro usa um cinza ardósia em vez da Noite (ver as decisões tomadas
na implementação).

Valores testados contra `tokens.test.mjs` numa cópia. Passam em todos os testes de contraste; o
único que falha é o que compara com valores fixos do upstream (ver as regras abaixo):

| Token                                | Claro         | Escuro         |
| ------------------------------------ | ------------- | -------------- |
| `surface.canvas`                     | `#F3E9DA`     | `#0F1113`      |
| `surface.panel` (novo)               | `#FBF2E4`     | `#1D2024`      |
| `surface.sheet`                      | `#FFF8EE`     | `#171A1D`      |
| `surface.raised`                     | `#FFFDF9`     | `#23272B`      |
| `surface.sunken`                     | `#F0E6D6`     | `#282C31`      |
| `state.hover`                        | Marrom a 4%   | `#F3F4F6` a 5% |
| `state.selected`                     | Laranja a 16% | Laranja a 18%  |
| `text.primary`                       | `#2A1C14`     | `#F3F4F6`      |
| `text.secondary`                     | `#5E4E42`     | `#AEB4BC`      |
| `text.tertiary`                      | `#6B5A4D`     | `#9AA1AA`      |
| `text.inverse`                       | `#FFF8EE`     | `#171A1D`      |
| `text.link`                          | `#9A4805`     | `#F58A1F`      |
| `line.control`                       | `#EADFCF`     | `#32373D`      |
| `line.focus`                         | `#6B5A4D`     | `#9AA1AA`      |
| `action.primary`                     | `#B4530A`     | `#F58A1F`      |
| `status.success`                     | `#3A7023`     | `#7DBB5B`      |
| `status.warning`, `status.attention` | como hoje     | como hoje      |
| `status.danger`                      | como hoje     | `#F06757`      |

Regras:

- **Botão principal.** No escuro é o Laranja da marca com texto ardósia escuro (`#171A1D`). No
  claro é um laranja queimado (`#B4530A`) com texto Creme. Motivo: `text.inverse` também é o
  texto sobre `status.danger` e `status.attention`, então precisa continuar claro no tema claro,
  e Creme sobre o Laranja da marca dá 2,3:1, abaixo dos 4,5:1 que o teste exige. Trocar a cor do
  texto só no botão exigiria editar dezenas de telas do upstream.
- **`status.success` no claro.** É a Folha escurecida: a cor da marca (`#5C9B3A`) não chega a
  4,5:1 como texto sobre as superfícies claras.
- **`surface.panel`.** Token novo para a caixa da lista (Parte 2). Entra nos dois temas.
- O teste que compara com valores fixos do upstream (`'20, 19, 18'`) é atualizado para os
  nossos. `themeContrast.test.ts` ainda não foi rodado com esta paleta; se pedir ajuste, o
  ajuste é no valor do token.
- As cores de dados (`data.1`), os degraus coloridos dos mapas de calor e os fundos de avatar não
  mudam. A célula vazia do mapa de calor (`--color-heatmap-0`) acompanha o `surface.sunken`
  novo, porque era uma cópia do antigo.

`action.primary` aparece em cerca de 140 lugares (fundos, bordas, marcação de seleção). Todos
viram laranja. Isso é intencional e é conferido por captura de tela (ver Verificação).

### Fonte

Nunito, embutida no app pelo pacote `@fontsource-variable/nunito` (licença OFL), como primeira
fonte de `font-sans` em `tailwind.config.js` e em `index.css`. A fonte monoespaçada não muda.

### Logo

- **Login:** `LoginView.tsx` troca `/nuphos-lockup-{tema}.png` pela logo plana da marca
  (`brand/assets/logo/02-logo-plana/svg/`, `claro` e `escuro`).
- **Ícone do app nas telas:** onde aparecia `/nuphos-icon.png` (tela de erro, consentimento,
  tour, primeira abertura, ícone da aba) entra o ícone do app da Mexerica; nos selos pequenos e
  redondos, o símbolo (a fruta).
- A logo na faixa do topo entra na Parte 2.

Os arquivos da logo são copiados de `brand/` para o Desktop no mesmo passo de cópia das
Mexeriquinhas (Parte 3). `brand/` continua sendo a única origem.

## Parte 2: layout

```
+--------------------------------------------------------------------------+
| o o o  [Time v] [recolher] [<] [>]         mexerica                      |
+========================== faixa laranja ================================+
| B  | [ Buscar     ⌘K ] |                                                 |
| T  | Bots           +  |                                                 |
| C  | [fixado] [fixado] |                    chat                         |
| E  | bot                |                                                 |
|    | bot                |                                                 |
| Co |                    |                                                 |
| Aj |                    |                                                 |
| Pe |                    |                                                 |
+----+-------------------+-------------------------------------------------+
```

### Faixa do topo

Da esquerda para a direita: troca de time, recolher a lista, voltar e avançar. No centro da
janela, a logo plana com nome.

- A troca de time é o menu que já existe (`TeamSwitcherMenu`), com um gatilho compacto: ícone
  discreto, nome do time e setas, sem fundo.
- **Ícone do time.** No lugar do quadrado colorido com as iniciais, um ícone de traço fino na
  cor do texto secundário. O time escolhe entre poucas opções em Ajustes do time: pessoa,
  equipe, escritório, trabalho, loja, casa, estudo e esporte. Sem escolha, é o de pessoa.
  A escolha é gravada como a imagem do time que o servidor já aceita, num tom neutro que lê nos
  dois temas; assim o servidor não muda e os outros aparelhos veem o mesmo ícone. Enviar uma
  imagem própria continua possível.
- **Faixa laranja.** Uma linha de 2 px no Laranja da marca separa a faixa do topo do resto da
  janela, de ponta a ponta. Cor cheia, sem brilho nem degradê.
- Logo: 28 px de altura, nas cores oficiais. Fica acima do mínimo que o guia da marca permite
  para a faixa do topo (89 × 23 px, em `brand/assets/logo/LEIA-ME.txt`). Se a janela ficar
  estreita a ponto de a logo encostar nos botões, aparece só a fruta.
- A faixa continua sendo a área de arrastar a janela. No Windows e no Linux os controles da
  janela ficam onde estão hoje.

### Barra de ícones

Coluna fixa à esquerda, só ícones, com dica de texto ao passar o mouse.

- **Em cima:** Bots, Tarefas, Caixa de entrada, Estatísticas.
- **Embaixo:** Conectores, Ajustes, Perfil.

Comportamento:

- Bots, Tarefas e Caixa de entrada trocam a página da lista, como as abas de hoje. O contador
  de não lidos fica no ícone. Atalhos de teclado, deslizar entre páginas e arrastar para
  reordenar continuam.
- Estatísticas faz o que o botão do topo faz hoje.
- Conectores abre o diálogo de conectores que já existe.
- Ajustes abre um menu com: Minhas preferências, Ajustes do time, Arquivo e os itens de Ajuda.
  Arquivo e Ajuda deixam de ter botão próprio.
- Perfil abre o menu de hoje (contas, ajustes, sair).
- Convites pendentes aparecem como hoje, num botão com contador, acima do Perfil, só quando há
  convite.

### Caixa da lista

- A lista vira uma caixa com cantos arredondados, como o chat, sobre `surface.panel`. O fundo
  da janela é `surface.canvas` e o chat continua em `surface.sheet`.
- No topo da caixa, um campo "Buscar ⌘K" que abre a busca que já existe. Não é busca nova.
- O conteúdo não muda: bots fixados em blocos, demais em linha, botão de novo bot, e as listas
  de Tarefas e Caixa de entrada.
- Recolher esconde só a caixa da lista. A barra de ícones fica.

### O que muda de lugar

Nada sai do app. Cada item abaixo continua funcionando, em outro lugar:

| Hoje                                                  | Depois                                           |
| ----------------------------------------------------- | ------------------------------------------------ |
| Abas Bots / Tarefas / Caixa de entrada no pé da lista | Barra de ícones, em cima                         |
| Arrastar uma aba para reordenar (e Alt+seta)          | Igual, na barra de ícones, na vertical           |
| Atalhos de teclado e deslizar entre as páginas        | Iguais                                           |
| Botão de busca na faixa do topo                       | Campo "Buscar" na caixa da lista                 |
| Botão de estatísticas na faixa do topo                | Barra de ícones, em cima                         |
| Botão de Arquivo ao lado das abas                     | Item "Arquivo" no menu de Ajustes                |
| Menu de ajuda no rodapé                               | Itens de ajuda no menu de Ajustes                |
| Perfil e contas no rodapé                             | Barra de ícones, embaixo                         |
| Convites pendentes no rodapé                          | Barra de ícones, embaixo, ao lado do Perfil      |
| Botão Conectores no rodapé                            | Barra de ícones, embaixo                         |
| Quadrado com as iniciais do time                      | Ícone do time; a imagem enviada continua valendo |

### Casos a tratar

- **Sem time** (`NoTeamSidebar`): a barra mostra só Ajustes e Perfil.
- **Escopos abertos** (conta de nuvem, cluster, Grafana, repositório): continuam aparecendo
  dentro da caixa da lista, como hoje.
- **Cartões que vivem na lista** (lista de primeiros passos, aviso do Slack): ficam na caixa.

### Onde mexe

- Novo, em `apps/desktop/src/mexerica/shell/`: a barra de ícones, o campo de busca e a logo do
  topo. São montados com o que já existe (`SidebarNavItem` e `SidebarNavIcon`, menus e dicas do
  Base UI), como pede o `apps/desktop/CLAUDE.md`.
- Upstream, com mudança pequena: `components/sidebar/Sidebar.tsx` (monta a barra, tira o
  rodapé), `components/sidebar/header.tsx` (ordem da faixa do topo), `SidebarTeamPages.tsx`
  (tira a linha de abas).

## Parte 3: Mexeriquinhas 3D

### Catálogo de funções

O catálogo antigo da Mexerica tinha 119 funções (Desenvolvedor, Contabilidade, Atendimento ao
cliente...) em 17 categorias, só em português. Cada função tem um nome próprio (Codaba,
Contamora, Gentileza) e usa um dos 21 conjuntos 3D; várias funções têm o mesmo desenho. Escolher
uma função escolhe só a aparência do bot: não cria instruções nem permissões.

Entram as 119, em 12 categorias. A lista completa, com o texto de cada função em português e em
inglês, a arte e o que mudou em relação ao catálogo antigo, está no anexo
[2026-12-02-mexeriquinhas-funcoes.md](2026-12-02-mexeriquinhas-funcoes.md).

- **Um arquivo de catálogo**, em `packages/mexeriquinhas/`, lido pelo Desktop e pelo servidor:
  id, nome, função em inglês, categoria, arte e apelidos de busca.
- **O que o servidor guarda:** o id da função (`codaba`, `contamora`...) no campo de avatar que
  já existe, ou `base`. A lista nova é somada à do upstream, que continua intacta e válida para
  o que já está gravado.
- **Bot sem escolha:** ganha uma das 21 aparências, calculada pelo id.
- **Bot com nome antigo** (os 29 do upstream): é mostrado com a aparência calculada pelo id.
  Nenhum dado é migrado. Os desenhos e o código dos personagens antigos ficam no repositório;
  só deixam de ser oferecidos na tela de escolha.
- **O bot escolhendo o próprio rosto:** as ferramentas do servidor oferecem as 119 funções, com
  a função em inglês na descrição, para o bot acertar o papel.
- Foto enviada pelo usuário como avatar continua funcionando como hoje.

### Tradução

- O **nome** do personagem é nome próprio e não é traduzido.
- A **função** e o nome da **categoria** são traduzidos para todas as línguas do app: inglês
  (a chave), chinês tradicional e simplificado, japonês, coreano, tailandês, indonésio e
  espanhol, do jeito que o app já faz (`src/i18n/locales/`). O português do Brasil (`pt-BR`)
  chegou pela `main` durante este trabalho e já recebeu todos os textos novos, com os nomes do
  anexo.
- Nomes de produto (Amazon, Figma, WhatsApp...) ficam iguais em todas as línguas.
- Um teste falha se alguma função ou categoria ficar sem tradução em alguma língua.
- No catálogo antigo, cerca de 20 funções estavam em inglês dentro do português (Researcher,
  Bookkeeper, Talent Hunter...) e algumas eram piada interna (Lunático, X Boy, Figma Bro). O
  anexo traz o texto proposto para cada uma, com o original ao lado.

### Tela de escolha

- Campo de busca no topo. Procura no nome, na função (na língua do app), na categoria e nos
  apelidos, sem diferenciar maiúsculas nem acentos.
- Sem busca, as funções aparecem agrupadas pelas 12 categorias, cada uma com desenho, nome e
  função.
- Psicóloga e Terapeuta mantêm o aviso "Não substitui profissional" do catálogo antigo.

### Desenho

- Sem disco atrás do personagem por padrão. O seletor de cor de fundo do avatar continua: com
  uma cor escolhida, ela aparece como disco atrás do personagem.
- Passar o mouse sobre um bot parado faz ele piscar uma vez, no lugar da animação que o
  personagem antigo fazia.
- O selo do runtime no canto do avatar continua.
- Tamanho do arquivo pelo tamanho na tela, contando tela de alta densidade: até 32 px usa o de
  64, até 64 px usa o de 128, acima disso o de 256.
- O tour de boas-vindas usa Mexeriquinhas no lugar dos personagens do upstream.

### Estado pelo quadro

O estado vem do que o app já sabe do bot (`RuntimeExecution`):

| Situação                                                                                    | Quadros                                         |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Erro: falhou, foi interrompido ou perdeu a conexão (quando a linha do chat mostra o alerta) | `erro`                                          |
| Esperando resposta da pessoa (pedido pendente)                                              | `precisa-resposta`                              |
| Trabalhando (`state` = `active`)                                                            | `trabalhando-1` e `trabalhando-2`, alternando   |
| Parado (`dormant`)                                                                          | `dormindo-1` e `dormindo-2`, alternando devagar |
| Demais casos                                                                                | `livre-1`, com `piscar` de vez em quando        |

A ordem da tabela é a prioridade. Com "reduzir movimento" ligado no sistema, nada alterna.

Os quadros alternam em dois lugares:

- **Lista de bots**, onde o avatar já anima hoje.
- **Chat, enquanto o bot escreve.** A linha de "está pensando" (`ChannelTyping.tsx`) já mostra
  o avatar do bot ao lado dos três pontinhos; ali a Mexeriquinha alterna `trabalhando-1` e
  `trabalhando-2`. Os pontinhos continuam.

Nos outros lugares aparece parado: o primeiro quadro do estado nos cartões e cabeçalhos, e
`livre-1` ao lado das mensagens já enviadas.

### Arquivos

Um script copia `brand/assets/mexeriquinhas/` e as logos para a pasta pública do Desktop antes
de `dev` e de `build`. A cópia não entra no git. O app cresce cerca de 5,6 MB.

### Onde mexe

- Novo, em `packages/mexeriquinhas/`: o arquivo de catálogo.
- Novo, em `apps/desktop/src/mexerica/`: busca, regra de estado para quadro, componente de
  imagem com troca de quadro.
- Upstream, com mudança pequena: `components/agent/AgentAvatar.tsx`, `lib/botAvatars.ts`, a
  tela de escolha de avatar, e `bot-avatars.ts` e `tools-sessions.ts` no servidor.

## Decisões tomadas na implementação

O dono estava ausente durante a implementação (02/12/2026). Onde o desenho não decidia, valeu a
opção mais conservadora. Estas são as escolhas que mudam o que a pessoa vê; qualquer uma pode ser
revista.

**Faixa do topo e janela**

- A faixa ocupa o bloco de 52 px que a barra lateral antiga já ocupava (8 px de recuo e 44 px de
  linha), para os botões da janela do macOS continuarem alinhados.
- No Windows e no Linux, o realce dos botões nativos da janela desce cerca de 6 px abaixo da
  linha laranja. A altura dessa área é do Electron e não foi alterada.
- No tema claro, o fundo da janela (barra de ícones, faixa do topo e mesa) ficou opaco. Com a
  transparência antiga, a caixa da lista não se distinguia do fundo.

**Barra de ícones**

- "Arquivo", no menu de Ajustes, abre a mesma lista que o botão antigo abria. Com a lista
  recolhida ou dentro de um escopo (conta de nuvem, cluster...), abre a página de Arquivo.
- A engrenagem chama-se sempre "Ajustes". O aviso de atualização pronta, que antes mudava o nome
  do botão de ajuda, aparece como um ponto na engrenagem.
- Sem time, a barra mostra Ajustes (só a Ajuda), os convites e o Perfil.
- Com a lista recolhida, a busca pelo mouse pede abrir a lista; o atalho de teclado continua
  funcionando de qualquer lugar.
- **Ícones próprios.** Bots, Tarefas, Caixa de entrada e Estatísticas usam desenhos próprios de
  formas cheias e arredondadas (o conjunto "Gomo", escolhido pelo dono em 02/12/2026), no lugar
  do rosto do upstream e dos ícones de biblioteca. As partes mais claras de cada desenho têm um
  piso de contraste para o tema escuro, e o ícone não selecionado usa a cor de texto secundário.

**Tema escuro**

- **Ardósia com destaques laranja.** A pedido do dono, em 02/12/2026, o tema escuro trocou o
  marrom (Noite) por um cinza ardósia levemente frio (opção "C · Ardósia"); o claro não mudou.
  Destaques, só no escuro: a página aberta na barra de ícones fica com o ícone Laranja sobre um
  fundo Laranja a 20%; a linha selecionada da lista ganha, além do tom laranja, uma barra Laranja
  de 3 px na borda esquerda. Botão principal, links, "precisa de aprovação", ponto de não lido e a
  linha sob o topo continuam Laranja pelos tokens. No claro esses destaques não valem: o laranja
  do tema claro (`#B4530A`) dá 4,1:1 como ícone sobre o Creme, abaixo do piso de 4,5:1. O
  vermelho de perigo subiu um tom (`#F06757`) para manter 4,5:1 sobre a superfície afundada.

**Ícone do time**

- Escolher um ícone quando o time já tem imagem pede confirmação, porque a imagem anterior é
  substituída.
- O app não sabe qual das oito opções está em uso (o servidor guarda só a imagem), então nenhuma
  aparece marcada.

**Mexeriquinhas**

- **Celular.** iOS e Android só conhecem os 29 personagens antigos. Nas notificações, o servidor
  envia para eles o personagem antigo que o próprio celular calcularia pelo id, para a
  notificação não ficar sem rosto.
- **Reuniões.** O rosto que o bot mostra numa reunião é uma imagem por arte, gerada a partir do
  quadro `livre-1` (22 arquivos novos no servidor). Bot com nome antigo mostra a Mexeriquinha do
  id, como no Desktop.
- **Bot novo.** O formulário já abre com uma Mexeriquinha sorteada entre as 21 aparências
  padrão, e é ela que fica gravada se a pessoa não trocar.
- **Bot com nome antigo ou sem escolha.** Na tela de escolha nenhuma função aparece marcada, com
  o aviso de que aquele é o rosto padrão.
- **Prévia ao apontar.** Na tela de escolha, passar o mouse ou o foco do teclado sobre uma função
  mostra o personagem em tamanho grande antes de escolher.
- **Cor de fundo "Nenhuma".** A opção que se chamava "Branco" passou a se chamar "Nenhuma", porque
  agora significa sem disco.
- **Estado de erro.** O rosto mostra `erro` nos mesmos casos em que a linha do chat mostra o
  alerta de erro, para os dois nunca discordarem. Isso inclui o computador do bot desconectado
  e o turno interrompido pelo botão Parar; só o bot adormecido (`dormant`) mostra `dormindo`.
- **Modelos de bot.** O modelo que existe hoje (o guia) usa a função "Assistente geral". Um
  modelo novo usa a função que ele mesmo indicar, ou uma das aparências padrão. O bot criado a
  partir do modelo nasce com esse rosto.
- **Ferramentas do bot.** A lista completa de funções aparece só na ferramenta de criar bot; a de
  editar o próprio rosto aponta para ela, para não repetir o texto a cada conversa.
- **Traduções.** As 131 funções e categorias foram traduzidas e revisadas por modelo, não por
  falante nativo. O espanhol segue o registro latino-americano do resto do app.

## Verificação

- Testes de token e de contraste: `packages/design-tokens/src/tokens.test.mjs`,
  `apps/desktop/src/lib/themeContrast.test.ts`.
- Guardas que já existem e têm de continuar passando: `retiredPalette.test.ts`,
  `primitiveGuard.test.ts`, checagem de marca.
- Testes novos: toda função aponta para uma arte que existe; toda função e categoria tem
  tradução em todas as línguas; a busca acha por nome, função, categoria e apelido; nome antigo
  cai na aparência do id; regra de estado para quadro, incluindo a prioridade.
- `bun run e2e`: os cenários que clicavam nas abas, no rodapé, na ajuda ou no arquivo foram
  atualizados para o lugar novo. A suíte não rodou no ambiente da implementação, que não tem o
  runtime de agente; quem tiver o ambiente completo deve rodá-la antes de publicar.
- Conferência visual: o app real foi aberto logado (banco, servidor e Electron), no claro e no
  escuro, em cada parte.
- Typecheck, lint e formatação do Desktop e do servidor.

## Riscos

- **Conflito com o upstream** nos arquivos da barra lateral a cada atualização (MEP-8). É o
  custo aceito da Parte 2.
- **Laranja em excesso:** `action.primary` é usado em muitos lugares além de botões. Se alguma
  tela ficar carregada, o ajuste é no token, não na tela.
- **Celular diferente do Desktop:** iOS e Android não conhecem os nomes novos e mostram o
  personagem antigo calculado pelo id, até a MEP-9.
