<!-- Mexerica design system. Fonte única das regras visuais e de texto de todas as superfícies. -->

# DESIGN.md: o design system da Mexerica

Este arquivo diz como a Mexerica se parece, fala e se comporta em todas as superfícies que a pessoa vê: Desktop (Electron e React), iOS, Android, CLI, extensão do Chrome, páginas do servidor e e-mails.

**Para agentes e pessoas:** quem mexe em UI lê este arquivo antes e segue o que ele diz. Toda mudança de visual, token, componente, texto de interface ou padrão de tela atualiza este arquivo (e, se for o caso, [design/tokens.json](design/tokens.json)) **no mesmo PR**. Se o código e este arquivo discordarem, o PR que mudou o código está incompleto.

- Valores de cor saem do código: [packages/design-tokens/src/tokens.mjs](packages/design-tokens/src/tokens.mjs) e, no claro do Desktop, [apps/desktop/src/mexerica/theme/lightPalette.ts](apps/desktop/src/mexerica/theme/lightPalette.ts). O resumo legível por máquina é [design/tokens.json](design/tokens.json), gerado por `node design/gerar-tokens.mjs` (confira com `--check`).
- O levantamento do que existe hoje em cada superfície, com arquivo e linha, e as inconsistências conhecidas estão em [design/inventario.md](design/inventario.md).
- Regras de componente do Desktop que já têm teste (Base UI, toast, primitivos) continuam em [apps/desktop/CLAUDE.md](apps/desktop/CLAUDE.md). Este arquivo as resume e não as substitui.

## 1. Princípios

1. **Calmo e de trabalho.** A Mexerica é onde times conversam com agentes o dia todo. A tela é quieta: superfícies neutras, texto bem legível e uma cor de destaque só onde algo pede ação ou atenção.
2. **O Laranja é a única cor quente com significado.** Ele marca a ação principal, a seleção e a marca. Não é decoração, fundo de seção nem gradiente.
3. **Superfície separa, linha não.** Áreas se separam por degraus de superfície (canvas, painel, folha, elevada). Linha é para controle (campo, botão secundário, menu), não para dividir a tela.
4. **Hierarquia por tamanho, peso e espaço, não por enfeite.** Um título se destaca por ser maior ou mais pesado e por ter espaço em volta, não por um selo, um ícone em quadradinho ou um gradiente.
5. **Uma coisa importante por vez.** Uma ação primária por vista. Cartão só para uma coisa que a pessoa age sobre ela. Modal só quando precisa interromper.
6. **Dizer em palavras.** Estado, erro e contagem aparecem em texto, não só em cor, ícone ou barra.
7. **Todas as plataformas andam juntas.** Uma mudança de marca, cor, texto ou comportamento vale para Desktop, iOS, Android, CLI, extensão e servidor. Se o PR cobre só uma parte, ele diz quais ficaram de fora.
8. **Personalidade com moderação.** As Mexeriquinhas e o tom amigável aparecem em momentos certos (boas-vindas, estado vazio, espera, comemoração), nunca no caminho de quem está trabalhando.

## 2. Onde cada superfície guarda o seu tema

| Superfície          | Arquivos de tema                                                                                                                                                                  | Observação                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Desktop             | `packages/design-tokens/src/tokens.mjs`, `apps/desktop/tailwind.config.js`, `apps/desktop/src/index.css`, `apps/desktop/src/mexerica/theme/*`, `apps/desktop/src/components/ui/*` | Tailwind lê os tokens como variáveis CSS (`bg-surface-sheet`, `text-primary`, `bg-action-primary`). |
| iOS                 | `apps/ios/Shared/Theme.swift`, `apps/ios/nuphos-ios/Assets.xcassets`                                                                                                              | SwiftUI, fonte do sistema, Lucide embutido.                                                         |
| CarPlay (iPhone)    | `apps/ios/nuphos-ios/Mexerica/CarPlay/`                                                                                                                                           | Só modelos do sistema (lista, tela de voz, alerta); o carro desenha, sem tema nosso.                |
| Android             | `apps/android/app/src/main/java/ai/nuphos/android/ui/theme/` (`Color.kt`, `Theme.kt`, `Type.kt`, `Shape.kt`, `Motion.kt`), `res/values*/`                                         | Material 3 com cores próprias; cor dinâmica desligada.                                              |
| Extensão do Chrome  | `apps/extension/static/tokens.css`, `apps/extension/src/shared/brand.ts`                                                                                                          | Espelha os tokens com nomes `--mx-*`.                                                               |
| CLI                 | `apps/cli/src/app.rs`, `apps/cli/src/render.rs`                                                                                                                                   | Cores ANSI do terminal (ratatui).                                                                   |
| Páginas do servidor | `apps/backend/src/mexerica/browser-page.ts`                                                                                                                                       | Página curta de retorno de login e avisos.                                                          |
| E-mails             | `apps/backend/src/lib/email-otp-copy.ts`, `team-invitations.ts`, `identity/sign-in-alert.ts`, `download-link-email.ts`                                                            | HTML em tabela com estilos em linha.                                                                |
| Arte                | `brand/`                                                                                                                                                                          | Regras de uso em [brand/LICENCA-DA-ARTE.md](brand/LICENCA-DA-ARTE.md).                              |

Regra: um valor de cor novo entra primeiro em `packages/design-tokens/src/tokens.mjs` e depois é espelhado nas outras plataformas. Ninguém cria cor só numa tela.

## 3. Tokens

Os tokens têm nome pelo **papel** (`surface.sheet`, `text.secondary`, `action.primary`), nunca pela aparência (`orange-500`). Use sempre o token; hex, `rgb()` ou cor nomeada do Tailwind (`bg-orange-500`, `text-gray-400`) dentro de uma tela é erro.

### 3.1 Marca

| Nome             | Valor     | Uso                                                                                        |
| ---------------- | --------- | ------------------------------------------------------------------------------------------ |
| Laranja          | `#F58A1F` | Ação primária, seleção e linha da marca no escuro; linha da marca nos dois temas; símbolo. |
| Laranja queimado | `#B4530A` | Ação primária no claro (o Laranja não chega a 4,5:1 sobre fundo claro: 2,33:1).            |
| Folha            | `#5C9B3A` | Detalhe da marca (folha da mexerica). Como texto de sucesso use `status.success`.          |
| Espresso         | `#2A1C14` | Tinta da arte e do logo. Não é cor de texto da UI.                                         |
| Creme            | `#FFF8EE` | Texto sobre o laranja queimado e sobre `status.danger` no claro (`text.inverse`).          |

O Laranja nunca vira texto pequeno sobre fundo claro. Em fundo claro, texto de link usa `text.link`.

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
| `data.1`           | `#7C9CCB`        | `#2F4F7F`       | Série de gráfico e mapa de calor (intensidade por opacidade). |

Onde o claro é espelhado: `apps/android/.../ui/theme/Color.kt` e `Theme.kt` (`LightScheme`), `res/values/colors.xml` (janela de abertura), `apps/extension/static/tokens.css` (`:root[data-theme='light']`) e `apps/ios/Shared/Theme.swift` (com `LaunchBackground` e `AccentColor`). Quem muda um valor claro muda nos quatro lugares no mesmo PR. O escuro do iOS (`Theme.swift` e `LaunchBackground`) e os widgets noturnos do Android (`colors_widget.xml`, `BotWidgetViews.kt`) também espelham Ardósia.

Fundos de avatar dos Bots (iguais nos dois temas, porque a arte foi feita para discos claros): `avatar.white #FFFFFF`, `sand #F2E7D3`, `peach #F8DCCB`, `rose #F6D5DE`, `lilac #E5DCF5`, `sky #D6E6F7`, `mint #D3EEDF`, `sage #E1E9D1`, `slate #E1E4EA`.

Estados de tarefa do Desktop (`apps/desktop/src/mexerica/theme/states.css`): cada estado tem uma cor de **texto** (lida como palavra) e uma de **preenchimento** (barra e ponto). Feito, trabalhando, esperando, parado e falhou. Barra e ponto nunca levam o significado sozinhos: a contagem em palavras fica embaixo.

Estilo Clássico: o Desktop tem um segundo estilo, independente do claro e escuro (`data-mexerica-style='classic'`, paletas Grafite e Porcelana em `classic.css`). Ele troca só os valores; os nomes dos tokens são os mesmos. Componente novo funciona nos quatro casos (Mexerica escuro, Mexerica claro, Clássico escuro, Clássico claro) sem código especial.

### 3.3 Tipografia

- **Família:** Nunito Variable (`@fontsource-variable/nunito`, licença OFL em `apps/desktop/public/licenses/`) no Desktop, com a pilha `-apple-system, BlinkMacSystemFont, 'SF Pro Text', Inter, system-ui, sans-serif`. iOS e Android usam a fonte do sistema. Código, caminhos e números de terminal usam a mono (`SF Mono, Menlo, Monaco, monospace`); mono não é fantasia de "técnico".
- **Corpo do Desktop:** 13 px, altura de linha 1,45, tracking `-0.005em`, suavização em escala de cinza.
- **Escala do Desktop (px):**

| Papel            | Tamanho | Peso       | Exemplo                                             |
| ---------------- | ------- | ---------- | --------------------------------------------------- |
| Micro            | 11      | 500        | contador, atalho, selo                              |
| Legenda          | 12      | 400 ou 500 | hora, metadado, rótulo de campo                     |
| Descrição        | 12,5    | 400        | texto de apoio sob um título                        |
| Corpo            | 13      | 400        | mensagem, linha de lista                            |
| Controle         | 14      | 500        | título de bloco, botão `md`, título de estado vazio |
| Destaque         | 15      | 600        | título de cartão ou de diálogo                      |
| Título           | 18      | 600        | título de seção grande                              |
| Título de página | 22      | 600 ou 700 | cabeçalho de página e boas-vindas                   |

Código novo usa só estes tamanhos. Os tamanhos 10, 10,5, 11,5 e 13,5 px existem no código e são legado: não use em tela nova e troque quando mexer na tela.

- **Pesos:** 400 texto, 500 rótulo e botão, 600 título, 700 só em título de página ou número grande. Não use 300 nem 800 na UI do app.
- **iOS:** use os estilos de texto do `Theme` (`body = .callout`, `secondary = .footnote`, `caption`, `micro = .caption2`) para respeitar o Dynamic Type. `font(.system(size:))` com número fixo não entra em código novo.
- **Android:** use `MaterialTheme.typography` (`NuphosTypography`, em sp). Não escreva `fontSize` solto.
- **Medida:** texto corrido com no máximo uns 70 caracteres por linha (`max-w-md` a `max-w-prose`; `readableWidth` 720 no iOS).
- Números que se comparam (contagem, custo, tempo) usam algarismos tabulares (`tabular-nums`).

### 3.4 Espaço

Base de 4 px. Valores permitidos: 2, 4, 6, 8, 12, 16, 20, 24, 32 (Tailwind `0.5, 1, 1.5, 2, 3, 4, 5, 6, 8`). iOS: `Theme.Space` (8, 12, 16, 20). Android: os mesmos valores em dp.

- Itens de um mesmo grupo ficam juntos (4 a 8); grupos diferentes se separam mais (16 a 24). Mais espaço acima de um título do que abaixo.
- A folha do Desktop fica a 8 px da mesa (`--sheet-inset`).
- Não use `px` arbitrário (`p-[7px]`) para "acertar" um alinhamento; corrija a estrutura.

### 3.5 Raios

| Uso                                      | Raio  | Desktop                                                             |
| ---------------------------------------- | ----- | ------------------------------------------------------------------- |
| Selo, marca pequena                      | 4     | `rounded`                                                           |
| Campo, botão de ícone `sm`, item de menu | 6     | `rounded-md`                                                        |
| Menu, select, toast, botão de ícone `md` | 8     | `rounded-lg`                                                        |
| Botão de texto                           | 10    | `rounded-[10px]` (iOS `Theme.Radius.button`, Android `ButtonShape`) |
| Cartão, bloco                            | 12    | `rounded-xl`                                                        |
| Folha do workspace, cartão no mobile     | 14    | `--sheet-radius` (iOS `Theme.Radius.card`, Android `CardShape`)     |
| Diálogo grande                           | 20    | `rounded-[20px]` no `Modal`                                         |
| Pílula, avatar, interruptor              | total | `rounded-full`                                                      |

Um elemento dentro de outro arredondado usa raio menor que o de fora (raio de fora menos o recuo).

### 3.6 Elevação e sombra

Elevação se declara uma vez: ou a superfície muda de degrau, ou há sombra suave, ou há borda de controle. Não empilhe borda grossa, sombra grande e brilho no mesmo elemento.

| Nível              | Variável                                                   | Onde                            |
| ------------------ | ---------------------------------------------------------- | ------------------------------- |
| Folha              | `--sheet-shadow`                                           | A folha principal sobre a mesa. |
| Superfície         | `--surface-shadow`                                         | Menu, select, popover.          |
| Superfície elevada | `--surface-shadow-raised`                                  | Diálogo.                        |
| Compositor         | `--composer-shadow` e `--composer-shadow-raised` (em foco) | Caixa de mensagem.              |

No claro as sombras usam o tom da tinta, não preto puro. `shadow-2xl`, sombra colorida, brilho (`0 0 20px` colorido) e sombra dura deslocada não entram.

### 3.7 Camadas

Tudo que flutua usa a escala de `apps/desktop/src/lib/layers.ts` (`z-screen`, `z-modal`, `z-floating`, `z-lightbox`, `z-step-up`, `z-toast`, `z-drag`). Não escreva `z-[…]` para sobreposição; `layers.test.ts` barra.

### 3.8 Movimento

| Movimento                     | Duração                                         | Curva                                         |
| ----------------------------- | ----------------------------------------------- | --------------------------------------------- |
| Resposta de botão e hover     | 150 a 160 ms                                    | `ease-out`                                    |
| Troca de texto                | 150 ms                                          | `ease-in-out`                                 |
| Menu abre / fecha             | 180 / 140 ms                                    | `cubic-bezier(0.16, 1, 0.3, 1)`               |
| Abas                          | 120 ms                                          | idem                                          |
| Página, painel, redimensionar | 280 ms                                          | `cubic-bezier(0.22, 1, 0.36, 1)`              |
| Diálogo abre / fecha          | 340 / 160 ms                                    | `cubic-bezier(0.22, 1, 0.36, 1)`, escala 0,96 |
| Android                       | 200 (conteúdo), 260 (tamanho), 380 (crescer) ms | molas sem quique (`Motion.kt`)                |
| iOS                           | `.snappy(duration: 0.22 a 0.25)`                |                                               |

- Pressionar um botão encolhe um pouco (`active:scale-[0.97]`).
- Saída é mais rápida que entrada.
- Sem quique, sem elástico, sem animação em loop fora de "trabalhando" ou "gravando".
- **Movimento reduzido é obrigatório:** no Desktop, `motion-reduce:transition-none` ou um bloco `@media (prefers-reduced-motion: reduce)`; no iOS, `@Environment(\.accessibilityReduceMotion)`; no Android, a escala do animador do sistema.
- Use as variáveis de `index.css` (`--dropdown-*`, `--modal-*`, `--page-*`) e as classes `t-*` de `src/styles/transitions.css` em vez de criar duração nova.

## 4. Ícones

- **Desktop:** `lucide-react`, traço 1,5 a 2, tamanho 14 px (`h-3.5 w-3.5`) em botão e linha, 16 px em barra de ferramentas, 36 px em estado vazio. O botão só de ícone é o `IconButton` (tem rótulo, vira tooltip e nome acessível). Logos de serviço vêm dos componentes `*Mark` e `ProviderMark`. Logo de provedor de IA (Conecte sua IA, seletor de modelos) vem de `mexerica/connect-ai/logos/marks.ts`, num ladrilho branco com borda para valer no claro e no escuro; a letra fica só para provedor sem logo pública, e a fonte e a licença de cada arquivo ficam no `ORIGEM.md` ao lado.
- **iOS:** `LucideIcon(_:)` (Lucide embutido, 16 pt padrão) e os ícones `mx-*`. SF Symbols só onde o sistema espera (menu nativo, compartilhar).
- **Android:** ícones Material e vetores próprios, tamanho 20 a 24 dp.
- **CLI:** símbolos de texto fixos: `✓` sucesso, `✗` erro, `⊘` negado, `?` aprovação, `●` rodando, `›` selecionado, `❯` prompt, spinner braille a 120 ms.
- Um ícone tem a cor do texto ao lado (`text-tertiary` quieto, `text-primary` ativo). Ícone colorido só para status.
- **Emoji não é ícone.** Emoji só aparece quando é conteúdo da pessoa (mensagem, reação).
- ✨ (`Sparkles`) não é o símbolo de "IA". Use um ícone que diga a ação (enviar, escrever, perguntar).
- Ícone sozinho precisa de nome acessível. Ícone ao lado de texto é decorativo (`aria-hidden`).

## 5. Componentes e quando usar

Antes de criar, procure. No Desktop: Base UI (`@base-ui/react`) primeiro, depois `src/components/ui/*` e `src/components/*`; componente novo só com aprovação. `primitiveGuard.test.ts` barra `<select>` cru, `role="switch"` à mão e botão preenchido redondo feito na tela.

| Preciso de             | Use                                                                                                 | Não use                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Ação com texto         | `Button` (`primary`, `secondary`, `ghost`, `destructive`; tamanhos `xs` 24, `sm` 32, `md` 36, `lg`) | `<button>` estilizado na tela               |
| Ação só com ícone      | `IconButton` (`sm` 24, `md` 28, `lg` 32)                                                            | ícone clicável sem rótulo                   |
| Liga e desliga         | `Switch` (36 x 20, ligado em `action.primary`)                                                      | checkbox para preferência imediata          |
| Escolher um de vários  | `AppSelect` (`components/ui/select.tsx`), `Combobox` quando há busca                                | `<select>` nativo                           |
| Menu de ações          | `Menu` (`components/ui/menu.tsx`), `ContextMenu`                                                    | popover feito à mão                         |
| Diálogo                | `Modal` com `ModalBody` e `ModalFooter`; confirmação com `AppAlertDialog` / `ConfirmDialog` (5.10)  | div fixa com fundo escuro                   |
| Dica                   | `Tooltip` (já vem no `IconButton`)                                                                  | `title=`                                    |
| Aviso de resultado     | `toast` (`components/ui/toast.ts`)                                                                  | caixa de erro sob o botão                   |
| Estado vazio de página | `EmptyState`                                                                                        | ilustração solta e texto centralizado à mão |
| Carregando lista       | `TableSkeleton`, `SkeletonReveal`                                                                   | spinner no meio da página                   |
| Contagem               | `CountBadge`                                                                                        | número em bolha colorida à mão              |
| Status em ponto        | `StatusDot`, `StatusBadge` (com texto)                                                              | só cor                                      |
| Atalho                 | `Kbd`, `ShortcutHint`                                                                               | texto "Cmd+K" solto                         |
| Cabeçalho de página    | `PageHeader`, `SectionHeader`, `Toolbar`                                                            | título com selo ou "eyebrow" em cima        |

### 5.1 Botões

- **Uma ação primária por vista.** O primário é `action.primary` com `text.inverse`. A segunda ação é `secondary`; sair ou cancelar é `ghost`.
- Rótulo diz o que acontece, com verbo: "Conectar", "Enviar convite", "Apagar Bot". Nunca "OK", "Clique aqui" ou "Enviar" quando dá para ser específico.
- Destrutivo (`destructive`) só para a ação que apaga ou revoga, e sempre com confirmação que nomeia o que se perde.
- Desabilitado vai para `surface.sunken` com `text.tertiary` (não fica translúcido). Se a razão não é óbvia, um tooltip ou uma linha de texto diz por quê.
- Carregando: o botão mantém a largura, mostra o rótulo do que está acontecendo ("Conectando…") e não aceita novo clique.

### 5.2 Cartões

- Cartão é para **uma coisa sobre a qual a pessoa age**: um pedido de aprovação, um plano, um conector, um segredo. Lista de coisas iguais é lista, não grade de cartões.
- Nunca cartão dentro de cartão. Dentro de um cartão, separe com espaço e tamanho de texto.
- Cartão usa `surface.raised` sobre a folha (ou `raisedCard` no iOS), raio 12 (14 no mobile) e uma única forma de elevação.

### 5.3 Seletor de modelo e de motor

`components/agent/panel/ModelSelector.tsx` no Desktop, `RuntimePickerSheet` no iOS. Mostra o nome que a pessoa reconhece, o estado (disponível, precisa conectar) e uma linha curta do que muda. Não mostra id cru, nome de fornecedor que a pessoa não contratou nem preço inventado.

No Desktop o seletor tem três colunas (`mexerica/chat/ChatPickerColumns.tsx`): motores, modelos e esforço. A ordem é sempre motor → modelo → esforço. Ao escolher outro motor, os modelos e o esforço dele aparecem na hora (lidos do computador onde ele roda); escolher o modelo é o que leva a conversa para o motor, com a confirmação de sempre quando algo muda. "Onde ele roda" é um detalhe no pé da lista, já escolhido (o computador mais perto primeiro), nunca um passo. A coluna de motores fica visível mesmo enquanto o motor atual ainda não listou os modelos. O painel de detalhes do Bot abre este mesmo seletor nas linhas "Onde ele roda" e "IA usada". Agente local aparece como "Agente · Computador", nunca com a palavra "in" que o servidor grava.

Na lista de modelos de uma conexão (`ConnectionModels`), as variantes `:batch` e `:free`/`:tee` ficam ocultas por padrão, cada grupo com um interruptor (“Ocultar :batch”, “Ocultar :free e :tee”) que só aparece quando a lista tem esse tipo. “Selecionar todos” e “Limpar seleção” valem só para o que está à vista. Quando o provedor diz o que cada modelo faz (OpenRouter, `output_modalities`), aparece a escolha Texto, Imagem, Vídeo e Áudio, aberta em Texto, só se a lista tiver mais de um tipo. Modelo novo dessas variantes ou que não responde em texto chega desmarcado, então também não aparece no seletor de motor até a pessoa marcar. A regra fica em `connect-ai/modelFilters.ts`.

Os modelos do Vercel AI Gateway que estão no Vercel Token Pass aparecem no grupo **Vercel Token Pass**, antes dos grupos da Vercel AI Gateway, e saem dos grupos normais. O grupo é só visual: o valor escolhido continua o id real do modelo e os números 1–9 seguem a ordem visível. A busca “token pass” acha o grupo com todos os modelos do passe. A chave do cartão Vercel avisa que a mesma chave serve o Token Pass e o catálogo completo da Vercel, que é cobrado à parte, e recomenda criar a chave com “Restrict to Token Pass only”.

### 5.4 Cartões de conector e Mexerica Plugins

`mexerica/plugins/*` (`PluginTile`, `ServiceCard`, `ConnectForm`) e os cartões de MCP. Logo do serviço em tamanho único, nome, uma frase do que faz e um estado em palavras (Conectado, Precisa reconectar, Indisponível). O nome visível do catálogo de integrações é sempre **Mexerica Plugins**. A ação é uma só (Conectar, Gerenciar).

Página de Conectores do Desktop (`mexerica/connectors/ConnectorsPage.tsx`, grade em `mexerica/composio/ConnectorBrowse.tsx`):

- Abre na área principal, como a página Plugins, e o botão da tomada na barra lateral fica marcado: ícone e título, uma frase do que é e a ação "Gerenciar conexões" no topo, com a mesma largura e o mesmo espaçamento de Plugins. Não é janela.
- O detalhe de qualquer conector (os nativos, os oficiais como o Titanos, um serviço dos Mexerica Plugins e Agendas) e as subpáginas (Gerenciar conexões, a conta pessoal de um serviço) abrem no lugar da lista, com a trilha no topo ("← Conectores › Titanos", `PageCrumbs`), nunca em janela. Abrir e sair de um conector entram no Voltar do app. Janela fica só para confirmar (ex.: aceitar a permissão ampla).
- Conector nativo por chave (Otto, `mexerica/otto/OttoPage.tsx`): mesma página por serviço, com logo, uma frase do que faz, a lista de contas (nome editável, estado em palavras, redes ligadas em chips, chave por Bot e Desconectar só dela) e, embaixo, o formulário de chave: campo que esconde o texto, botão Conectar e o link "Como conseguir a chave", que abre os passos numerados na própria página. A chave nunca volta para a tela depois de salva. A frase final lembra que o Bot pede o ok na conversa antes de publicar ou agendar. O ok é o cartão de aprovação da conversa: para publicar ou agendar um post, o cartão abre já mostrando o post inteiro, a rede, a conta e o horário, e nada acontece antes de aprovar ali. O post aparece como vai sair (`mexerica/otto/OttoApprovalPost.tsx`): rede e conta, dia e hora por extenso com `Intl`, cada parte do texto em fonte normal, nunca a entrada crua da ferramenta. Post com imagem e artigo não passam pelo cartão: o Bot dá o link do rascunho para publicar no próprio Otto.
- Conector que o servidor ainda não ligou: o cartão diz em poucas palavras quem resolve ("O administrador precisa ligar", sem cortar), e a página dele explica numa caixa `plugin-notice` o que falta e o que a pessoa faz depois ("O administrador precisa ligar o Titanos neste servidor. Depois, você entra aqui com a sua própria conta do Titanos."). Nunca nome de variável nem termo técnico.
- Conector oficial (Titanos, Helium 10, Jungle Scout): clicar no cartão sempre abre a página, conectado ou não. A página lista as contas da pessoa naquele serviço ("Contas conectadas"), cada uma num cartão com o nome (clique no nome ou em Renomear para editar; nome repetido ganha número, "Titanos 2"; vazio volta ao nome do serviço), o estado, Desconectar (com confirmação, só daquela conta) e "Bots que podem usar esta conta", com uma chave por Bot. O botão do topo diz "Conectar" sem conta e "Conectar outra conta" com conta. Cada conta começa sem Bot liberado.
- O mesmo desenho vale para toda conexão com contas (`mexerica/connector-accounts/ConnectorAccountsPage.tsx`): os conectores oficiais, cada serviço dos Mexerica Plugins e a Google Agenda. O logo real do serviço fica numa moldura neutra (`LogoFrame`), 40 px no topo e 28 px no cartão; marca preta sobre branco aparece clara no tema escuro. Abaixo do nome vai a frase do que o serviço faz. A frase de como as contas começam fica logo abaixo de "Contas conectadas". Cada conta é um cartão com nome editável, o login da conta (sem estado quando está tudo certo; só "Reconectar" e afins em aviso), os botões dela e, separados por um fio, "Bots que podem usar esta conta". Cada Bot diz "Pode usar" ou "Não pode usar", nunca "Ainda não escolhido". Quando a conta separa as ações, um Bot liberado mostra Ler / Personalizar / Tudo, com uma legenda de uma linha que explica as três; em Personalizar, as ações escolhidas aparecem em palavras ("Ler, Criar") com o botão "Alterar ações". Personalizar e Tudo sempre pedem confirmação, numa janela sem ícone de alerta cujo título diz de qual Bot e de qual conta são as ações ("O que Vendas pode fazer em ana@…"; na página do próprio Bot, "este Bot"), com o botão "Salvar"; em Tudo, o texto diz só que o Bot pode fazer tudo o que a conta permite, inclusive ações que surgirem depois. Conta dos Mexerica Plugins começa fechada; Agenda, contas próprias e servidor MCP da equipe começam abertos até alguém desligar. Na Agenda, "Agendas que os Bots podem ver" (cada uma com "Pode ver" / "Escondida dos Bots") vem antes da lista de Bots, cada bloco com título próprio. O servidor MCP da equipe e as contas próprias (GitHub, Linear, Google direto) continuam na página delas e ganham a mesma lista de Bots dentro de cada conexão.
- Conexão por chave colada (Calendly, `mexerica/calendly/`): usa o mesmo `ConnectorAccountsPage`, com o logo real numa `LogoFrame`, e abre a partir de Agendas (linha "Outras agendas"), com a trilha "← Conectores › Agendas › Calendly" (`ConnectorHeader.parent`), nunca uma segunda trilha dentro da página. Sem conta, mostra três passos numerados (abrir o serviço e criar a chave, marcar as permissões com o nome simples e, embaixo, a dica discreta "No Calendly: users:read", colar a chave num campo que esconde o texto). A chave nunca volta à tela: o cartão mostra só "chave terminada em" e os 4 últimos caracteres. Por Bot, "Pode usar"/"Não pode usar" e Ler / Personalizar / Tudo, com a confirmação de sempre. Permissão faltando vira um aviso que diz o que o Mexerica não consegue fazer, com "Abrir o Calendly" e "Colar uma chave nova"; desconectar confirma em janela e diz que a chave continua no serviço.
- Página do Linear (`mexerica/linear/LinearPage.tsx`): o topo diz só "Os seus Bots leem, criam, editam e comentam issues do Linear por você, e nunca apagam nem arquivam." Sem conta, o título é "Escolha como conectar" (sem "Contas conectadas" nem frase de vazio) e as portas ficam inline na página, sem cartão em volta, separadas por fios. **Entrar com o Linear** é o botão primário enquanto o campo da chave está vazio e diz "O jeito mais simples. Abre o navegador para você entrar na sua conta do Linear."; com texto no campo da chave, "Entrar" vira secondary e **Conectar** é a única ação primária da vista; **Linear da equipe** (sem a palavra "workspace" em pt-BR) diz "O administrador conecta o Linear da empresa para toda a equipe.", tem o botão "Conectar para a equipe" e, para quem não é administrador, "Peça ao administrador da equipe."; **Chave pessoal** tem a frase "A chave fica guardada no servidor. O Bot nunca a vê." e 3 passos numerados — "Abra a página de chaves do Linear." com **Abrir o Linear** e o terciário "Fica em Settings › Security & access.", "Clique em New API key, dê um nome (ex.: Mexerica) e copie a chave." e "Cole a chave aqui." com o campo `lin_api_…` e **Conectar**. Porta que o servidor não oferece some (sem botão desabilitado nem motivo): quando só a chave existe, o título vira "Conecte com uma chave pessoal", somem o subtítulo "Chave pessoal" e a linha de indisponibilidade, e fica só a frase da chave seguida dos passos. Chave recusada deixa a borda do campo em `warning` e `aria-invalid` até digitar de novo, além do toast traduzido pelo código ("Não foi possível conectar o Linear"); erro nunca aparece em caixa inline nem com texto cru. Enquanto carrega, a página mostra um esqueleto com o cabeçalho e a forma de um cartão. Cada conta usa o cartão de `ConnectorAccountsPage`: o detalhe começa pelo tipo ("Conta pessoal · Pomar · ana@example.com" ou "Conta da equipe · Acme"), omite a organização quando ela é igual ao nome da conta e usa "Chave terminada em X9z1" (sem bolinhas); na conta pessoal, "Esta conta só é usada quando você conversa direto com o Bot." fica no cabeçalho do cartão, logo abaixo do detalhe. A legenda "Cada conta começa aberta para os seus Bots. Desligue os que não devem usar." fica abaixo do título de contas e some enquanto o aviso de conta conectada aparece. O aviso é uma linha calma com ícone Check (`status.success`): "Conta conectada. Os seus Bots já podem usar; desligue abaixo o que não quiser." Cada conta tem "Liberar para Bots novos" com a lista real quando ligada ("Um Bot criado depois já começa com: Ler, Criar, Editar, Comentar.") ou "Um Bot criado depois começa sem acesso a esta conta." quando desligada; a chave grava as quatro ações ou nenhuma. Com a conta separando ações, cada Bot é uma linha de tabela: nome, as quatro caixas em colunas alinhadas sob um cabeçalho único (Ler, Criar, Editar, Comentar), "Pode usar" / "Não pode usar" e a chave; Bot desligado mantém as caixas desmarcadas e clicáveis, e marcar uma liga o Bot só com aquela ação (grava só aquele verbo), enquanto a chave liga/desliga grava as quatro ou nenhuma. Ao chegar a 10 contas, a legenda troca pelo limite e **Conectar outra conta** fica desabilitado. Renomear e Desconectar só aparecem para quem pode gerenciar a conta; Desconectar pede confirmação e, na conta de chave, avisa que a chave continua no Linear. Servidor antigo sem a rota do Linear mantém a página anterior; com o servidor dizendo que não separa Bots, a lista de Bots e "Liberar para Bots novos" somem e a conta mantém só o cabeçalho com o detalhe.
- A busca fica presa no topo enquanto a lista rola; a lista de categorias fica presa logo abaixo dela.
- Ao abrir (aba Todos, sem busca e sem categoria) a janela mostra a fileira **Populares** e as 8 primeiras de cada categoria, com "Ver todos (n)" no título da categoria. A categoria escolhida, a busca e as outras abas listam tudo, uma página por vez ao rolar, desenhando só as linhas visíveis.
- Cada caminho aparece uma vez: adicionar é o próprio catálogo; "Gerenciar conexões" é a ação do topo da página; o servidor MCP próprio é o link "Não achou? Adicione um servidor MCP próprio" no fim da lista.
- O cartão não leva selo de origem. A linha abaixo do nome é a nossa frase traduzida; sem ela, a linha fica vazia (nunca a frase da categoria repetida nem o texto do catálogo em inglês fora do inglês).
- O logo carrega sob demanda sobre um quadrado neutro (`state.hover`); sem logo, ou se ele falhar, a inicial aparece no mesmo quadrado neutro, sem cor própria.

Exceção à escala (pedido do dono, 18/12/2026): o selo de origem "Mexerica Native" e "Mexerica Plugins" (`SourceTag`), que hoje só aparece na lista de conexões dos Bots, onde as duas origens se misturam, usa 8 px com peso normal, e não o Micro de 11 px/500, para não competir com o nome do serviço.

### 5.5 Chat

- A mensagem da pessoa fica numa bolha (`.user-message-bubble`); a resposta do agente é texto corrido na folha, sem bolha.
- Chamada de ferramenta aparece como uma linha com rótulo traduzido e estado (`ToolPartView`, `ToolRunView`). Nunca nome cru de ferramenta nem prefixo `mcp__`. Use `tool-labels.ts`.
- O compositor é `surface.raised` com `--composer-shadow`; em foco ganha a sombra elevada e o contorno de foco.
- Atalhos rápidos de envio (`mexerica/quick-send/QuickSendKeycaps.tsx`) aparecem como botões `ghost` `xs` com `Kbd` e `Tooltip` ao lado do botão de enviar só quando a mensagem tem conteúdo e o envio está livre (`⌘↵` para enviar agora furando a fila durante turno ativo, nunca quando há cartão de decisão aberto no mesmo painel; `⌥⌘↵` para enviar e ir para a próxima conversa pendente).
- Menção e recurso viram chips (`atlas-mention`, `chat-resource-chip`).
- **Desfecho de etapa delegada** (`mexerica/berga/TowerDetail.tsx`): a palavra do estado fica em `font-medium` com o mesmo token de cor do ícone, e o Bot aparece em `text.secondary` como "· Bot {nome}" (`Bot {name}`). Cada estado tem ícone e cor próprios, usando só tokens e ícones lucide: Concluída (`CircleCheck`, `status.success`), Bloqueada (`TriangleAlert`, `status.danger`), Incompleta (`Contrast`, `status.warning`), Precisa encaminhar (`Forward`, `status.attention`) e Aguarda revisão (`Clock3`, `status.warning`); um relatório sem desfecho segue como antes, com o token do ícone do status. Um pedido `failed` sem etapa `failed`/`stopped` mas com etapas pausadas por desfecho mostra só "Precisa de você" no selo do painel de detalhe (sem contagem), com ícone de atenção, nunca "Falhou"; a linha de meta traz "{done} de {total} concluídas" (singular "1 de {total} concluída"), "{count} esperam você" (singular "1 espera você", omitida quando zero) e "Criada às {hora}", separados por "·". O resumo do desfecho fica sempre visível em texto puro; "Ver detalhes" (`<details>` sem caixa, com `ChevronRight` de 14 px que gira 90° respeitando `motion-reduce`) abre só Evidência e Próximos passos com recuo, em texto puro, quebra de linha preservada (`whitespace-pre-wrap`) e sem Markdown nem HTML. O título da etapa fica em 14 px `font-semibold` (pedido do dono, acima do peso 500 do papel Controle) e o link "Abrir conversa" (`Open conversation`) usa `text.link`, alinhado à linha do título; as etapas são separadas por fio `line.control/60`. Uma resposta retida aparece logo abaixo da etapa com ícone pequeno de atenção e texto em `text.secondary` ("Chegou uma resposta mais nova depois que a etapa terminou. Abra a conversa para revisar."). Bloqueios e falhas ficam antes de conclusões rotineiras no aviso e na lista de atenção. Na lista, sem seleção, a linha do pedido mostra "1 de 6 etapas" e o estado (quando pausado por desfecho, só "Precisa de você", sem repetir a contagem). Com um pedido ou item aberto em tela larga, a lista vira uma coluna de 288 px à esquerda (`surface.panel`, `w-72`) só com ícone, título e estado curto, sem etapas, e continua clicável para trocar o detalhe; os filtros compactos mostram só a busca e o seletor de estado, e executor e origem ficam no botão "Filtros", que abre um popover com os dois seletores, a contagem ativa (executor e origem preenchidos) em selo no botão e "Limpar filtros" dentro do popover. O detalhe ocupa a área central (`surface.sheet`, `flex-1`), com conteúdo de até 864 px (`max-w-[54rem]`) centralizado na área do detalhe (`mx-auto`) e recuo de 32 px (`p-8`); o cabeçalho (`TowerDetailHeader`) fica em três faixas: selo de estado e meta à esquerda com o fechar (X) na borda direita da coluna (Voltar abaixo de 56 rem), título de 22 px em largura cheia e as ações numa linha própria abaixo do título, sem nada flutuando. Com o detalhe aberto, "Abrir conversa de origem" é a ação primária e "Conversar com o Berga" no cabeçalho da Torre fica secundário; sem detalhe aberto, o botão do cabeçalho volta a ser primário, mantendo uma ação primária por vista. As etapas e desfechos ficam no centro. Sem seleção, a lista e a visão geral continuam como antes, lado a lado. Abaixo de 56 rem, uma tela por vez: o detalhe esconde a lista e mostra o botão Voltar. Na linha de contagens do `TowerHeader`, estados zerados são omitidos e o formato é número antes do estado, sem parênteses ("1 aguardando você · 2 em andamento · 1 com bloqueio"); um pedido "Precisa de você" conta em "aguardando você".
- **Pessoa removida** (conta excluída e anonimizada; o servidor marca `removed`): no lugar do nome aparece "Pessoa removida" no idioma do app, e o rosto é neutro: sem foto, sem iniciais e sem degradê, só o ícone de pessoa (`UserRound` no Desktop, `user-round` no iOS, `Icons.Outlined.Person` no Android) em cor terciária sobre fundo neutro (`surface.hover` no Desktop, `surface.sunken`/`surfaceVariant` nos celulares), com o rótulo como nome acessível. Vale para autor de mensagem, citação, "via" de Bot, dono e participantes da conversa. Desktop: `mexerica/removed-person/` e a prop `removed` do `Avatar`; iOS: `Mexerica/RemovedPerson/`; Android: `mexerica/removed/`; CLI: `mexerica/removed.rs`.
- Citação de linhas de arquivo/diff ou trecho de plano no Desktop (`mexerica/citations/SelectionCiteToolbar.tsx`, `CitationChip.tsx`): ao selecionar texto num visualizador de arquivo, artefato ou plano, abre uma barra flutuante `surface.raised` (`bg-composer`, borda `line.control`) com `Button` (`ghost`) para citar e `InputGroup` opcional para comentário; no compositor, cada citação vira um chip revisável (`bg-agentCanvas`, borda `line.control`, texto `12 px` e referência de arquivo em mono `11 px`) isolado por conversa (`draftKey`), enviado com texto de reserva legível após o texto digitado.
- Texto longo de raciocínio fica recolhido.
- Medidor de uso da conversa (`mexerica/chat/ChatContextStatus.tsx`): anel de progresso num `IconButton` à direita do rodapé do compositor. Clicar, tocar ou Enter abre um popover ancorado (5.7, nunca janela; Esc fecha e devolve o foco). Título "{percent}% do espaço da conversa usado" (13 px, 500, `text.primary`) e a frase "Restam {left} de {limit}." em `text.secondary`; depois, só espaço (sem fio) e a tabela: "Total usado" com só o número usado em `text.primary` 500, e as partes "Lido pela primeira vez", "Relido da conversa", "Guardado para a próxima resposta" e "Escrito na última resposta" em `text.secondary` 400, todos os números em `tabular-nums` no formato do idioma. Cada parte só aparece quando o provedor informa o número; quando vem só parte delas, uma linha de 12 px em `text.tertiary` diz "Este provedor não informa os outros detalhes.". Sem detalhe nenhum, fica só o total. Nunca "contexto", "cache" nem "token" no popover.
- Item salvo pelo Bot ou pelo Berga (`mexerica/chat/CreatedItemLine.tsx`): uma linha só, nunca o resultado cru da ferramenta. Ícone de sucesso, frase curta ("Nota salva: …", "Contato atualizado: …"), **Abrir** e, quando o servidor manda o necessário, **Desfazer** (ícone `Undo2` com texto). Depois de desfazer, a frase fica riscada e o aviso curto ("Desfeito", ou "Mudou depois; abra para editar") toma o lugar do botão; sem modal nem confirmação. O que espera o ok da pessoa (Salvar sozinho desligado, ou troca de um valor salvo) vem numa segunda linha com ícone tracejado (`CircleDashed`), a mudança escrita por extenso ("Contato: antigo → novo") e um botão com verbo (**Salvar** ou **Substituir**); nada é gravado antes do clique.
- Tarefas e comandos em segundo plano no chat (`mexerica/chat/InlineBackgroundWork.tsx`): quando há sub-tarefas paralelas (ativas ou recém-concluídas) ou comandos rodando no runtime, a linha de status abaixo do chat vira um controle expansível **inline** (sem modal) com contagem em `tabular-nums`, lista limitada em altura com rolagem interna (`max-h-72`), paginação incremental a partir de 12 itens e saída de comando carregada sob demanda e truncada (com teto de 32 KB). Esc fecha o painel e devolve o foco ao botão.
- Bloco visual do Bot (`render_ui` ou cerca `mexerica-ui`) só aparece na resposta do Bot, nunca na mensagem da pessoa, e só se o app o desenhar (`DESKTOP_UI_CATALOG`). O `info-card` é um cartão `surface.muted` com título, números grandes e variação com seta e cor de status (`status.success` quando melhora, `status.danger` quando piora, `text.tertiary` sem mudança). Bloco inválido ou que o app não desenha mostra o texto de reserva em Markdown, sem erro na tela; enquanto chega, "Preparando o bloco…". No Android e no iOS o mesmo cartão é nativo (`raised` com contorno `outline`, verde `success` quando melhora, `destructive` no Android e `attention` no iOS quando piora, `muted` sem mudança); cada app anuncia em `uiCatalog` só o que desenha.
- Prévia de link (`link-preview`, só no Desktop por ora): cartão `surface.muted` que é o próprio link, com o site em `text.tertiary` e ícone de link, título em `text.main` (até 2 linhas), descrição em `text.secondary` (até 2 linhas) e a imagem à direita, recortada. Título, descrição e imagem vêm do nosso servidor, que visita o site assim que a mensagem aparece, antes do clique (o texto da chave diz isso); o app nunca acessa o site e só mostra imagem `data:` conferida. Antes da resposta, ou com servidor antigo, o cartão mostra o que o Bot escreveu. Equipe com prévias desligadas vê só o link sublinhado. A chave fica em Configurações → Geral, ligada por padrão, e só o administrador muda.
- Mapa (`map`, só no Desktop por ora): cartão `surface.muted` com título opcional em `text.main`, a imagem do mapa (2:1) desenhada pelo nosso servidor com os pinos numerados e a linha "© OpenStreetMap contributors" dentro dela, a lista dos lugares com o número em selo neutro (`surface.hover` com fio `line.control`), o rótulo em `text.main` e as coordenadas em `text.tertiary`, e "Abrir no mapa" em `text.link` no rodapé, que abre o openstreetmap.org no navegador. O app nunca fala com o servidor de mapas: só mostra a imagem SVG `data:` que o nosso servidor montou. Antes da resposta aparece um bloco `surface.hover` pulsando; com mapas desligados, servidor antigo ou falha, fica só a lista. A chave "Mapas no chat" fica em Configurações → Geral, ligada por padrão, e só o administrador muda.
- Visual na resposta do Bot (`mexerica/chat/WideReplyImage.tsx`): a imagem que o Bot cita no meio da resposta (`![legenda](assets/…)`, enviada pelo runtime) aparece inteira, na largura da mensagem, até 384 px de altura (`max-h-96`), com borda `line.control`, fundo `surface.sheet` e cantos arredondados; o clique abre o lightbox. O texto alternativo é a legenda do Bot, no idioma da pessoa. Vídeo, áudio e PDF citados mantêm o quadrado de mídia. Diagrama em bloco `mermaid` é desenhado no tema do app, com zoom e tela cheia; o cabeçalho diz "Diagrama" no idioma do app (nunca "mermaid") e os botões de zoom ficam numa calha à esquerda, sem cobrir o diagrama. A validade do arquivo aparece no formato de data do idioma do app. A chave "Visuais nas respostas" fica em Configurações → Geral, ligada por padrão, e só o administrador muda; desligada, os Bots deixam de criar visuais.
- **Incógnito** (`mexerica/private-room/Incognito.tsx`): botão só de ícone (`HatGlasses`, `IconButton` com dica) no topo da conversa do Bot, à direita. Abre um painel ao lado do chat, como a Torre de controle: redimensiona pela borda esquerda, expande sobre o chat e fecha com Esc. Tem compositor próprio e mostra a IA que responde. A confirmação do computador do Bot só aparece quando ele roda em outro computador, na primeira vez, num passo só com o código de segurança; se o código mudar antes de confirmar, mostra o novo para conferir de novo. Aparelho sem nome aparece como "Computador do Bot". Nunca mostra id de aparelho nem erro cru.
- Anotação de imagem anexada (compositor do Desktop): no lightbox de uma imagem anexada antes do envio, "Anotar" abre a sobreposição com desenho livre, seta, texto curto e borracha, desfazer e limpar, com paleta só de tokens semânticos compartilhados em `.theme-dark` (rótulo neutro "Destaque"/"Accent"). A barra de ferramentas substitui a `ViewerBar` no `BarDock` para nunca cortar em telas estreitas ou imagens altas. A exportação é não-destrutiva (salva um novo arquivo sobre o original em resolução total).
- **Ditado persistente** (`mexerica/voice/GlobalVoiceInputIndicator.tsx` e `DictationBar.tsx`): o ditado fica ligado à conversa de origem ao trocar de aba. Quando a conversa de origem sai da tela, uma pílula flutuante discreta (`z-floating`, `surface.raised`, borda `line.control`, sombra `--surface-shadow`, `rounded-full`) aparece centralizada no topo com o ponto de gravação (ou spinner na transcrição), o nome da conversa de origem (botão `ghost` para voltar), o tempo em `tabular-nums` e os botões `IconButton` **Parar e salvar rascunho** (`Square`) e **Descartar** (`X`); mudanças de fase são anunciadas via `sr-only` `role="status"` sem repetir o cronômetro. Na `DictationBar`, o botão **Anexar gravação de áudio** (`Paperclip`) só aparece quando o modelo selecionado declara suporte real a áudio nativo.

### 5.6 Aprovação

`views/inbox/ToolApprovalCard.tsx`, o cartão de aprovação da conversa, `mexerica/skyberga/ApprovalCard.tsx`, os cartões de pergunta, segredo e plano do iOS. Regras:

- Título diz o que o agente quer fazer, em linguagem da pessoa ("Enviar e-mail para 3 pessoas"), e o detalhe técnico fica recolhido.
- Duas ações: aprovar (primária) e negar (`secondary` ou `ghost`). Se houver "aprovar sempre", ele é a terceira e menos destacada.
- Enter só confirma depois que o cartão recebeu o foco de propósito; um Enter que já vinha da digitação não aprova nada.
- O cartão sai da lista quando o pedido acaba, e a pessoa vê o resultado em palavras.
- Cartões de pergunta e decisão (`DecisionOptions`, `DecisionTitle`): opções em linhas verticais compactas de largura total (`OPTION_ROW`), alinhadas à esquerda, numeradas de `1` a `9` (índice `aria-hidden` em `tabular-nums`, sem número a partir da 10ª) com atalhos reais preservados (`⌥⌘1–9` / `Ctrl+Alt+1–9` no chat com `aria-keyshortcuts` em formato WAI-ARIA `Meta+Alt+N` / `Control+Alt+N`, e `1–9` na Caixa de entrada enquanto os atalhos estiverem ativos) e ações secundárias (`Other…`, `Snooze`, `Dismiss`) em linha própria abaixo com `PILL` (`rounded-[10px]`). Na seleção múltipla ou em várias perguntas, a opção marcada usa `state.selected` com ícone de check. Quando há origem ou assunto (quem perguntou em outra conversa ou a tarefa sob um Bot), ele vai acima do título em 12 px `text.tertiary`, sem caixa alta.

### 5.7 Popover, menu e select

`surface.raised`, borda `line-control` a 60%, raio 8, sombra `--surface-shadow`, padding 4, largura mínima 180. Abrem com `--dropdown-open-dur`. Item de menu tem 28 a 32 px de altura e ícone de 14 px.

### 5.8 Toast

Base UI Toast, montado uma vez em `main.tsx`. Erro vindo do servidor passa por `toast.apiError(título, erro)`; `toast.error` só para texto que você escreveu. Um toast tem título curto e, se ajudar, uma ação ("Abrir pasta").

### 5.9 Parar Bots na barra do topo

`mexerica/computer-use/ComputerUseControl.tsx`, na barra do topo do Desktop, antes do indicador de diagnóstico. Não aparece quando nenhum Bot usa o computador.

- Com um Bot usando a tela, os apps ou o terminal neste computador no último minuto: botão `ghost` `sm` "Parar Bots", com a mão (`Hand`) em `text-warning`. Ele para todos os Bots aqui e corta o que já foi pedido.
- Parado: `role="status"` com o ícone `CirclePause` em `text-warning`, o texto "Bots parados neste computador" e o botão `secondary` `xs` "Retomar".
- Retomar existe só no próprio computador. O celular e o Bot nunca retomam.
- Falha ao parar ou retomar vira `toast.apiError`. A explicação longa fica no `Tooltip`, nunca em `title=`.

### 5.10 Diálogos

Todo diálogo do Desktop usa o `Modal` (`components/Modal.tsx`) com as partes de `mexerica/dialog/ModalLayout.tsx`; a confirmação curta usa o `AppAlertDialog`, que tem a mesma moldura. Ninguém monta diálogo com `Dialog.Popup` do Base UI nem com div fixa. O `Modal` desenha a moldura e o cabeçalho; o corpo e o rodapé não têm margem própria, por isso todo conteúdo vai dentro das partes:

- **Moldura:** `surface.sheet`, borda `line.control`, raio 12 (20 no `appearance="prompt"`), sombra `--surface-shadow-raised`, fundo `--modal-scrim` sem desfoque. Largura de 420 a 560 px conforme o conteúdo, no máximo 80% da altura da janela.
- **Cabeçalho:** título de 15 px/600, descrição opcional de 12,5 px em `text.secondary`, X de fechar no canto. Margem de 20 px dos lados e 16 px em cima e embaixo.
- **Corpo (`ModalBody`):** 20 px dos lados e 8 px embaixo (24 px até os botões), texto de 13 px. Rola por dentro quando passa da altura.
- **Rodapé (`ModalFooter`):** botões `sm` alinhados à direita, 8 px entre eles, 20 px dos lados e 16 px em cima e embaixo. Ordem: cancelar (`ghost`) antes da ação principal (`primary`, ou `destructive` quando apaga). Spinner, contagem ou motivo vão à esquerda em `status`. A linha acima do rodapé só aparece enquanto há conteúdo rolando por baixo dele; parado, superfície separa.
- **Nada para fazer:** a lista vazia vira `ModalEmpty` (título e uma frase) ou uma frase de status no corpo; a ação principal fica desabilitada e o botão de sair diz "Fechar" em vez de "Cancelar".
- Uma ação principal por diálogo. Esc e o X fecham, a não ser que algo esteja em andamento; o foco volta para quem abriu.
- `modalLayout.test.ts` barra rodapé ou corpo de `Modal` sem margem e diálogo novo montado com o Base UI fora de `components/ui`.
- **Janela de chave (Desktop, Skyberga):** quando a chave não pode passar pela tela do app, ela é colada numa janela nativa separada (`electron/main/mexerica/skyberga/credential-page.ts`). Essa janela segue a mesma moldura do diálogo, com as cores lidas dos tokens (claro do Desktop e Ardósia): título com o nome do provedor ("Chave da OpenAI"), uma frase, o campo com colar e mostrar dentro dele como botões de ícone, Cancelar (`ghost`) e Salvar (primário), que confere a chave com o provedor antes de guardar. Se a pessoa já salvou a chave do mesmo provedor em Conecte sua IA, a janela oferece "Usar a chave já salva" antes do campo.
- **Detalhe técnico recolhido:** nas telas de ajustes, modelo, nome de variável, regra de segurança e explicação longa ficam atrás de "Saiba mais" (`<details>`), nunca em caixa de aviso aberta.

### 5.11 Modo privacidade para compartilhamento de tela (Broadcast Mode)

`mexerica/broadcast-mode/*` (Desktop por ora; iOS, Android, extensão e CLI não têm compartilhamento de tela local). Mascara visualmente e-mails, IPs, chaves/tokens e valores monetários via CSS Custom Highlight API (`::highlight(broadcast)`) usando só tokens semânticos (`text.tertiary` no preenchimento da máscara, `text.primary` no cursor de campos), sem alterar o texto real, o rascunho nem o que é copiado ou enviado.

- **Ativação:** interruptor `Switch` em Configurações → Privacidade (com atalho `Kbd` `mod+shift+b` e aviso explícito de que é mitigação apenas visual), menu Visualizar e paleta de comandos (`⌘K`). Desligado por padrão.
- **Indicador ativo:** pílula flutuante discreta (`BroadcastModeHost`, `z-floating`, `bottom-4 right-4`) em `surface.raised` com borda `line.control` (elevação única), ícone Lucide `EyeOff`, texto `text-xs` ("Modo transmissão ativado") e `Button` `ghost` `xs` ("Desativar"), respeitando `motion-reduce:transition-none`.

### 5.12 Contadores da barra lateral

`mexerica/home/SidebarStatusBadges.tsx` e `sidebarStatusCounts.ts` (Desktop): cada grupo recolhido e lista recolhida de sub-tarefas mostra, só quando há algo, contadores compactos com tooltip e texto para leitor de tela ("3 esperando você", "1 falhou"): a espera usa o `CountBadge` `md` (20 px, número de 11 px, corte em `9+`) em `action.primary`, o mesmo token do ponto laranja da linha, não `status.attention`; a falha usa `CircleAlert` em `status.danger` com o número ao lado (`1`…`9`, `9+`). Nas linhas abertas de conversa ou Bot, a pílula de espera só aparece com 2 ou mais (com 1 fica só o ponto laranja); a falha mostra um único `CircleAlert` em `status.danger`, sem número, com tooltip "Failed" traduzido, substituindo o alerta cinza próprio da linha quando os contadores estão ligados. Pílula e ícone ficam presos na borda direita do horário; a seta de dobrar e o menu ficam antes deles e não os empurram para dentro. No grupo recolhido e no cabeçalho das sub-tarefas a contagem soma os Bots e sub-tarefas; aberto, cada linha mostra o próprio total (num Bot, a conversa dele e as sub-tarefas, mesmo dobradas). Em zero, ou com a opção desligada em Configurações → Aparência, no grupo Sidebar (Barra lateral), nada aparece.

## 6. Padrões de tela e estados

Toda tela nova prevê os estados abaixo antes do PR.

| Estado                   | Como fica                                                                                                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vazio (primeiro uso)** | `EmptyState`: ícone quieto de 36 px, o nome da função como título, uma ou duas frases do que ela faz e por que vale a pena, e no máximo uma ação primária (mais, opcionalmente, "pedir ao agente"). Uma Mexeriquinha pode aparecer aqui. |
| **Vazio por filtro**     | Uma linha de texto no lugar da lista ("Nenhuma tarefa com esse filtro") e o jeito de limpar o filtro. Sem ilustração.                                                                                                                    |
| **Carregando**           | Esqueleto com a forma do conteúdo (`surface.muted`). Spinner só em ação curta dentro de botão ou linha. Nada de tela branca.                                                                                                             |
| **Erro**                 | Toast com o que aconteceu e o que fazer. Se a tela inteira não carregou, uma linha de texto e "Tentar de novo" no lugar do conteúdo. Nunca pilha de erro, código interno ou texto do servidor sem tradução.                              |
| **Desabilitado**         | Visual de `surface.sunken` + `text.tertiary`, cursor `not-allowed`, e o motivo quando não é óbvio.                                                                                                                                       |
| **Sucesso**              | Mudança de estado na própria tela (o item aparece, o botão vira "Conectado"); toast só quando o resultado não está à vista.                                                                                                              |
| **Esperando a pessoa**   | `status.attention` (`action.primary` na barra lateral, o mesmo do ponto laranja), contagem em `CountBadge` e o texto do que se espera.                                                                                                   |

Layout:

- Desktop: mesa (`surface.canvas`) com barra lateral e a folha recuada de 8 px; conteúdo alinhado à esquerda, com largura legível. Centralizar só estado vazio, boas-vindas e diálogos curtos.
- Escolha de como começar (ex.: a tela "Crie um Bot", `components/sidebar/BotStartIntro.tsx`): bloco centralizado de até 640 px, com as Mexeriquinhas em grupo, título de página, uma frase do que é a coisa e os caminhos como cartões de escolha iguais. Cada cartão é um botão inteiro com ícone na linha do nome, o nome e uma linha do que faz; uma coluna na janela estreita e duas a partir de 512 px de largura do bloco (container query). O caminho principal tem a borda em `action.primary`, sem preenchimento laranja. Não é a grade de cartões do anti slop (seção 11): cada cartão é uma ação diferente, e são no máximo quatro.
- Tabela e lista que abrem um item: a linha inteira abre, com cursor de mão e o destaque de hover da linha; botões, links e caixas de seleção dentro dela mantêm a própria ação, e selecionar texto não abre. Pelo teclado, Tab chega ao nome e Enter abre. Na `Table`, basta passar `onPrimaryAction`.
- Página de configurações: título, uma frase de contexto e grupos com título pequeno; uma linha por opção, com o controle à direita.
  - Em área estreita (o painel do Bot, 304 px), o controle desce para baixo do nome quando não cabe ao lado; o texto nunca quebra palavra por palavra. `SettingsRow` e `SettingsSubRow` (`mexerica/voice/SettingsCard.tsx`) já fazem isso: o nome tem base de 144 px (128 px na sub-linha) e a linha quebra com `flex-wrap`. Cada linha diz em uma frase o que o controle faz para a pessoa; selo ao lado do título diz o estado em palavras ("Lê em voz alta, sem ligação"), nunca um termo que precise de explicação.
  - Exemplo: Ajustes › Segurança (`mexerica/security/SecurityList.tsx`). `SecurityBlock` põe o título (14 px, 600) e a frase fora do cartão; o cartão (`surface.raised`, raio 12, linha de controle) tem as linhas separadas por fio. `SecurityRow` é ícone Lucide de 16 px, nome, linha cinza (`text.tertiary`) e uma ação à direita: `Switch`, botão `ghost` com verbo ("Conectar") ou o menu ⋯ (`RowMenu`) para o que remove. Lista vazia dentro do bloco segue o estado vazio (ícone de 36 px, título, uma frase e no máximo uma ação).
- Subpágina de configurações (ex.: Conecte sua IA): o que antes abriria uma janela (adicionar, detalhe de um item) abre como página dentro da própria seção, com a trilha no topo (“← Conecte sua IA › Adicionar conexão › OpenRouter”, `PageCrumbs`). A primeira página é a lista (“Suas conexões”), com uma linha por item que abre o detalhe, as assinaturas entradas neste computador e o que resta de cada limite (“5h: resta 57%”, `quotaRows`); a ordem da lista é a corrente de alternativas da equipe (a mesma de Agentes › Fallback), mudada pelas setas de subir e descer, com a frase de que vale para toda a equipe; “Tirar da ordem” liga a conexão de cima à de baixo e leva a linha para “Fora da ordem”, de onde “Pôr na ordem” a devolve ao fim (antes de a equipe ter uma corrente, todas as linhas estão na ordem); abaixo da lista, “Modelo padrão para Bots novos” escolhe uma conexão e um dos modelos dela (só administrador muda; aparece só quando o servidor tem o recurso); “Adicionar conexão” mostra os grupos (Assinaturas, Planos de código, Chaves de acesso, Endereço próprio) com busca. Entrar numa assinatura também é página (“← Conecte sua IA › Adicionar conexão › Codex”): o código de uso único, “Abrir” e “Aguardando aprovação…” aparecem nela, e sair pela trilha cancela o login como o “Cancelar login” (`PlanSetupPage`, que dá aos fluxos de diálogo um `frame` de página). Janela fica só para confirmar o que não tem volta (remover). Peça interna nunca aparece no texto: a pessoa vê o provedor e o modelo.
- Formulário de conectar um serviço com chaves (ex.: Ajustes › Arquivos e armazenamento › Conectar meu armazenamento, `mexerica/files/ConnectStorage.tsx`): é subpágina da seção, com o botão de voltar no topo, nunca janela. Primeiro a escolha do serviço como `RadioGroup` de cartões: cada cartão tem a logo do serviço num ladrilho branco com borda (vale no claro e no escuro; origem e licença em `mexerica/files/logos/ORIGEM.md`), o nome e uma frase de para quem ele serve, e o selo "Em teste" quando o serviço ainda está em prévia, com uma frase de aviso logo abaixo. A introdução tem uma frase do que é e, sob "Escolha o serviço", só "Você paga direto ao serviço.". Ao escolher, "Como conectar o …" com 3 passos numerados curtos (sem parênteses, sem caixa em volta) e o link "Como conseguir as chaves", que abre o guia do serviço no docs.mexerica.app (em português quando o app está em português, em inglês nos outros idiomas). Depois só os campos que aquele serviço pede, cada um com um exemplo no campo vazio; a ajuda de onde achar o valor no painel do serviço fica recolhida em "Onde acho isso?" embaixo do campo (`<details>`, `WhereToFind`), fechada até a pessoa pedir, com o nome original do botão do painel. O aviso do serviço em teste e os erros ficam sempre visíveis. Segredo sempre em campo de senha. O app confere o formato antes de enviar: campo errado ganha a borda `warning` e o toast diz qual campo e como corrigir. Um botão primário com verbo ("Testar e salvar") que vira "Testando…" enquanto o servidor testa. Conectado, a página mostra um cartão com o que está em uso e o fim da chave ("Chave terminada em 7Q2K"), **Alterar** (o formulário volta preenchido, sem as chaves) e **Desconectar** (janela de confirmação que diz o que acontece com o que já está lá).
- Chave de IA colada no provedor errado (Conecte sua IA, `mexerica/connect-ai/KeyForm.tsx`, e a entrada de chave do Claude Code e do Codex): quando o prefixo é com certeza de outra empresa, o aviso fica em linha logo abaixo do campo (`role="alert"`, ícone `CircleAlert`, `status.danger`), o campo ganha borda de erro e `aria-invalid`, e todo botão que usaria a chave (Buscar modelos, Testar chave, Conectar) fica desligado até corrigir. A frase diz de quem é a chave e de quem é o campo e nunca repete nenhum pedaço dela. Formato desconhecido ou gateway nunca bloqueia.
- No iPhone (`apps/ios`, `MyStorageView.swift`), a mesma página é uma lista: cada serviço é um cartão com a logo num ladrilho branco com borda (`LogoTile`, vale no claro e no escuro), o nome, uma frase de para quem serve e o círculo de escolha; o escolhido mostra "Como conectar o {serviço}" com 3 passos numerados curtos e o link "Como conseguir as chaves", que abre o guia em docs.mexerica.app no Safari (`pt-br` quando o app está em português, `en` nos outros). Cada campo traz um exemplo no lugar vazio ("Exemplo: team-files") e a ajuda recolhida em "Onde acho isso?" (`DisclosureGroup`) dentro da seção do campo. "Testar e salvar" é a única ação principal (`.prominentButton()`). Conectado, o cartão mostra também a logo do serviço.
- No Android (`mexerica/files/MyStoragePage.kt`), a página abre dentro da folha de Arquivos do Bot e ocupa a altura toda: a introdução em uma frase, os cartões de serviço, "Como conectar o {serviço}" com 3 passos curtos sem parênteses (número num círculo neutro, sem caixa em volta) e o link do guia. Cada campo tem o rótulo em cima, o exemplo no campo vazio e "Onde acho isso?", que abre a ajuda longa; só nela fica o nome original do botão do painel entre parênteses. O aviso de serviço em teste e o erro do campo ficam sempre à vista. "Testar e salvar" fica preso embaixo, acima do teclado, e nunca sai da tela.
- Conectar um serviço da equipe pela chave no Android (`mexerica/ConnectorFormPage.kt`, ex.: Better Stack, AWS) é página empurrada sobre os Conectores, nunca janela de baixo. A barra tem voltar e "Conectar". Em cima, a logo num ladrilho neutro, o nome e uma frase do que o serviço deixa os Bots fazerem; logo abaixo, "Como conseguir a chave", que abre a página do próprio serviço. Cada campo tem o nome em cima e, quando ajuda, uma frase embaixo (nome da conta, endereço). Serviço em que cada chave é opcional diz, antes das chaves, de qual ele precisa. Uma linha diz que as chaves ficam no servidor, e "Conectar" fica preso embaixo.
- Estado de um recurso do computador (ex.: o cartão "Motor do Skyberga", `EngineCard`): uma linha que diz o que está em uso (nome e versão) ou o motivo concreto de não dar (falta, versão antiga, não iniciou, permissão que falta e onde ativar). Pronto usa `role="status"` e `text-secondary`; problema usa `role="alert"` e `text-status-danger`. Nunca caminho de pasta, nome de variável ou id interno.
- Projeto do GitHub, novo ou já criado (`mexerica/projects/ProjectPage.tsx`): abre como página na área principal, nunca em janela, com a trilha no topo ("← Projetos › Novo projeto", ou "← Tarefas" quando a área de Projetos está desligada; `PageCrumbs`). Embaixo do título vêm a frase do que é e o formulário; no fim, "Apagar projeto" à esquerda e "Cancelar" e "Criar projeto" (ou "Salvar") à direita. Abrir e sair entram no Voltar do app. Fica como janela só a confirmação de apagar.
- Lista de gestão de projetos (`mexerica/projects/ProjectManagement.tsx`): página em Projetos › Gerenciar e em Ajustes › Equipe › Projetos, a mesma lista nos dois. No topo, título, uma frase do que se gerencia e "Novo projeto" (secundário) à direita; embaixo, a pesquisa (nome ou repositório, sem diferença de acento ou maiúscula) e uma linha por projeto: nome, selo "Somente leitura" quando a pessoa não pode alterar, repositórios numa linha cinza, quem vê com ícone (equipe ou cadeado) e a última alteração. A linha inteira é botão e abre a página do projeto; sair dela volta à lista com a pesquisa como estava. Estados: "Carregando…", erro com "Tentar de novo", vazio com "Criar projeto" e "Nenhum projeto encontrado." na pesquisa sem resultado. Projeto que a pessoa não vê não aparece nem conta.
- Repositório do projeto ligado ou desligado para os Bots (`mexerica/projects/RepoList.tsx`): cada linha tem nome, branch, um `Switch` com rótulo acessível "Usar <repo> com Bots" e remover. Acima, uma frase do que o interruptor faz; com algum desligado, uma nota embaixo diz o limite ("Isso não bloqueia arquivos ou contas que eles já acessam num computador"). Quem só lê vê o interruptor desabilitado. Na lista de gestão, "Desligados para os Bots: N" antes dos nomes.
- Seções da página de um projeto salvo (`mexerica/projects/project-sections.ts`, `ProjectSections.tsx`): uma fileira de botões em pílula logo abaixo do título ("Geral", "Repositórios", "Pastas"…), que rola até a seção e põe o foco nela. Cada seção depois do formulário fica num `<section>` com borda no topo e o próprio título (h2). A lista de seções é uma só: uma frente nova acrescenta a sua seção com uma linha, e a que depende do servidor diz qual capacidade precisa. Projeto novo não tem seções.
- Pastas de um projeto (`mexerica/projects/ProjectFolders.tsx`): o cartão "este computador" mostra o caminho (só aqui), se é a pasta padrão ou escolhida, "Escolher pasta…" e "Usar a pasta padrão"; uma linha por repositório com "Pronto" ou "Ainda não clonado aqui" (nos outros computadores, "Ainda não clonado lá"). Pasta que mudou vira aviso (`role="alert"`) "A pasta mudou. Escolha de novo." Os outros computadores da pessoa aparecem com nome, quando avisaram e o estado, nunca o caminho, e um botão de esquecer com rótulo. "Escolher de novo" é botão secundário: a ação primária da página continua sendo Salvar. Com a seção Pastas, o Geral mostra "Pasta padrão: ~/…" em vez de "Pasta em cada computador".
- Página de uma conexão externa dentro da conversa (ex.: o Grok Bot, `mexerica/bot-bridge/ExternalBotPage.tsx`): o detalhe abre no lugar da conversa, nunca em janela, com a trilha “← <conversa> › Conexão com o Grok” (`PageCrumbs`). Em cima, o nome (um só, sem provedor nem conta repetidos), o estado com `StatusDot` e uma frase do que é. Depois, os passos numerados, cada um com o botão de copiar o que a pessoa cola do outro lado (endereço, valor que aparece só ao conectar, frase para pedir) e o link para abrir o outro app. O estado também fica no topo da conversa, em palavras ("Falta conectar no Grok", "Conectado — esperando o Grok buscar sua mensagem", "Último contato do Grok: há 2 min"), e uma dica sob a caixa de mensagem diz como o outro lado lê. Criar não pede formulário: o nome vem pronto ("Grok", "Grok 2"). Quando o outro lado pode ser acordado (a campainha do Grok), os passos seguem com a mensagem pronta para colar lá, os dois campos do que ele devolve (endereço e chave, a chave nunca volta à tela) e, depois de salvo, um interruptor ligado por padrão com "Testar agora"; o que fazer quando dá errado fica num `details` recolhido no fim. A janela do app que abre o outro serviço existe só para facilitar a configuração, sempre com "Abrir no navegador" ao lado. Depois que o outro lado já veio e a rotina está salva, a página abre pelo interruptor e pelo teste, e os passos de conexão ficam recolhidos em "Ver os passos de conexão". O endereço do servidor não aparece escrito: só o botão "Copiar endereço". Aviso perdido ou recusado vira estado de atenção no topo e na dica da conversa, com a ajuda aberta. Termo interno (MCP, bearer, ponte) nunca aparece; janela só para confirmar desconectar.
- A mesma página serve ao Muse (`MuseSection.tsx`), que não pode ser avisado: no lugar da campainha, três passos (conector com endereço, valor do cabeçalho mostrado uma vez só e a mensagem pronta pedindo que ele passe a cada 15 minutos), e o estado diz de quanto em quanto ele passa e quando passou por último. Bots › + ganha “Conectar o Muse” só quando o servidor anuncia o Muse.
- Conversar com um agente de fora pela API dele (Capitães do Capy, Devin; `mexerica/bot-bridge/AgentConnectDialog.tsx`): entra por Bots › + (“Conversar com um Capitão do Capy”, “Conversar com o Devin”), só quando o servidor anuncia. É janela, como “Novo Bot”: na primeira vez, uma frase do que é, o campo de senha da chave (com o exemplo `capy_…`), onde achar a chave no outro serviço, a frase de que a chave fica cifrada e é apagada ao desconectar, “Como conseguir a chave” e “Testar e salvar”; chave recusada volta ao campo com o aviso em `text-status-danger`. Conectado, a escolha é um `RadioGroup` de cartões (nome e a descrição do Capitão), “Começar conversa” à direita e “Desconectar o Capy” à esquerda, com confirmação. As conversas com Capitães ficam juntas sob uma linha “Capy” na lista, recolhida até a pessoa abrir (`agentGroups.ts`). A página da conversa usa a mesma trilha da conexão externa (“Conexão com o Capy”): nome, estado com `StatusDot` (“Conectado ao Capy”, “Enviando para o Capy…”, “<Capitão> responde aqui”, chave recusada com “Colar uma chave nova”), uma frase de que ele continua rodando no outro serviço, a validade e “Desconectar”.
- Página de um contato (Pessoas, `mexerica/personal-people/PersonDetail.tsx`): lista à esquerda (nome e uma linha cinza com a categoria e a linha mais nova do histórico, ou a próxima data) e a página do contato à direita, nunca em janela. No topo, avatar com iniciais, nome, a categoria como `AppSelect` pequeno que salva ao escolher e o contato; à direita, **Editar aqui**, que troca a página pelo formulário no mesmo lugar (Ctrl/Cmd+S salva, Esc volta). Depois, **Histórico**: campo "Adicionar ao histórico…" com **Adicionar** e as linhas da mais nova para a mais antiga, cada uma com o texto, a data e, quando veio de uma conversa, o link **Abrir conversa**; apagar uma linha é botão de ícone com rótulo. Por fim, Notas, Datas e Rotinas. O histórico só aceita escrita quando o servidor anuncia o recurso e há conexão; sem isso, as linhas salvas aparecem só para leitura.
- Painel dentro de uma página de lista (Notas, `mexerica/personal-notes/NotesContent.tsx`): **Gravar reunião** e **Resumo** (ícone de gráfico) abrem um bloco no topo da própria página, até 560 px, nunca em janela. **Gravar reunião** (`mexerica/meetings/LocalMeetingRecorder.tsx`) tem título, uma frase do que grava e do que acontece com o áudio, os campos e a caixa "Eu avisei os participantes…", que começa desmarcada sempre e destrava **Iniciar gravação**. **Resumo** (`NotesInsightsPanel.tsx`) é uma lista de rótulo e valor em números tabulares, sem cartões de número grande nem selos, e o gráfico por dia da semana só aparece com 5 reuniões ou mais no período, com a contagem em cima de cada barra e o dia fora da área das barras; abaixo, a frase de que é contado no aparelho.
- Cartão de reunião em Notas (`mexerica/personal-notes/NoteBoard.tsx`): título; uma linha de legenda com ícone de relógio e a duração, e ícone de pessoas com até dois nomes e "+N mais"; o trecho do que foi dito como citação (fio de `line.control` à esquerda, texto secundário, até 4 linhas, cortado em palavra inteira com "…"); no rodapé, a categoria e uma data só, no formato do app ("Hoje, 22:40", "Ontem, 09:15", "19 de dez., 22:40", ou com o ano quando é de outro ano). Onde foi gravada e o aviso aos participantes ficam dentro da nota, que abre com um dado por linha: a data, "Duração: …", "Participantes: …" e a origem com o aviso. Os filtros de categoria mostram a contagem sempre, inclusive 0.
- Atalho global (Ajustes › Voz › Ditar em outros aplicativos, `mexerica/voice/GlobalDictationCard.tsx`): o atalho é um `Button` secundário pequeno, em fonte normal, que mostra as teclas como o teclado chama (⌥⇧⌘D no Mac, Ctrl+Alt+Shift+D nos outros) e, ao clicar, grava as próximas teclas apertadas (Esc cancela). Nunca campo de texto com "CommandOrControl". Atalho sem tecla modificadora é recusado. Quando o microfone abre com o app em segundo plano, um aviso do sistema diz que está ouvindo.
- Mobile: uma coluna, alvo de toque de 44 pt (iOS) ou 48 dp (Android), botão primário de 48 de altura.

Registro de atividade (o que um Bot fez no computador, `mexerica/local-activity/ActivityRow.tsx`): cada linha é uma frase em linguagem da pessoa ("O Bot Mike abriu um site no navegador (capy.ai)"), com um ícone de 16 px pelo tipo (navegador, controle do computador, Cofre, arquivos, terminal), quem pediu ("Pedido por: Você") e o resultado em palavras com `StatusBadge` ("Feito", "Terminou com erro", "Não feito: motivo curto", "Sem detalhes"). O que não chegou a rodar é dito como pedido ("pediu para…"). O comando gravado fica recolhido em "Ver detalhes técnicos". Nome de computador que parece nome de rede é mostrado como palavras (`friendlyComputerName`, em `mexerica/computers/computer-name.ts`), sem mudar o nome gravado.

Custo em tempo real: quando algo cobra por minuto na conta da pessoa (o Modo Live do Skyberga), a tela mostra tempo e custo estimado em números tabulares, diz que é estimativa, fica em `status.warning` a partir de 80% do teto e para no teto. Escolha de valor fixo vira botões com `aria-pressed`, não campo de texto. Enquanto microfone ou tela vão a um provedor, o Mac mostra um item na barra de menus (“● AO VIVO mm:ss”) com o que está saindo e **Parar**, para a pessoa ver mesmo com o painel escondido. Provedor em beta ou com limite (só chave própria, só voz) diz isso no próprio texto da opção, e o controle que não se aplica fica travado com o motivo visível, nunca escondido. Risco de privacidade que depende de algo que o app não sabe (por exemplo, se a chave do Google é gratuita e pode treinar com o conteúdo) vira aviso em `status.warning` dentro da própria pergunta de permissão, com uma caixa de confirmação que destrava o botão.

Custo do mês (Ajustes › Voz, `mexerica/voice/blocks/VoiceCostCard.tsx` e `CostLine.tsx`): embaixo de cada bloco, uma linha cinza com o uso do mês nas chaves da pessoa e a estimativa ("Neste mês nas suas chaves: 10 min, ≈ US$ 0,05"); sem preço publicado, "Sem estimativa", nunca um número inventado; preço de conversa ao vivo é "até ≈". Depois dos blocos, o cartão "Uso e custo do mês" (uma linha por bloco, a estimativa do mês e a data em que os preços foram conferidos, com a frase de que a fatura do provedor é a que vale), o "Teto mensal" em botões com `aria-pressed` ("Sem teto" marcado por padrão, valores fixos), com o estado em `status.warning` a partir de 80% e em `status.danger` no teto, e o rodapé que diz o que para e o que só conta; e a "Calculadora", feita no computador, com o link da página do preço. Valores em números tabulares, em dólar como o provedor publica. Na tela do Bot, só para quem o criou, "Uso de voz neste mês" com os blocos usados.

Legenda do Live (`mexerica/skyberga/LiveStrip.tsx`): enquanto o Live está no ar, o painel mostra até três linhas, uma por tipo: "Você: …" (o que ouviu), "Skyberga: …" (o que respondeu) e "Agora: …" (o passo que está fazendo, em `font-semibold`). Cada linha guarda só a última frase do seu tipo, mostra o fim dela (até 90 caracteres, com "…" no começo e o texto inteiro no `title`), quebra em no máximo duas linhas e fica numa região `aria-live="polite"` com nome. Sem legenda a região some (`empty:hidden`); quando o Live sai do ar ou muda de sessão, as linhas somem. A legenda nunca vai para disco nem para log. A linha "Agora" vem das ferramentas do Live, no idioma do app (`electron/main/skyberga/live/live-step-copy.ts`, 21 idiomas): enquanto a ferramenta roda diz o passo ("Clicando em Enviar", "Digitando…", "Apontando…"), com o nome do controle redigido e nunca o texto digitado; ao terminar diz "Pronto" ou a frase simples do motivo ("Este app ou campo é protegido."), nunca o código cru. Apontar desenha, pela tinta do bot, um quadro no controle e uma seta com uma nota curta (até 40 caracteres, sem caractere de controle), só na janela admitida; app protegido não recebe tinta.

Barra de cota de uso com ritmo (`RuntimeUsageBar.tsx`, `mexerica/quota/quotaPace.ts`): a barra drena da direita para a esquerda conforme a cota restante (`0` a `100%`). Em janelas de duração fixa conhecida (`N-hour`, `Daily`, `Weekly`) com `resetsAt` válido, um risco vertical discreto (`1 px`, `text.primary` a 70% via `bg-current`, `aria-hidden`) marca o percentual de tempo restante da janela na mesma direção da barra. O traço nunca aparece sozinho (princípio 6): só é desenhado onde há texto visível com a classificação do ritmo ("Ritmo tranquilo", "No ritmo", "Ritmo acelerado") e o percentual da janela restante (tooltip ou texto de apoio em `RuntimeOverview`), além de `aria-valuetext`. Janelas sem duração fixa ou sem reset conhecido (ex.: `Monthly`, `Rolling window`, `CreditMeter`) não exibem o risco.

CarPlay (tela do carro): só os modelos do sistema, nunca tela desenhada por nós. A tela mostra nomes, contagens e estado; o que o Bot responde, o texto do chat, o título de uma conversa e o conteúdo de uma aprovação nunca aparecem, só são falados. No máximo três telas empilhadas, doze linhas na lista, cinco estados na tela de voz e dois botões nela. Erro vira um alerta de uma frase curta (até 40 caracteres), sem pedir para pegar o celular e sem nome de ajuste, provedor ou chave. Ícones são símbolos do sistema. Tudo tem de funcionar com o iPhone bloqueado.

Permissão dada antes de dirigir (iPhone, Ajustes → Voz → "Antes de dirigir"): o que a pessoa deixa o Berga fazer por voz na próxima ligação é escolhido só no celular, nunca na tela do carro nem por voz. A seção só aparece quando o servidor oferece a função. Cada tipo de ação é uma chave desligada por padrão; a pessoa escolhe por quanto tempo e marca que entendeu que qualquer voz ouvida no carro pode confirmar; o botão só destrava com tudo isso, e o iPhone pede Face ID, Touch ID ou código antes de enviar. Se o servidor pedir um login mais recente, a seção pede o código do app autenticador ou diz, em uma frase, para entrar de novo; nunca mostra o erro cru. Com a permissão valendo, a seção mostra até que horas, o que foi permitido e o botão destrutivo **Deixar de permitir**.

## 7. Texto, tom e idiomas

### 7.1 Voz e tom

O app fala com quem não programa. Escreva como uma pessoa calma explicando a um colega: direto, gentil e concreto.

- Frases curtas, voz ativa, segunda pessoa ("Você pode reconectar a qualquer momento").
- **Uma frase de explicação, não duas.** Se precisa de mais, o resto vai para "Ver detalhes" ou para a ajuda.
- Diga o que acontece quando a pessoa clica: "Apagar o Bot" e não "Confirmar".
- Sem exclamação em erro. Sem "Ops!" nem piadinha quando algo falhou.
- Nada de texto de preenchimento, "lorem ipsum", promessa vaga ("poderoso", "sem esforço", "revolucionário") ou número inventado. Exemplo em captura usa dado fictício e plausível.
- Capitalização de frase em títulos e botões ("Conectar conta", não "Conectar Conta"). Nomes próprios do produto mantêm a maiúscula: Bot, Tarefa, Cofre, Mexerica Plugins.
- Um idioma por frase: nada de inglês no meio do português ("Abrir o dashboard", "sessão do runtime").

**Botão:** verbo no infinitivo + objeto, no máximo 3 palavras ("Conectar conta", "Tentar de novo", "Ver detalhes"). Nunca "OK", "Sim", "Enviar" solto ou "Clique aqui".

**Erro:** o que houve + o que fazer, em uma linha cada.

| Não escreva                                                              | Escreva                                                                         |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `Error invoking remote method 'x': __ATLAS_API_ERROR__{"message":"..."}` | Não foi possível abrir a conversa. Tente de novo.                               |
| Não foi possível carregar: {error}                                       | Não foi possível carregar. Tente de novo. (o `{error}` vai para "Ver detalhes") |
| O runtime não respondeu                                                  | A IA do Bot não respondeu. Tente de novo em instantes.                          |
| Saída 1 · 3,3 s                                                          | Não deu certo (3 s)                                                             |

A mensagem técnica (código, método, texto do servidor em inglês, caminho de pasta) nunca é a frase principal. Quando ela ajuda o suporte, fica atrás de "Ver detalhes" (`UpdateErrorDetails`), com botão de copiar.

### 7.2 Palavras: use e evite

A pessoa vê o que ela usa (o Bot, a conversa, o computador, a conta, o provedor e o modelo), nunca a peça que faz funcionar.

| Evite                                                                                  | Use                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mexerica Engine, engine (no meio do português), runtime, harness, ambiente de execução | "a IA" ou "a IA do Bot"; quando importa qual, o nome do provedor ou do programa ("Maritaca AI", "Claude Code"). "Motor" só no nome da área e do seletor, como na documentação ("Motores e computadores", "Motor deste bot"), e a IA que vem com o app é a "IA incluída" ("Built-in AI") |
| sessão (de conversa), sala                                                             | conversa                                                                                                                                                                                                                                                                                |
| sessão (de login), "sessão encerrada"                                                  | conta: "Você saiu da conta", "Entre de novo"                                                                                                                                                                                                                                            |
| Sessões (grupos de Bots na tela inicial)                                               | grupos                                                                                                                                                                                                                                                                                  |
| token (de acesso), credencial                                                          | código de acesso, ou o nome que o site usa, com uma frase de onde achar                                                                                                                                                                                                                 |
| token (de uso do modelo)                                                               | espaço da conversa, uso                                                                                                                                                                                                                                                                 |
| chave de API (sem explicação)                                                          | "chave de acesso do {provedor}", com uma frase de onde a pessoa pega                                                                                                                                                                                                                    |
| endpoint, URL base, host, hostname                                                     | endereço; o computador pelo nome que a pessoa deu, nunca `nome.local`                                                                                                                                                                                                                   |
| ID, UUID                                                                               | código (e só quando a pessoa precisa copiar)                                                                                                                                                                                                                                            |
| impressão digital, fingerprint                                                         | código de segurança                                                                                                                                                                                                                                                                     |
| escopo                                                                                 | permissão, acesso                                                                                                                                                                                                                                                                       |
| webhook                                                                                | link de aviso                                                                                                                                                                                                                                                                           |
| sandbox                                                                                | área isolada                                                                                                                                                                                                                                                                            |
| backend, servidor da API                                                               | servidor                                                                                                                                                                                                                                                                                |
| servidor MCP                                                                           | conector próprio (MCP)                                                                                                                                                                                                                                                                  |
| gatilho                                                                                | quem pediu, o que começou                                                                                                                                                                                                                                                               |
| saída {código}, exit code                                                              | "Deu certo" / "Não deu certo"                                                                                                                                                                                                                                                           |
| turno                                                                                  | resposta                                                                                                                                                                                                                                                                                |
| dashboard, board                                                                       | painel                                                                                                                                                                                                                                                                                  |

Telas que existem para configurar um serviço técnico (Kubernetes, bancos de dados, nuvens, GitHub, observabilidade) podem usar o nome que o próprio serviço usa para o campo que a pessoa copia de lá ("Token de acesso pessoal"), sempre com uma frase de onde achar.

### 7.3 Marca no texto

- O produto se chama **Mexerica** em todo texto visível, em todas as plataformas. A palavra do produto de origem nunca aparece para a pessoa; no Desktop e no servidor, `brandText()` (`apps/desktop/src/mexerica/brand.ts`, `apps/backend/src/mexerica/brand.ts`) faz a troca, e texto novo já nasce com Mexerica.
- O catálogo de integrações se chama **Mexerica Plugins** na UI, nas mensagens do bot, nos e-mails e no texto que o modelo recebe. O nome do fornecedor por trás não aparece.
- **Peça interna é invisível:** "Mexerica Engine", "runtime", "harness" e "Agent" isolado (bem como o nome de qualquer peça interna) não aparecem na tela, em nenhum idioma. A pessoa vê só o provedor e o modelo. Em en, pt-BR, pt-PT, es e es-AR o runtime é "a IA" (e o agente é "Bot"); em fr, id, ja, ko, th, zh e nos demais idiomas em que "IA" muda a gramática da frase, ele é o motor (ex.: moteur, mesin, エンジン, 엔진, เอนจิน, 引擎), a mesma palavra da área "Motores e computadores". A IA que vem com o app aparece como "IA incluída" ("Built-in AI" e a tradução de cada idioma) nos seletores do iOS, do Android e do Desktop; um nome antigo que o servidor guardou ("Mexerica Engine", "Mexerica Engine 2") é trocado na hora de mostrar.
- Nunca mostre nome de modelo interno, preço, máquina ou decisão interna em texto de interface que não tenha sido pedido pela função.
- No Desktop, quando o texto inglês vem do código da origem, a versão simples fica em `apps/desktop/src/mexerica/plain-text/en.json` (a frase original como chave), para não reescrever o arquivo da origem. `plain-text.test.ts` confere que toda chave existe e que "runtime", a tradução dele e "Mexerica Engine" não voltaram para nenhum dos idiomas das telas comuns.

### 7.4 Idiomas

- **21 idiomas suportados em todo o ecossistema:**
  - Existentes (10): `en`, `pt-BR`, `es`, `fr`, `id`, `ja`, `ko`, `th`, `zh-CN`/`zh-Hans`, `zh-TW`/`zh-Hant`.
  - Adicionados (11): `hi` (Hindi), `pt-PT` (Português — Portugal), `it` (Italiano), `bn` (Bengali), `ru` (Russo), `ur` (Urdu — **RTL**), `gn` (Guarani), `es-AR` (Espanhol Castelhano — Argentina), `de` (Alemão), `pl` (Polonês), `uk` (Ucraniano).
- Onde vivem as traduções:
  - Desktop: usa a frase em inglês como chave (`t('Connect account')`), com traduções em `apps/desktop/src/i18n/locales/<idioma>.json` (21 idiomas).
  - Backend: catálogos JSON e mapas de copy tipados (21 idiomas, usando `zh-Hans`/`zh-Hant`).
  - iOS: `apps/ios/Shared/Localizable.xcstrings` e `InfoPlist.xcstrings` (21 idiomas).
  - Android: `res/values-*/strings_*.xml` (21 idiomas, incluindo `values-pt-rPT`, `values-es-rAR`, `values-b+gn`, `values-in`, `values-zh-rCN`, `values-zh-rTW`).
  - Extensão do Chrome: `static/_locales/*/messages.json` e `src/shared/i18n.ts` (21 idiomas).
  - CLI: `apps/cli/src/mexerica/lang.rs` (21 idiomas).
  - Documentação (`docs.mexerica.app`): `guilherme-vasques-ltda/docs` em todos os idiomas suportados pelo Mintlify (sinalizando eventual limitação de schema para `ur`/`gn`).
- **Todo texto novo visível, erro, notificação, e-mail ou alteração de documentação entra traduzido em todos os 21 idiomas em todas as superfícies afetadas no mesmo PR** (confira e preencha com `node scripts/i18n-check.mjs`; veja o README), incluindo rótulo e estado de ferramenta, título de etapa e mensagem de erro. A resposta aparece no idioma escolhido no app.
- **Linguagem simples e natural:** todas as traduções devem ser fáceis de entender para quem não programa, sem jargão técnico desnecessário, soando naturais no idioma nativo. `pt-BR` e `pt-PT` (assim como `es` e `es-AR`) são variantes distintas — não misture uma na outra.
- **Glossário (não traduzir):** mantenha em inglês/original os termos naturais de IA e do produto: `Skills`, `MCP`, `API`, `CLI`, `prompt`, `token`, `webhook`, `OAuth`, `SDK`, `URL`, `Bot`, `Berga`, `Mexerica` e nomes próprios de modelos/marcas (`Claude`, `GPT`, `Gemini`, `GitHub`, `Slack`, etc.). Traduza naturalmente apenas o texto ao redor. O `pt-BR` segue o vocabulário revisado dele: "token" de acesso é "chave".
- **Variáveis e sintaxe:** preserve exatamente `{var}`, `{{var}}`, `%@`, `%1$s`, `%d`, tags HTML/JSX/MDX, frontmatter, URLs e blocos de código.
- **RTL (`ur` — Urdu):** superfícies web, Desktop, extensão e páginas HTML do servidor devem aplicar `dir="rtl"` quando o idioma for `ur` e usar propriedades lógicas de CSS (`start`/`end`, `margin-inline`, etc.). No Android (`android:supportsRtl="true"`) e no iOS (SwiftUI `@Environment(\.layoutDirection)`), o layout deve espelhar corretamente.
- Exemplos de referência em português do Brasil (`pt-BR`) e inglês (`en`):

| Situação               | pt-BR                                                            | en                                                           |
| ---------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------ |
| Botão de conectar      | Conectar                                                         | Connect                                                      |
| Vazio                  | Ainda não há Bots                                                | No Bots yet                                                  |
| Erro de rede           | Verifique sua conexão e tente de novo.                           | Check your connection and try again.                         |
| Confirmação destrutiva | Apagar o Bot "Suporte"? As conversas dele também serão apagadas. | Delete the Bot "Support"? Its conversations are deleted too. |
| Esperando aprovação    | O Bot quer enviar 1 e-mail. Aprovar?                             | The Bot wants to send 1 email. Approve?                      |

- **Seletor de idioma:** cada opção mostra o nome do idioma e, entre parênteses, o país, os dois na própria língua, sem inglês misturado e igual em todos os idiomas do app ("Português (Brasil)", "日本語 (日本)", "English (United States)"). A lista fica em `apps/desktop/src/i18n/languages.ts`, `OnboardingLanguage.swift` (iOS), `WelcomeScreen.kt` (Android) e `options.ts` (extensão). Os botões rápidos do login do Desktop continuam curtos ("Português (BR)").
- Datas, horas e números usam `Intl` com o idioma do app; nunca formato montado à mão.
- O layout aguenta texto 30% mais longo que o inglês (alemão e francês crescem; japonês encolhe) e espelhamento RTL (`ur`). Sem largura fixa em botão com texto.

## 8. Acessibilidade

- **Contraste (WCAG 2.2 AA):** texto normal 4,5:1, texto grande e ícone que informa 3:1. Os tokens de texto passam em todos os temas (ex.: `text.tertiary` sobre a folha: 6,70:1 no escuro, 6,30:1 no claro). `apps/desktop/src/lib/themeContrast.test.ts` e `railIconContrast.test.ts` medem; quem cria par novo de cor acrescenta a medida no teste.
- `line.control` tem contraste baixo de propósito (1,25 a 1,46:1); por isso um controle nunca depende só da borda para ser visto. No estilo Clássico, campo, checkbox e interruptor desligado ganham a linha de foco.
- **Foco visível sempre:** `:focus-visible` com `line.focus` (anel interno de 1 px no escuro; contorno de 2 px no claro em linha da lateral e no compositor). Nunca `outline: none` sem um substituto.
- **Teclado:** tudo que se faz com o mouse se faz com o teclado. Ordem de Tab segue a leitura. Esc fecha diálogo e menu e devolve o foco para quem abriu. Atalhos aparecem em `Kbd` e na ajuda de atalhos.
- **Nome acessível:** todo botão só de ícone tem `label`; imagem que informa tem texto alternativo; decorativa é escondida (`aria-hidden`, `accessibilityHidden(true)`, `contentDescription = null`).
- **Anúncios:** mudança importante que não move o foco é anunciada (`apps/desktop/src/mexerica/a11y/announce.ts`).
- **Cor nunca sozinha:** status tem texto ou ícone junto; gráfico tem rótulo.
- **Alvo de toque:** 44 pt no iOS, 48 dp no Android; 24 px no mínimo no Desktop.
- **Texto que cresce:** iOS com Dynamic Type, Android em sp. O layout não corta texto no maior tamanho comum.
- **Movimento reduzido:** ver 3.8.
- Terminal: a CLI respeita o tema do terminal (cores ANSI nomeadas) e não depende só de cor para dizer sucesso ou erro (há símbolo).

## 9. Claro e escuro

- O Desktop segue a escolha da pessoa (sistema, claro ou escuro; o padrão é o sistema) e pinta o escuro antes de ler a escolha. O iOS e o Android seguem o sistema.
- Toda tela é conferida nos dois temas (e, no Desktop, também no estilo Clássico) antes do PR.
- No escuro o Laranja é a ação; no claro a ação é o laranja queimado. Não use o mesmo hex nos dois.
- Uma ilha `.theme-dark` fica escura nos dois temas (ex.: terminal, prévia).
- Imagem e logo com fundo transparente são conferidos sobre os dois fundos.
- Sombra no claro é tom de tinta e leve; no escuro é preta e mais funda, com um fio claro (`--surface-hairline`) para separar.

## 10. Arte, mascote e marca

- Arte em `brand/` segue [brand/LICENCA-DA-ARTE.md](brand/LICENCA-DA-ARTE.md): Mexeriquinhas (pelúcia 3D) são Apache-2.0; logo, mascote, símbolo, ícone do app, figurinhas e cenas de feltro têm direitos reservados e só são usados dentro da Mexerica.
- Qual arquivo de logo usar: `brand/assets/logo/LEIA-ME.txt`.
- Mexeriquinhas no app: `MexeriquinhaImage` e `mexeriquinhas.ts`. Os quadros têm significado: `livre`, `piscar`, `trabalhando`, `precisa-resposta`, `dormindo`, `erro`. Use o quadro que corresponde ao estado real.
- Páginas que o navegador mostra no fim da entrada do Desktop (`electron/auth/pages.ts`): uma coluna centralizada com a Mexeriquinha de feltro do estado (`brand/assets/login/mexeriquinha-feliz.png` no sucesso, `-pensativo` quando falta um passo, `-preocupado` na falha), título curto, no máximo uma frase do que fazer, o botão primário "Voltar ao Mexerica" (`mexerica://open`) e "Pode fechar esta aba." em `text.tertiary`. Seguem o sistema claro/escuro pelos tokens. Os e-mails de segurança usam um cartão branco só, título igual ao assunto e o "Não foi você?" separado por fio, sem caixa dentro do cartão.
- Não gere arte nova de marca dentro de um PR de UI. Arte nova entra com origem registrada em `brand/ARTE-HASHES.tsv` e regra de uso no `LICENCA-DA-ARTE.md`.
- Ilustração genérica de banco de imagens, desenho "rabisco" em SVG e mascote de terceiros não entram.

## 11. Anti slop: faça e não faça

"Slop" é a cara de interface gerada sem decisão: padrões que aparecem em qualquer produto quando ninguém escolheu nada. Estas regras valem para pessoas e agentes. Quando uma delas parece atrapalhar um caso real, a exceção vai escrita no PR e, se ficar, na seção 12.

| Não faça                                                             | Faça                                                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Gradiente roxo, azul ou rosa de fundo, em botão ou em texto          | Superfície lisa do tema; o Laranja só onde há ação ou seleção            |
| Texto com gradiente                                                  | Peso e tamanho                                                           |
| Emoji como ícone, marcador de lista ou status (🚀 ✅ 🔥 💡)          | Ícone Lucide ou nenhum ícone                                             |
| ✨ para "IA"                                                         | Ícone e verbo da ação                                                    |
| Cartão dentro de cartão                                              | Espaço e hierarquia de texto dentro de um só bloco                       |
| Grade de três cartões iguais com ícone, título e duas linhas         | Lista com o que importa primeiro, ou uma frase                           |
| Ícone em quadradinho colorido em cima de cada título                 | Título sozinho; ícone na linha, do tamanho do texto                      |
| Rótulo pequeno em caixa alta acima do título ("eyebrow")             | Só o título                                                              |
| Número enorme com rótulo pequeno como "dashboard" de enfeite         | O número dentro de uma frase, ou uma tabela                              |
| Sombra grande (`shadow-2xl`), sombra colorida, brilho                | As quatro sombras da seção 3.6                                           |
| Vidro e desfoque como decoração                                      | Superfície opaca; desfoque só em transição curta                         |
| Borda grossa colorida num lado de um cartão arredondado              | Fundo de seleção (`state.selected`) ou borda inteira                     |
| Cinza sobre fundo colorido                                           | `text.inverse` ou a tinta do próprio tom                                 |
| Tudo centralizado                                                    | Alinhado à esquerda; centro só em vazio, boas-vindas e diálogo curto     |
| Uma fonte só, tudo do mesmo tamanho e peso                           | A escala da seção 3.3, com contraste de peso entre título e texto        |
| Tamanho de fonte quebrado novo (10,5, 11,5, 13,5 px)                 | Um tamanho da escala                                                     |
| `p-[7px]`, `rounded-[9px]`, hex na tela                              | Token, escala de espaço e de raio                                        |
| Texto de preenchimento, promessa vaga, "Bem-vindo ao futuro"         | O que a função faz, em uma frase                                         |
| "Clique aqui", "OK", "Enviar" genérico                               | Verbo + objeto: "Enviar convite"                                         |
| Erro "Algo deu errado"                                               | O que falhou e o que fazer                                               |
| Modal para tudo                                                      | Diálogo só para interromper ou confirmar; o resto na própria tela        |
| Spinner de tela cheia                                                | Esqueleto com a forma do conteúdo                                        |
| Animação em tudo, quique, elástico, entrada em cascata em toda seção | Um movimento curto onde ajuda a entender; respeito ao movimento reduzido |
| Dado inventado em captura ("+327% de produtividade")                 | Dado fictício plausível, rotulado como exemplo                           |
| Nome cru de ferramenta, `mcp__`, id de modelo, stack trace           | Rótulo traduzido e estado em palavras                                    |
| Ilustração genérica ou de terceiros                                  | Mexeriquinha certa para o estado, ou nada                                |
| Mono como fantasia de "técnico"                                      | Mono só para código, caminho e dado                                      |

Como conferir rápido: `rg -n "bg-gradient|from-purple|from-violet|shadow-2xl|text-\[(10\.5|11\.5|13\.5)px\]|#[0-9a-fA-F]{6}" <arquivos do PR>` e olhe cada resultado.

## 12. Exceções aceitas

- **Barra de 3 px à esquerda da linha selecionada na lateral** (`ardosia.css`, claro e Clássico): é a marca de seleção da lista, testada para contraste, e não um enfeite de cartão. Não copie para cartão.
- **Gradientes funcionais:** máscara de rolagem (`header-edge`, `modalScroll`, `--t-scroll-fade-*`), sombra de coluna fixa de tabela, barra de uso com limite (`UsageBar`) e o degradê do avatar padrão. São efeito com função, não decoração.
- **Cor de terceiros** dentro do logo ou do botão oficial de um serviço (ex.: o botão do provedor na tela de ligar conta) segue o guia daquele serviço.
- **Bolha da mensagem da pessoa** usa cores fixas no escuro (`#2E343B` com `#F3F4F6`, 11,42:1) para ficar igual em toda conversa.
- **Caixas de ação por Bot no Linear** (`mexerica/connector-accounts/BotVerbs.tsx`): as quatro caixas (Ler, Criar, Editar, Comentar) gravam na hora ao marcar ou desmarcar, sem diálogo de confirmação; a chave do Bot continua sendo a ação que liga ou desliga todas de uma vez. A exceção existe porque cada caixa é uma permissão independente e de baixo risco, reversível com um clique.

## 13. Checklist de revisão de UI para PR

Cole no PR e marque. Um item que não se aplica fica marcado com "n/a".

- [ ] Li o DESIGN.md e segui. Se mudei visual, token, componente ou padrão, atualizei o DESIGN.md neste PR (e rodei `node design/gerar-tokens.mjs` se mexi em token).
- [ ] Cores só por token; nenhum hex, `rgb()` ou cor nomeada do Tailwind na tela.
- [ ] Tamanhos de fonte, espaços e raios da escala; nada arbitrário novo.
- [ ] Reusei componente existente (Base UI, `components/ui`); nada de primitivo refeito.
- [ ] Uma ação primária por vista; rótulos com verbo.
- [ ] Estados vazio, carregando, erro, desabilitado e sucesso estão previstos.
- [ ] Conferido no escuro, no claro e, no Desktop, no estilo Clássico.
- [ ] Contraste de texto 4,5:1 (3:1 para texto grande e ícone que informa); par novo de cor entrou no teste de contraste.
- [ ] Foco visível, tudo por teclado, Esc fecha e devolve o foco, botão de ícone com rótulo.
- [ ] Movimento reduzido respeitado; nada de animação nova fora da seção 3.8.
- [ ] **Todos os 21 idiomas traduzidos:** texto novo ou alterado (UI, erros, notificações, e-mails, docs) traduzido em todos os 21 idiomas (`en`, `pt-BR`, `es`, `fr`, `id`, `ja`, `ko`, `th`, `zh-CN`/`zh-Hans`, `zh-TW`/`zh-Hant`, `hi`, `pt-PT`, `it`, `bn`, `ru`, `ur`, `gn`, `es-AR`, `de`, `pl`, `uk`) em todas as superfícies afetadas (incluindo `docs.mexerica.app` quando aplicável, sinalizando eventual limitação de schema do Mintlify para `ur`/`gn`); nada de nome cru de ferramenta, palavra do produto de origem ou nome do fornecedor de plugins.
- [ ] **Linguagem simples, glossário e RTL (`ur`):** texto segue a seção 7 (uma frase de explicação, linguagem simples e natural no idioma nativo, botão com verbo até 3 palavras, erro com o que houve e o que fazer), preserva termos nativos de IA/produto (`Skills`, `MCP`, `API`, `CLI`, `prompt`, `token`, `webhook`, `OAuth`, `SDK`, `URL`, `Bot`, `Berga`, `Mexerica` e nomes próprios), evita palavras proibidas (`"Mexerica Engine"`, `"runtime"`, `"harness"`, `"Agent"` isolado) e da lista "Evite" (7.2), e mantém layout RTL em `ur` (Urdu).
- [ ] Passei pela lista anti slop (seção 11) e não há item dela no PR.
- [ ] Arte de `brand/` usada dentro da regra de licença.
- [ ] Disse quais plataformas ficaram de fora e por quê, se a mudança não cobre todas.
- [ ] Captura antes e depois no PR, com dado fictício, nos dois temas.

## 14. Como manter este arquivo

- Mudou um token: altere `packages/design-tokens/src/tokens.mjs` (ou `lightPalette.ts` no claro do Desktop), espelhe nas plataformas, rode `node design/gerar-tokens.mjs` e atualize a tabela 3.2.
- Mudou um valor fora das cores (escala, raio, movimento): altere o código, a constante em `design/gerar-tokens.mjs` e a seção correspondente aqui.
- Criou ou mudou um componente: atualize a seção 5 com quando usar e quando não usar.
- Corrigiu uma inconsistência listada em `design/inventario.md`: tire-a da lista.
- `scripts/design-md.test.mjs` (roda no `bun run test` da raiz) falha quando o `design/tokens.json` está desatualizado ou quando um token de cor do pacote não aparece neste arquivo.
- Regra nova vira uma linha aqui, no lugar da regra antiga, sem duplicar em outro arquivo.
