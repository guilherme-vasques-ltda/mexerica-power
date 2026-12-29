# Tokens e ícones

Parte do design system. Princípios, cores e checklist: [DESIGN.md](../DESIGN.md). Valores e regras de cor, tipografia, espaço, raio, sombra, movimento e ícone. A tabela de cores por tema fica na seção 3.2 do [DESIGN.md](../DESIGN.md).

## 2. Onde cada superfície guarda o seu tema

| Superfície          | Arquivos de tema                                                                                                                                                                  | Observação                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Desktop             | `packages/design-tokens/src/tokens.mjs`, `apps/desktop/tailwind.config.js`, `apps/desktop/src/index.css`, `apps/desktop/src/mexerica/theme/*`, `apps/desktop/src/components/ui/*` | Tailwind lê os tokens como variáveis CSS (`bg-surface-sheet`, `text-primary`, `bg-action-primary`). |
| iOS                 | `apps/ios/Shared/Theme.swift`, `apps/ios/nuphos-ios/Assets.xcassets`                                                                                                              | SwiftUI, fonte do sistema, Lucide embutido.                                                         |
| CarPlay (iPhone)    | `apps/ios/nuphos-ios/Mexerica/CarPlay/`                                                                                                                                           | Só modelos do sistema (abas, lista, tela de voz, alerta); o carro desenha, sem tema nosso.          |
| Android             | `apps/android/app/src/main/java/ai/nuphos/android/ui/theme/` (`Color.kt`, `Theme.kt`, `Type.kt`, `Shape.kt`, `Motion.kt`), `res/values*/`                                         | Material 3 com cores próprias; cor dinâmica desligada.                                              |
| Extensão do Chrome  | `apps/extension/static/tokens.css`, `apps/extension/src/shared/brand.ts`                                                                                                          | Espelha os tokens com nomes `--mx-*`.                                                               |
| CLI                 | `apps/cli/src/app.rs`, `apps/cli/src/render.rs`                                                                                                                                   | Cores ANSI do terminal (ratatui).                                                                   |
| Páginas do servidor | `apps/backend/src/mexerica/browser-page.ts`                                                                                                                                       | Página curta de retorno de login, avisos e permissão para outros apps.                              |
| E-mails             | `apps/backend/src/lib/email-otp-copy.ts`, `team-invitations.ts`, `identity/sign-in-alert.ts`, `download-link-email.ts`                                                            | HTML em tabela com estilos em linha.                                                                |
| Arte                | `brand/`                                                                                                                                                                          | Regras de uso em [brand/LICENCA-DA-ARTE.md](../brand/LICENCA-DA-ARTE.md).                           |

Regra: um valor de cor novo entra primeiro em `packages/design-tokens/src/tokens.mjs` e depois é espelhado nas outras plataformas. Ninguém cria cor só numa tela.

## 3. Tokens

Os tokens têm nome pelo **papel** (`surface.sheet`, `text.secondary`, `action.primary`), nunca pela aparência (`orange-500`). Use sempre o token; hex, `rgb()` ou cor nomeada do Tailwind (`bg-orange-500`, `text-gray-400`) dentro de uma tela é erro.

## 3.1 Marca

| Nome             | Valor     | Uso                                                                                        |
| ---------------- | --------- | ------------------------------------------------------------------------------------------ |
| Laranja          | `#F58A1F` | Ação primária, seleção e linha da marca no escuro; linha da marca nos dois temas; símbolo. |
| Laranja queimado | `#B4530A` | Ação primária no claro (o Laranja não chega a 4,5:1 sobre fundo claro: 2,33:1).            |
| Folha            | `#5C9B3A` | Detalhe da marca (folha da mexerica). Como texto de sucesso use `status.success`.          |
| Espresso         | `#2A1C14` | Tinta da arte e do logo. Não é cor de texto da UI.                                         |
| Creme            | `#FFF8EE` | Texto sobre o laranja queimado e sobre `status.danger` no claro (`text.inverse`).          |

O Laranja nunca vira texto pequeno sobre fundo claro. Em fundo claro, texto de link usa `text.link`.

## 3.2 Cores: espelhos, Grafite e casos próprios

Onde o claro é espelhado: `apps/android/.../ui/theme/Color.kt` e `Theme.kt` (`LightScheme`), `res/values/colors.xml` (janela de abertura), `apps/extension/static/tokens.css` (`:root[data-theme='light']`) e `apps/ios/Shared/Theme.swift` (com `LaunchBackground` e `AccentColor`). Quem muda um valor claro muda nos quatro lugares no mesmo PR. Os widgets noturnos do Android (`colors_widget.xml`, `BotWidgetViews.kt`) espelham Ardósia.

**Grafite, o escuro do celular.** Por decisão do dono (22 e 23/12/2026), o iOS e o Android têm um escuro próprio, neutro, em que o laranja só aparece em sinais pequenos (contador, trabalho em andamento, link). A ação principal é quase branca com texto escuro. No iOS, o interruptor ligado usa `status.success`, no claro e no escuro: quase branco, esconderia o botão dele. O claro dos dois continua o de todas as plataformas. Só mudam os tokens abaixo; os outros seguem Ardósia. Vive em `Theme.swift`, `LaunchBackground` e `AccentColor` no iOS, em `Color.kt` e `Theme.kt` (`DarkScheme`) no Android, e em `cor.escuroCelular` de `design/tokens.json`; `scripts/check-mobile-tokens.mjs` compara os três.

| Token              | Grafite (celular) |
| ------------------ | ----------------- |
| `surface.canvas`   | `#0E0F11`         |
| `surface.sheet`    | `#151618`         |
| `surface.raised`   | `#1F2124`         |
| `surface.sunken`   | `#2A2C30`         |
| `text.primary`     | `#F2F3F5`         |
| `text.secondary`   | `#B4B7BD`         |
| `text.tertiary`    | `#A0A3AA`         |
| `text.inverse`     | `#151618`         |
| `text.link`        | `#F0A35E`         |
| `action.primary`   | `#F2F3F5`         |
| `status.success`   | `#8CC56E`         |
| `status.attention` | `#F0A35E`         |

**Botão revelado ao deslizar uma linha** (iOS e Android): ícone e texto brancos sobre o `text.tertiary` claro (`#5E6064`, 6,3:1) no tema claro e o `surface.hover` escuro (`#30353B`, 12:1) no escuro (`Theme.swipeAction`, `IosColor.swipeAction`). O destrutivo segue `status.danger`.

Fundos de avatar dos Agentes (iguais nos dois temas, porque a arte foi feita para discos claros): `avatar.white #FFFFFF`, `sand #F2E7D3`, `peach #F8DCCB`, `rose #F6D5DE`, `lilac #E5DCF5`, `sky #D6E6F7`, `mint #D3EEDF`, `sage #E1E9D1`, `slate #E1E4EA`.

Estados de trabalho do Desktop (`apps/desktop/src/mexerica/theme/states.css`): cada estado tem uma cor de **texto** (lida como palavra) e uma de **preenchimento** (barra e ponto). Feito, trabalhando, esperando, parado e falhou. Barra e ponto nunca levam o significado sozinhos: a contagem em palavras fica embaixo.

Estilo Clássico: o Desktop tem um segundo estilo, independente do claro e escuro (`data-mexerica-style='classic'`, paletas Grafite e Porcelana em `classic.css`). Ele troca só os valores; os nomes dos tokens são os mesmos. Componente novo funciona nos quatro casos (Mexerica escuro, Mexerica claro, Clássico escuro, Clássico claro) sem código especial.

## 3.3 Tipografia

- **Família:** Nunito Variable (`@fontsource-variable/nunito`, licença OFL em `apps/desktop/public/licenses/`) no Desktop, com a pilha `-apple-system, BlinkMacSystemFont, 'SF Pro Text', Inter, system-ui, sans-serif`. iOS e Android usam a fonte do sistema. No iPhone, Áreas e os rótulos da barra inferior usam Nunito variável com Dynamic Type (licença OFL em `apps/ios/nuphos-ios/Mexerica/Fonts/`). Código, caminhos e números de terminal usam a mono (`SF Mono, Menlo, Monaco, monospace`); mono não é fantasia de "técnico".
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

## 3.4 Espaço

Base de 4 px. Valores permitidos: 2, 4, 6, 8, 12, 16, 20, 24, 32 (Tailwind `0.5, 1, 1.5, 2, 3, 4, 5, 6, 8`). iOS: `Theme.Space` (8, 12, 16, 20). Android: os mesmos valores em dp.

- Itens de um mesmo grupo ficam juntos (4 a 8); grupos diferentes se separam mais (16 a 24). Mais espaço acima de um título do que abaixo.
- A folha do Desktop fica a 8 px da mesa (`--sheet-inset`).
- Não use `px` arbitrário (`p-[7px]`) para "acertar" um alinhamento; corrija a estrutura.

## 3.5 Raios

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

## 3.6 Elevação e sombra

Elevação se declara uma vez: ou a superfície muda de degrau, ou há sombra suave, ou há borda de controle. Não empilhe borda grossa, sombra grande e brilho no mesmo elemento.

| Nível              | Variável                                                   | Onde                            |
| ------------------ | ---------------------------------------------------------- | ------------------------------- |
| Folha              | `--sheet-shadow`                                           | A folha principal sobre a mesa. |
| Superfície         | `--surface-shadow`                                         | Menu, select, popover.          |
| Superfície elevada | `--surface-shadow-raised`                                  | Diálogo.                        |
| Compositor         | `--composer-shadow` e `--composer-shadow-raised` (em foco) | Caixa de mensagem.              |

No claro as sombras usam o tom da tinta, não preto puro. `shadow-2xl`, sombra colorida, brilho (`0 0 20px` colorido) e sombra dura deslocada não entram.

## 3.7 Camadas

Tudo que flutua usa a escala de `apps/desktop/src/lib/layers.ts` (`z-screen`, `z-modal`, `z-floating`, `z-lightbox`, `z-step-up`, `z-toast`, `z-drag`). Não escreva `z-[…]` para sobreposição; `layers.test.ts` barra.

## 3.8 Movimento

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
