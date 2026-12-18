# Inventário de design: o que existe hoje

Levantamento feito no código em 18/12/2026 (main), só leitura. Caminhos relativos a `apps/` nas seções de cada app e à raiz nas demais, no formato `arquivo:linha` quando a linha importa. As regras estão em [../DESIGN.md](../DESIGN.md); este arquivo é a evidência e a lista do que ainda diverge. Quem corrige um item tira ele daqui no mesmo PR.

## Resumo por superfície

| Superfície          | Ação (laranja)                                                                              | Base clara                 | Base escura       | Fonte                           |
| ------------------- | ------------------------------------------------------------------------------------------- | -------------------------- | ----------------- | ------------------------------- |
| Desktop             | `#B4530A` claro / `#F58A1F` escuro                                                          | neutro `#F4F5F6` (MEP-915) | Ardósia `#0F1113` | Nunito Variable                 |
| iOS                 | nenhum token global (a "marca" é a tinta `#1C1A17`/`#F2F0EC`); laranja só na linha da Berga | cinza quente `#F5F4F2`     | `#141312`         | sistema                         |
| Android             | `#B4530A` / `#F58A1F`                                                                       | Creme `#F3E9DA`            | Ardósia `#0F1113` | sistema                         |
| Extensão            | `#B4530A` / `#F58A1F`                                                                       | Creme `#F3E9DA`            | Ardósia `#0F1113` | Nunito pedida, sem `@font-face` |
| Páginas do servidor | `#F58A1F`                                                                                   | `#FFF8EE`                  | `#1B1511`         | Nunito pedida, sem `@font-face` |
| E-mails             | nenhum (cinza; um botão roxo)                                                               | `#F6F6F8`                  | sem escuro        | sistema                         |
| CLI                 | ANSI do terminal                                                                            | terminal                   | terminal          | terminal                        |

## 0. Desktop (`apps/desktop`)

### 0.1 Tokens

- Fonte única de cor: `packages/design-tokens/src/tokens.mjs` (temas `light` Creme e `dark` Ardósia). O Tailwind lê pelo `tailwind.config.js` (`tokenColors`, `tokenVariables`), com o escuro em `html` e o claro em `html.light`.
- O claro do estilo Mexerica troca 14 tokens por uma paleta neutra em `desktop/src/mexerica/theme/lightPalette.ts` (`surface.canvas #F4F5F6`, `text.primary #242424`, `state.selected #F47A3F` a 14%, `line.focus = action.primary`). Entrou em 17/12 (MEP-915).
- Estilo Clássico (Grafite e Porcelana): `desktop/src/mexerica/theme/classic.css` e `classicPalettes.ts`, com teste de igualdade.
- Estados de tarefa e marca: `desktop/src/mexerica/theme/states.css` (`--mx-state-*`, `--mx-brand: 245, 139, 22`).
- Variáveis locais em `desktop/src/index.css`: folha (`--sheet-inset 8px`, `--sheet-radius 14px`, `--sheet-shadow`), sombras (`--surface-shadow`, `--surface-shadow-raised`, `--composer-shadow*`), fios (`--surface-hairline*`), véu de diálogo (`--modal-scrim` 50% no escuro, 30% no claro), movimento (`--dropdown-*`, `--tabs-*`, `--page-*`, `--modal-*`, `--panel-*`, `--stagger-*`; linhas 23-41 e 1350-1384).
- Camadas: `desktop/src/lib/layers.ts` (`screen 900`, `modal 1000`, `floating 1100`, `lightbox 1200`, `stepUp 1500`, `toast 2000`, …), com teste.

### 0.2 Tipografia

- `'Nunito Variable'` primeiro na pilha (`tailwind.config.js`, `index.css:211`), carregada por `@fontsource-variable/nunito` em `main.tsx:6`; `desktop/src/mexerica/font.test.ts` garante.
- Corpo 13 px, altura 1,45, tracking `-0.005em`.
- Tamanhos em `.tsx` (contagem de ocorrências): `text-[12px]` 1128, `text-[12.5px]` 736, `text-[13px]` 627, `text-[11px]` 471, `text-[11.5px]` 426, `text-xs` 389, `text-sm` 165, `text-[10.5px]` 116, `text-[10px]` 98, `text-[13.5px]` 75, `text-[14px]` 54, `text-[15px]` 28. Pesos: `font-medium` 779, `font-semibold` 272, `font-bold` 27.

### 0.3 Espaço, raio, sombra

- Espaço mais usado (escala do Tailwind): 2 (2041), 3 (1462), 1 (997), 1,5 (967), 4 (726), 2,5 (552).
- Raios: `rounded-md` 684, `rounded-lg` 390, `rounded-full` 345, `rounded-xl` 156, `rounded-2xl` 21; arbitrários `[10px]` 22, `[14px]` 15, `[5px]` 8, `[9px]` 7, `[3px]` 7, `[18px]` 5, `[22px]` 1. Botão 10 px (`components/ui/button.tsx`), menu e select 8 px, `Modal` 20 px.
- Sombras do Tailwind ainda em uso: `shadow-2xl` 18 (ex.: `views/settings/BoxPaywallDialog.tsx`, `AvatarCropDialog.tsx`, `AddAgentDialog.tsx`), `shadow-lg` 14 (inclui o toast em `components/ui/ToastProvider.tsx`), `shadow-sm` 19.

### 0.4 Componentes

- `components/ui/`: `Button` (variantes `primary`, `neutral` = `primary`, `secondary`, `ghost`, `destructive`; tamanhos `icon-sm`, `xs`, `sm`, `md`, `lg`), `IconButton` (rótulo obrigatório que vira tooltip), `Switch`, `AppSelect`, `Combobox*`, `Menu`, `AppAlertDialog`, `Tooltip`, `toast`, `CountBadge`, `StatusDot`, `Kbd`, `ShortcutHint`, `InputGroup`, `InlineRename`. `primitiveGuard.test.ts` barra primitivos refeitos.
- `components/`: `Modal`, `ConfirmDialog`, `EmptyState`, `PageHeader`, `SectionHeader`, `Toolbar`, `Table`, `TableSkeleton`, `SkeletonReveal`, `StatusBadge`, `UsageBar`.
- Seletor de modelo: `components/agent/panel/ModelSelector.tsx`. Compositor: `Composer.tsx`. Chat: `.user-message-bubble` (`index.css`), `ToolPartView.tsx`, `ToolRunView.tsx`, rótulos em `mexerica/tool-labels.ts`.
- Aprovação: `views/inbox/ToolApprovalCard.tsx`, `components/channels/toolApprovalRows.tsx`, `mexerica/skyberga/ApprovalCard.tsx`, `mexerica/plugins/PlanApproval.tsx`.
- Conectores e plugins: `mexerica/plugins/` (`PluginTile`, `ServiceCard`, `ConnectForm`, `PlanCard`), `mexerica/custom-mcp-cards.ts`, `components/ConnectorWizard.tsx`.

### 0.5 Ícones

- `lucide-react` em 726 arquivos `.tsx`. Font Awesome não é importado em nenhum `.tsx`, embora `apps/desktop/CLAUDE.md` o cite.
- `Sparkles` (✨) em 12 arquivos, inclusive na ação "pedir ao agente" do `EmptyState`.
- Logos de serviço: `*Mark.tsx`, `BrandIcons.tsx`, `CloudLogo.tsx`, `mexerica/connect-ai/logos/ProviderLogo.tsx`.

### 0.6 Texto e idiomas

- Frase inglesa como chave, `t('…')` (`desktop/src/i18n/index.ts`), 10 idiomas (`languages.ts`), arquivos em `desktop/src/i18n/locales/`. `brandText()` (`desktop/src/mexerica/brand.ts`) troca a palavra do produto de origem e o nome do fornecedor de plugins.

### 0.7 Acessibilidade e movimento

- Foco: `:focus-visible` com anel interno de 1 px em `line.focus` (`index.css:120-148`); no claro do estilo Mexerica, contorno de 2 px em linha da lateral e no compositor (`index.css:2470-2490`).
- Contraste medido em teste: `desktop/src/lib/themeContrast.test.ts`, `desktop/src/mexerica/icons/railIconContrast.test.ts`, `desktop/src/mexerica/theme/contrast.ts`.
- Anúncio para leitor de tela: `desktop/src/mexerica/a11y/announce.ts`.
- `prefers-reduced-motion` tratado em 28 blocos de `index.css`; `Button` usa `motion-reduce:transition-none`.

### 0.8 Gradientes em `.tsx`

- Decoração: `views/onboarding/tour/NotificationsPage.tsx:114` (`#3b4a6b → #6b5b8a → #c48a7a`, azul e roxo), `views/settings/BoxQuotaMeter.tsx:79` (lavagem `bg-gradient-to-br from-state-selected`), `views/bind-account/cloudflare.tsx:91` (botão do provedor, exceção de terceiro).
- Função: máscaras de rolagem (`SetupInstall.tsx:112`, `modalScroll.tsx:6`, `RuntimesPage.tsx:38`), `UsageBar.tsx:37`, `Avatar.tsx:39`, hachura de `ProtectedShield.tsx:11`.

## 1. iOS (`apps/ios`)

### 1.1 Cores (`ios/Shared/Theme.swift`, enum `Theme`, rótulo "Nuphos Design System v0.6", linha 11)

Todas adaptativas claro/escuro via `adaptive(light:dark:)` (Theme.swift:64-82); nenhuma força `colorScheme`.

| Token                         | Claro     | Escuro    | Linha      |
| ----------------------------- | --------- | --------- | ---------- |
| canvas                        | `#F5F4F2` | `#141312` | 12         |
| surface                       | `#FCFBF9` | `#1A1917` | 13         |
| sunken                        | `#EEECE8` | `#272624` | 14         |
| raised (cartão que pede ação) | `#FFFFFE` | `#242321` | 16         |
| heading                       | `#1C1A17` | `#F2F0EC` | 17         |
| body                          | `#5C5852` | `#B8B4AD` | 18         |
| muted                         | `#69645D` | `#A09C95` | 19         |
| link                          | `#2F4F7F` | `#7C9CCB` | 20         |
| success                       | `#2B7346` | `#5FB57E` | 21         |
| attention (= warning = badge) | `#B83A0A` | `#F47A3F` | 22, 27, 31 |
| paused (âmbar)                | `#A04606` | `#F5A623` | 29         |
| widgetCard                    | `#EEECE8` | `#2A2927` | 24         |
| widgetBubble                  | `#FFFFFF` | `#383633` | 26         |

Alias de compatibilidade (Theme.swift:34-42): `brand = heading` (ou seja, a "cor da marca" no iOS é a tinta, não laranja), `brandText = link`, `violet500 = body`, `violet700 = heading` (nomes herdados "violet" sem violeta), `chatCanvas = surface`, `bubble/selected/control = sunken`.
Opacidades derivadas de `heading`: outline 0.12 (43), hairline/separator 0.08 (44-45), preview 0.52 (47), stamp 0.28 (48).
Cores nomeadas no catálogo (`ios/nuphos-ios/Assets.xcassets`): só duas:

- `AccentColor.colorset/Contents.json`: claro `0x1C 0x1A 0x17`, escuro `0xF2 0xF0 0xEC` (= heading; accent do app é tinta, não laranja).
- `LaunchBackground.colorset/Contents.json`: claro `0xF5 0xF4 0xF2`, escuro `0x14 0x13 0x12` (= canvas).

Laranja da marca no iOS: apenas `ios/nuphos-ios/Mexerica/Berga/MexericaBergaViews.swift:7-10` (`bergaTint`): claro `#B4530A`, escuro `#F58A1F` (comentário diz "as the Android app's primary"). Também usa `.orange` do sistema em avisos (`Mexerica/BotFiles/BotFilesView.swift:35,202,204,332`, `StoragePlaceSections.swift:24`, `VaultPassword/VaultPasswordViews.swift:159`).

### 1.2 Tipografia

- Sem fonte customizada: nenhum `Font.custom` (busca vazia); só fonte do sistema (SF).
- Escala semântica que segue Dynamic Type (`Theme.swift:127-137`): body = `.callout` (16pt, "Message prose"), secondary/label = `.footnote` (13pt), caption = `.caption` (12pt), micro = `.caption2` (11pt). Mono: `.system(style, design: .monospaced)` (139). Folga entre linhas: `leading = 4` (144).
- Pesos recorrentes: `.callout.weight(.medium)` no botão primário (Theme.swift:217); títulos `.title3.weight(.semibold)` (234, 259).
- Uso real: 264 ocorrências de `font(.system(size:…))` com tamanho fixo (não escalam com Dynamic Type), mais comuns: 12pt (65×), 15pt (53×), 13pt (47×), 11pt (15×), 14pt (14×), 16pt (10×) — contagem em `nuphos-ios/**/*.swift`. Contradiz o objetivo declarado em `Theme.swift:125-126`.
- Dynamic Type: `dynamicTypeSize` lido em `Views/Home/ThisIPhoneCard.swift:9,75` e `TeamInvitationsView.swift:249`; `ViewThatFits` em `TeamInvitationsView.swift:92`. Uso limitado (poucas telas adaptam o layout).

### 1.3 Espaçamento e raios

- `Theme.Space` (Theme.swift:53-58): small 8, medium 12, large 16, page 20. `readableWidth()` = 720 (207). Estados vazios: padding 24, largura máx 400 (238, 265).
- `Theme.Radius` (59-62): button **10**, card **14**.
- Na prática (contagem em `nuphos-ios`): cornerRadius 12 (39×), 14 (23×), 10 (17×), 8 (12×), 16 (11×), 4 (9×), 9 (8×), 24 (7×) — mais valores que os 2 tokens. `spacing:` mais usados: 8 (137×), 12 (105×), 6 (102×), 4 (69×), 2 (47×).
- Sombra do cartão elevado: `.black.opacity(0.06)`, raio 3, y 1 + borda hairline 1pt (`raisedCard`, Theme.swift:89-94), cantos `.continuous`.

### 1.4 Componentes recorrentes

- Botão primário `DesignPrimaryButtonStyle` (Theme.swift:212-224): altura mín. **48**, padding horizontal 16, raio 10, fundo `heading`, texto `surface` (desabilitado: fundo `sunken`, texto `muted`), `scaleEffect(0.97)` ao pressionar. `prominentButton()` (99-101); no iOS 26 `glassProminentButton()` usa `.glassProminent`, antes `.borderedProminent` (115-121). `glass()` = Liquid Glass no iOS 26+, `.regularMaterial` antes (105-111).
- Cartão que pede ação `raisedCard` (Theme.swift:89): usado por `Views/Chat/BotQuestionCard.swift`, `SecretCard.swift`, `PlanCard.swift`, `TransferCard.swift` (cartões de pergunta/segredo/plano/transferência, o "cartão de aprovação").
- Estados vazios: `SetupEmptyState` (226) e `PageEmptyState` (244): ícone 32×32, título `.title3.semibold`, texto `.callout`.
- Chat: `Views/Chat/TranscriptList.swift`, `ToolCallRow.swift`, `ReasoningTile.swift`, `AssistantMarkdown.swift`; bolha = `Theme.sunken` (Theme.swift:35, 88).
- Seletor de runtime/modelo: `Views/Home/RuntimePickerSheet.swift` (`RuntimePickerSheet` :9, `RuntimePicker` :20, `ModelSettingsSheet` :295); seletor de ícone do app `Views/Home/AppIconPicker.swift`.
- Toggles: 21 usos de `Toggle(` em `nuphos-ios`; nenhum `toggleStyle` customizado (usa o nativo).
- Linha da Berga: avatar 48×48, nome `.headline`, apoio `.footnote` (`Mexerica/Berga/MexericaBergaViews.swift:34-41`).

### 1.5 Ícones

- Principal: Lucide embutido como imagens do catálogo (~130 `lucide-*.imageset`) e o conjunto `mx-*.imageset` (~30, Mexerica), via `LucideIcon(_ name:size:)` (`Views/Home/LucideIcon.swift:4-16`, tamanho padrão **16**); 216 usos de `LucideIcon(`. `LucideIcon(systemName:)` mapeia SF Symbols para Lucide (`systemSymbols`, linha 14), com fallback `circle-help`.
- SF Symbols ainda diretos: 60 `systemName:` em `nuphos-ios` (ex.: `chevron.right` em `Views/Home/TeamInvitationsView.swift:263`).
- Marca: `NuphosMark`, `NuphosLockup`, `OnboardingMascot`, `RingBot-*` (nomes de asset ainda "Nuphos"; só o nome interno, não visível).

### 1.6 Acessibilidade

- 162 `accessibilityLabel` em `nuphos-ios`; decorativos marcados `accessibilityHidden(true)` (ex.: Theme.swift:233, 257). `accessibilityIdentifier` nos estados vazios (268).
- Movimento reduzido: 9 referências a `reduceMotion` (ex.: `Views/Home/OnboardingWelcome.swift:32,218`, `NewTaskWelcome.swift:41,48`, `MobileOnboardingPreview.swift:88`); animações de chat (`ToolCallRow.swift:234`, `RootView.swift:38`) **não** checam.

### 1.7 Movimento

`.snappy(duration: 0.25)` (`PlanDetailView.swift:384`, `RuntimePickerSheet.swift:103,136`, `MediaPager.swift:269`), `.snappy(duration: 0.22)` (`ToolCallRow.swift:234`), `.snappy` padrão (`DockPresentation.swift:33-55`, `PageTitleMenu.swift:45`), `.easeInOut(0.25)` (`RootView.swift:38`), `.easeOut(0.35)` (`OnboardingWelcome.swift:32`), `.easeOut(0.28)` + delay 0.16 / `.spring(duration: 0.34)` (`NewTaskWelcome.swift:41,48`), `.easeOut(0.2)` (`MediaPager.swift:139`), `.spring(response: 0.3, dampingFraction: 0.75)` (`OnboardingBoxModel.swift:280`), timelines 30 fps (`ToolCallRow.swift:397`, `ReasoningTile.swift:73`) e 60 fps (`OnboardingWelcome.swift:218`).

### 1.8 Localização

- `ios/Shared/Localizable.xcstrings`: idioma-fonte `en`, 2.412 chaves. Traduções: `pt-BR`, `es`, `zh-Hans` = 2.382 cada; `zh-Hant` 2.387; `fr`, `id`, `ja`, `ko`, `th` = 2.369 cada. Ou seja: **en, pt-BR, es, fr, id, ja, ko, th, zh-Hans, zh-Hant** (10).
- `ios/nuphos-ios/InfoPlist.xcstrings`: en, es, pt-BR, zh-Hans, zh-Hant com 8 chaves cada; fr, id, ja, ko, th com 4. Nome exibido do app: `INFOPLIST_KEY_CFBundleDisplayName = Mexerica` (`nuphos-ios.xcodeproj/project.pbxproj:96`).
- `apps/ios/mexerica/` contém só scripts (`render-app-icons.py`, `render-figurinhas.py`, `render-mexeriquinhas.py`, `loja/`); as telas Mexerica estão em `nuphos-ios/Mexerica/`.

---

## 2. Android (`apps/android`)

### 2.1 Tema

Material 3, `MaterialTheme(colorScheme, typography=NuphosTypography, shapes=NuphosShapes)` (`app/src/main/java/ai/nuphos/android/ui/theme/Theme.kt:121-124`). Cor dinâmica (Material You) **existe mas desligada por padrão**: `dynamicColor: Boolean = false` (Theme.kt:109), só em Android 12+ (112-113). Locals extras: `LocalAttention`, `LocalChatCanvas`, `LocalMuted`, `LocalAvatarGradient`, `LocalDarkTheme`.

### 2.2 Cores (`ui/theme/Theme.kt`, `Color.kt`)

| Papel                      | Claro     | Escuro    | Linha             |
| -------------------------- | --------- | --------- | ----------------- |
| primary (laranja Mexerica) | `#B4530A` | `#F58A1F` | Theme.kt:29 / :64 |
| onPrimary                  | `#FFF8EE` | `#171A1D` | :30 / :65         |
| primaryContainer           | `#F9E8D2` | `#4A2C0A` | :31 / :66         |
| secondary                  | `#5E4E42` | `#AEB4BC` | :33 / :68         |
| tertiary                   | `#B83A0A` | `#F47A3F` | :37 / :72         |
| error                      | `#B91C1C` | `#F06757` | :41 / :76         |
| background / canvas        | `#F3E9DA` | `#0F1113` | Color.kt:31,32    |
| surface / sheet            | `#FFF8EE` | `#171A1D` | Color.kt:33,34    |
| raised                     | `#FFFDF9` | `#1D2024` | Color.kt:35,36    |
| bolha (surfaceVariant)     | `#F0E6D6` | `#282C31` | Color.kt:42,43    |
| onBackground/onSurface     | `#2A1C14` | `#F3F4F6` | Theme.kt:46 / :81 |
| outline                    | `#6B5A4D` | `#9AA1AA` | Theme.kt:51 / :86 |
| outlineVariant / linha     | `#EADFCF` | `#32373D` | Color.kt:46,47    |
| success                    | `#3A7023` | `#7DBB5B` | Color.kt:51,52    |
| warning                    | `#A04606` | `#F5A623` | Color.kt:53,54    |
| attention                  | `#B83A0A` | `#F47A3F` | Color.kt:59,60    |
| link (brandText)           | `#2F4F7F` | `#7C9CCB` | Color.kt:25,26    |

- Cores `res/values/colors.xml`: `nuphos_canvas #F5F4F2` (linha 2), `nuphos_canvas_dark #141312` (3), `ic_launcher_background #131313` (4). `values-night` só tem `themes.xml` e `colors_widget.xml`. Tema de janela `Theme.Nuphos` (`res/values/themes.xml:3-8`, escuro em `values-night/themes.xml:3-8`) usa esses cinzas do iOS como fundo de janela, diferente do creme `#F3E9DA` do Compose (ver Inconsistências).
- Fundos de avatar dos Bots (`Color.kt:67-70`): sand `#F2E7D3`, peach `#F8DCCB`, rose `#F6D5DE`, lilac `#E5DCF5`, sky `#D6E6F7`, mint `#D3EEDF`, sage `#E1E9D1`, slate `#E1E4EA`.
- Gráficos: paleta de sistema do iOS (`IosMetrics.kt:91-107`), `#007AFF`, `#34C759`, `#FF9500`, `#AF52DE`, `#FF2D55`, `#30B0C7` (claro) e variantes escuras.

### 2.3 Tipografia

- Sem fonte customizada (sem `FontFamily`/res/font; só `FontFamily.Monospace` em `IosMetrics.kt:67`): Roboto/sistema.
- `NuphosTypography` (`ui/theme/Type.kt:15-29`): displayLarge 57/64 Bold; displayMedium 45/52 Bold; displaySmall 36/44 Bold; headlineLarge 32/38 Bold; headlineMedium 28/34 SemiBold; headlineSmall 22/28 SemiBold; titleLarge 22/28 SemiBold; titleMedium 16/22 SemiBold; titleSmall 14/20 SemiBold; bodyLarge 16/22; bodyMedium 14/20; bodySmall 12/16; labelLarge 14/20 Medium; labelMedium 12/16 Medium; labelSmall 11/14 Medium (tamanho/altura em sp). Tracking 0 sp nos títulos/corpo, negativo (-0.1 a -0.25 sp) nos displays/headlineLarge/Medium.
- `IosText` (`ui/theme/IosMetrics.kt:18-37`): title2Bold 22/28, body 17/22, headline 17/22 SemiBold, callout 16/21, subheadline 15/20, footnote 13/18, caption 12/16, caption2 11/13, caption2Mono 11/13.

### 2.4 Formas, espaçamento, movimento

- Raios (`ui/theme/Shape.kt:14-31`): button 10dp, card 14dp, extraSmall 8dp, small 10dp, medium/large 14dp, extraLarge 20dp; pílulas com `CircleShape`.
- Espaçamento: sem objeto de tokens (nenhum `Space`/`Spacing`); dp literais nas telas.
- Movimento (`ui/theme/Motion.kt:14-18`): `CONTENT = 200` ms, `RESIZE = 260` ms, `GROW = 380` ms; molas sem bounce (`DampingRatioNoBouncy`) ajustadas pelo tempo de assentamento; escala com o animador do sistema ("Remover animações").

### 2.5 Componentes e ícones

- Componentes em `app/src/main/java/ai/nuphos/android/ui/` (components/, chats/, onboarding/, login/, connectors/, widget/) e `ai/nuphos/android/mexerica/` (ex.: `berga/BergaRow.kt`, `ChatConnect*.kt` cartão de conexão de plugin, `whatsapp/`, `voice/`). Markdown: `ui/components/MarkdownText.kt`.
- Ícones: `Icons.*` do Material (55 arquivos com `Icons.`) e `painterResource`/`ImageVector` (53 arquivos); logos de conectores copiados do iOS (`ASSETS.md`: "copied byte-for-byte from the existing iOS asset catalog", `ASSETS.md:3-6`).
- Acessibilidade: 216 `contentDescription` em `ui/`; `semantics { contentDescription = … }` (ex.: `mexerica/berga/BergaRow.kt:98`, `ui/onboarding/ClaimPage.kt:396`).

### 2.6 i18n (`app/src/main/res`)

- Base `values/` (en) + `values-pt-rBR`, `values-pt`, `values-es`, `values-fr`, `values-in`, `values-ja`, `values-ko`, `values-th`, `values-zh-rCN`, `values-zh-rTW` = 11 idiomas. Cada um com ~85 arquivos `strings_*.xml` (por tema). `res/xml/` com configuração de locales.
- Marca nos textos: o fonte ainda diz "Nuphos" (`values/strings.xml:2` `app_name translatable="false"` = Nuphos; `:17` "Ask Nuphos anything…"; `values/strings_shell.xml:17,29,68,70,75`; `strings_vault.xml:4,39`), mas `app/build.gradle.kts:285-324` (`MexericaBrandStrings`) gera, a cada build, recursos `mexerica_brand_*` trocando a palavra `Nuphos` por `Mexerica` e `nuphos.ai` por `mexerica.app` em todos os `values*/strings*.xml`. Logo o usuário final vê Mexerica, mas só se o build rodar essa tarefa.
- `apps/android/mexerica/`: `README.md`, `render-brand-art.py`, `res/` (ícones, logo, nomes nos seletores; 7 locales: es, fr, in, ja, ko, pt + base), `loja/` (scripts de AAB). Falta `values-th`, `values-zh-*` em `mexerica/res` (não verificado se há texto lá).

---

## 3. CLI (`apps/cli`, Rust)

- Pacote `nuphos-cli` 0.40.0 (`Cargo.toml:3-4`); binário principal `mexerica`, alias `nuphos` com aviso (`Cargo.toml:10-16`, `src/main.rs:349`: `mexerica: the `nuphos`command is now`mexerica`; `nuphos` keeps working for now.`).
- Biblioteca de terminal: `ratatui 0.30` + `crossterm 0.29` (`Cargo.toml:28,23`). Sem owo-colors/console/colored/indicatif.
- Paleta (cores ANSI nomeadas do terminal, logo seguem o tema do terminal), em `src/app.rs` e `src/render.rs`:
  - Cyan: prompt `❯` (app.rs:735), seleção de item, spinner (850, 890), código inline (render.rs:112, 154), cabeçalho de nome (app.rs:914).
  - Yellow: avisos/notice (app.rs:678, 870, 878, 899), `?` de aprovação (render.rs:227, 241-242).
  - Green: sucesso `✓` (render.rs:238), marcador de tarefa (app.rs:1977). Red: erro `✗` e `⊘` (render.rs:239-240). DarkGray: texto atenuado (render.rs:91).
  - RGB fixos: aviso de atualização `Rgb(255,199,119)` = `#FFC777` (app.rs:631); faixa da mensagem do usuário `Rgb(36,36,36)` = `#242424` (render.rs:174).
- Símbolos: `✓` `✗` `⊘` `?` `•` (render.rs:238-242), spinner braille `⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏` a cada **120 ms** (app.rs:62, 386), `❯` prompt, `●` rodando, `›` selecionado (app.rs:1961, 1976), `Tip:` em negrito atenuado (683), bordas `BorderType::Rounded` (662, 726).
- NO_COLOR: **não tratado** (nenhuma ocorrência de `NO_COLOR` em `apps/cli`). Cores sempre emitidas pelo ratatui na TUI; as saídas não interativas (`eprintln!`) são texto puro sem cor.
- Mensagens: prefixo `mexerica: ` + erro encadeado (`src/main.rs:370`, `src/cli.rs:445`); `bail!` em minúsculas e sem ponto final (ex.: `unknown voice provider; use openai, google or xai`); sanitização de escapes ANSI/OSC vinda do servidor (`render::clean`, testes em render.rs:389, files.rs:671-677).
- Idioma: `src/mexerica/lang.rs` traduz só os textos de arquivos/Cofre/transcrição/Engine (114 entradas, `lang.rs:7`) para pt-BR, es, fr, id, ja, ko, th, zh-CN, zh-TW (`lang.rs:5`), pelo locale do terminal (`LC_ALL`, `LC_MESSAGES`, `LANG`; `pt_PT` mapeia para pt-BR, linha 1273-1274). O restante (`cli.rs`, `app.rs`, `render.rs`, `--help`) fica em inglês.

---

## 4. Extensão do Chrome

### 4.1 `apps/extension/static/tokens.css` (alinhado a `packages/design-tokens`, linhas 1-2)

Escuro "Ardósia" é o padrão (`:root`, 4-52), claro "Creme" em `:root[data-theme='light']` (54-91).

| Token             | Escuro                   | Claro                | Linha   |
| ----------------- | ------------------------ | -------------------- | ------- |
| `--mx-brand`      | `#f58a1f`                | (igual)              | 5       |
| `--mx-brand-leaf` | `#5c9b3a`                | (igual)              | 6       |
| canvas            | `#0f1113`                | `#f3e9da`            | 9 / 57  |
| sheet             | `#171a1d`                | `#fff8ee`            | 10 / 58 |
| panel             | `#1d2024`                | `#fbf2e4`            | 11 / 59 |
| raised            | `#23272b`                | `#fffdf9`            | 12 / 60 |
| sunken            | `#282c31`                | `#f0e6d6`            | 13 / 61 |
| hover             | `#30353b`                | `#e6dac6`            | 14 / 62 |
| text              | `#f3f4f6`                | `#2a1c14`            | 18 / 66 |
| text-secondary    | `#aeb4bc`                | `#5e4e42`            | 19 / 67 |
| text-tertiary     | `#9aa1aa`                | `#6b5a4d`            | 20 / 68 |
| link              | `#f58a1f`                | `#9a4805`            | 22 / 70 |
| action            | `#f58a1f`                | `#b4530a`            | 24 / 72 |
| action-hover      | `#ff9c38`                | `#9a4406`            | 25 / 73 |
| action-active     | `#de7812`                | `#803704`            | 26 / 74 |
| line              | `#32373d`                | `#eadfcf`            | 28 / 76 |
| hairline          | `rgba(255,255,255,.085)` | `rgba(42,28,20,.08)` | 29 / 77 |
| focus             | `#9aa1aa`                | `#6b5a4d`            | 31 / 79 |
| success           | `#7dbb5b`                | `#3a7023`            | 33 / 81 |
| warning           | `#f5a623`                | `#a04606`            | 35 / 83 |
| danger            | `#f06757`                | `#b91c1c`            | 36 / 84 |

- Seleção `rgba(245,138,31,.16)` escuro / `.14` claro (16, 64); `::selection` `rgba(245,138,31,.28)` (113).
- Raios: sm 8, base 12, lg 16 px (44-46). Sombras: sheet `0 0 0 1px rgba(255,255,255,.06), 0 2px 6px rgba(0,0,0,.3), 0 18px 42px -18px rgba(0,0,0,.72)` (39-41); sm `0 1px 2px rgba(0,0,0,.28)` (42). Claro: 87-90.
- Easing `cubic-bezier(0.16, 1, 0.3, 1)` (47). Fonte: `'Nunito', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif` (49-50); mono `ui-monospace, 'SF Mono', Menlo, Consolas, monospace` (51). Corpo 13.5px / line-height 1.5 (106-107). Não há `@font-face` para Nunito.
- `panel.css` (1.233 linhas): tamanhos de fonte pequenos, 10 a 12px (ex.: 10px :841, 10.5px :829/:996, 11px :885/:950, 12px :987); raios 8, 9, 13 px e 999px (pílulas) (:87, :968, :942, :905/:913); transições 140 ms (ex.: :602), pulso de voz `mxVoicePulse 1.1s ease-in-out infinite` (:863). Cores duras fora do token: `#ffffff` (:754), `#14110f` (:827, :836).
- Marca (`src/shared/brand.ts:4-12`): orange `#F58A1F`, orangeDark `#D97210`, leaf `#5C9B3A`, brown `#2A1C14`, cream `#FFF8EE`, night `#1B1511`; símbolo SVG 32×32 (15-20).
- `prefers-reduced-motion: reduce` tratado em `tokens.css:449`. `aria-label` em 20 lugares de `src/`.
- i18n: `static/_locales/en/messages.json` e `pt_BR/messages.json`; `default_locale: en` (`manifest.json:7`), `name: __MSG_extName__`, `short_name: Mexerica` (`manifest.json:3-4`). Dentro do painel, `src/shared/i18n.ts:301-325` suporta só `pt-BR` e `en` (padrão pt-BR se o navegador não for detectado).
- `apps/extension/src/api/mexerica-client.ts` contém "Nuphos" (não inspecionado se visível).

### 4.2 `apps/desktop/chrome-extension/popup.css` (47 linhas)

Popup do controle do navegador do Desktop **sem tokens**: `color-scheme: light dark`, `font: 14px system-ui, sans-serif` (21-26), largura mín. 325px (29), padding 18px, gap 12px (33-34), h1 19px (42), inputs/botões sem estilo (nativos), botão com `padding: 7px` (58). Sem cores, sem laranja, sem raios.

---

## 5. E-mails e páginas do servidor (`apps/backend/src`)

- Envio: Resend (`lib/email.ts:35-50`), remetente `Mexerica <endereço>` (42), assunto sem quebra de linha (45), HTML + texto simples, timeout 15 s.
- Tokens comuns dos templates HTML (`lib/email-otp-copy.ts:16-33`, `lib/team-invitations.ts:109-130`, `lib/identity/sign-in-alert.ts:85-92`, `lib/download-link-email.ts:114-121`): fundo da página `#f6f6f8`; cartão `#ffffff`, largura máx. 420px, raio 12px, padding 32px, borda `1px solid #e6e6ea`; fonte `-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`; texto `#1a1a1e`; secundário `#55555e`; terciário `#8a8a94`; título 16px/600; corpo 14px/line-height 1.6; rodapé 12.5px. Código OTP: 32px, 700, letter-spacing 8px, fundo `#f6f6f8`, raio 8px (`email-otp-copy.ts:24`). **Sem modo escuro, sem logo, sem laranja.**
- Botões: convite = `#1a1a1e` com texto branco, raio 8px, 14px/600, padding 11px 20px (`team-invitations.ts:105`); download = **`#7d36ec` (roxo)**, padding 12px 28px, raio 8px (`download-link-email.ts:107`).
- Outros e-mails sem layout: alerta de MFA `<p>` simples (`identity/mfa-notify.ts:40`); código de reinício do Cofre `<p>` simples (`mexerica/vault-restart/email-code.ts:46-48`); e-mail de OTP de escopo personalizado `<p>` simples (`lib/email-otp.ts:152-153`).
- Idioma: **somente inglês**, sem nenhum parâmetro de locale (busca por `locale|language|pt-BR|i18n` nos 6 arquivos: vazia). Exemplos: assunto `"${code} is your Mexerica sign-in code"` (`email-otp.ts:151`), `"You're invited to <time> on Mexerica"` (`team-invitations.ts:103`), `"New sign-in to your Mexerica account"` (`sign-in-alert.ts:55`), `"Get Mexerica for desktop"` (`download-link-email.ts:128`), `'Code to start your Vault again'` (`email-code.ts:45`). Marca vem de `BRAND_NAME = 'Mexerica'` (`mexerica/brand.ts:3`), `brandText()` troca "Nuphos" no texto do servidor (`brand.ts:15-21`).
- Páginas de navegador do servidor (`mexerica/browser-page.ts:22-47`): este sim usa a marca: `--accent #F58A1F`, `--bg/--card #FFF8EE`, `--ink #2A1C14`, `--muted #8A7565`, `--line #EADCC9` e escuro `--bg #1B1511`, `--card #241C16`, `--ink #FFF8EE`, `--muted #C9B8A6`, `--line #3D2F24` (24-25); cartão máx. 400px, raio 22px (linha do `.card`), título `800 22px/1.2 Nunito, ui-rounded, system-ui`; símbolo 52×52; alerta `#B45309` / `#F0B429` escuro (41-42); `lang` parametrizado (`opts.lang`, linha 89).

## Inconsistências encontradas (issues sugeridas)

Nenhuma foi corrigida aqui: este levantamento não muda código de produto. Cada item é uma issue sugerida, com a superfície, a evidência e o caminho proposto.

| #   | Inconsistência                                 | Onde                                 | Evidência                                                                                                                                                                                                                                                                                                                                                                                          | Proposta                                                                                  |
| --- | ---------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1   | Três claros diferentes                         | Desktop, Android, extensão, iOS      | Desktop neutro `#F4F5F6` (`lightPalette.ts`); Android e extensão Creme `#F3E9DA`; iOS cinza quente `#F5F4F2` (`ios/Shared/Theme.swift:12`)                                                                                                                                                                                                                                                         | Decidir um claro para todas as plataformas e levar ao pacote de tokens.                   |
| 2   | Escuro do iOS diferente                        | iOS                                  | `#141312` quente contra Ardósia `#0F1113` (`android/.../Color.kt:32`, `extension/static/tokens.css:9`)                                                                                                                                                                                                                                                                                             | Espelhar os tokens Ardósia no `Theme.swift`.                                              |
| 3   | iOS sem laranja de ação                        | iOS                                  | `AccentColor` e `Theme.brand` são tinta `#1C1A17`/`#F2F0EC`; laranja só em `MexericaBergaViews.swift:7-10`                                                                                                                                                                                                                                                                                         | `action.primary` no `Theme.swift` e no `AccentColor`.                                     |
| 4   | Janela do Android pisca cinza                  | Android                              | `res/values/colors.xml:2-3` usa `#F5F4F2`/`#141312`; o Compose pinta `#F3E9DA`/`#0F1113`                                                                                                                                                                                                                                                                                                           | Igualar `colors.xml` à canvas do Compose.                                                 |
| 5   | Laranja escuro em três versões                 | extensão                             | `brand.ts:7` `#D97210`, `tokens.css:26` `#de7812`, mais `#F58A1F`/`#F58B16` (`desktop/src/mexerica/theme/states.css`: `245, 139, 22`)                                                                                                                                                                                                                                                              | Um valor de hover e um de pressionado no pacote de tokens; `--mx-brand` ler `line.brand`. |
| 6   | Seleção do claro em outro laranja              | Desktop                              | `state.selected` `#F47A3F` no claro neutro contra `#F58A1F` no Creme e no escuro                                                                                                                                                                                                                                                                                                                   | Confirmar se é intencional; senão usar `#F58A1F`.                                         |
| 7   | E-mails fora da marca                          | servidor                             | Cinza `#f6f6f8`/`#1a1a1e`, sem logo, sem laranja, sem escuro (`backend/src/lib/email-otp-copy.ts:16-33`, `team-invitations.ts:109-130`); botão roxo `#7d36ec` (`lib/download-link-email.ts:107`)                                                                                                                                                                                                   | Um layout de e-mail com os tokens Creme e o laranja queimado; tirar o roxo.               |
| 8   | E-mails só em inglês                           | servidor                             | Sem parâmetro de idioma (`email-otp.ts:151`, `team-invitations.ts:103`, `sign-in-alert.ts:55`, `vault-restart/email-code.ts:45`)                                                                                                                                                                                                                                                                   | Usar o idioma da conta.                                                                   |
| 9   | E-mails sem estilo                             | servidor                             | `<p>` cru em `identity/mfa-notify.ts:40`, `vault-restart/email-code.ts:48`, `lib/email-otp.ts:153`                                                                                                                                                                                                                                                                                                 | Passar pelo mesmo layout do item 7.                                                       |
| 10  | Texto com a palavra do produto de origem       | iOS                                  | `Views/Home/RuntimePickerSheet.swift:184` "Offline · open Nuphos on that computer", sem chave no catálogo (fica em inglês em todos os idiomas)                                                                                                                                                                                                                                                     | Trocar para Mexerica e traduzir.                                                          |
| 11  | Marca do Android depende do build              | Android                              | Fonte das strings ainda com a palavra de origem (`values/strings.xml:2,17`, `strings_shell.xml`, `strings_vault.xml`); a troca é feita em `app/build.gradle.kts:285-324` e não pega a palavra colada em hífen ou ponto                                                                                                                                                                             | Teste que falha se algum texto final ainda tiver a palavra.                               |
| 12  | Nunito pedida e não carregada                  | extensão, páginas do servidor        | `extension/static/tokens.css:49-50`, `backend/src/mexerica/browser-page.ts` pedem Nunito sem `@font-face`                                                                                                                                                                                                                                                                                          | Empacotar a fonte (OFL) ou tirar da pilha.                                                |
| 13  | Dynamic Type furado                            | iOS                                  | 264 `font(.system(size:))` fixos (12 pt 65 vezes, 15 pt 53, 13 pt 47) contra `Theme.swift:125-126`                                                                                                                                                                                                                                                                                                 | Migrar para os estilos do `Theme`.                                                        |
| 14  | Contraste baixo                                | iOS, servidor, e-mails               | Hora e chevron do iOS (`stamp`, tinta a 28%) 1,82:1 no claro (`Theme.swift:48`); `preview` 3,45:1; `--muted #8A7565` 4,14:1 em `browser-page.ts:24`; `#8a8a94` 3,42:1 nos e-mails                                                                                                                                                                                                                  | Subir para 4,5:1.                                                                         |
| 15  | Escala de fonte sem regra                      | Desktop, extensão                    | 12 tamanhos diferentes no Desktop, inclusive 10, 10,5, 11,5 e 13,5 px (seção 0.2); `panel.css` da extensão com 10 a 12 px                                                                                                                                                                                                                                                                          | Migrar para a escala do DESIGN.md ao mexer em cada tela.                                  |
| 16  | Raios fora da escala                           | todas                                | Desktop `[5px]`, `[9px]`, `[3px]`, `[18px]`, `[22px]`; iOS 12, 16, 9, 24 além de 10 e 14; extensão 9 e 13; servidor 22                                                                                                                                                                                                                                                                             | Migrar para a escala 4/6/8/10/12/14/20.                                                   |
| 17  | Sombras grandes do Tailwind                    | Desktop                              | `shadow-2xl` em 18 lugares, `shadow-lg` em 14 (inclusive o toast)                                                                                                                                                                                                                                                                                                                                  | Trocar pelas sombras `--surface-shadow*`.                                                 |
| 18  | Gradiente decorativo                           | Desktop                              | `NotificationsPage.tsx:114` (azul e roxo), `BoxQuotaMeter.tsx:79`                                                                                                                                                                                                                                                                                                                                  | Superfície lisa.                                                                          |
| 19  | ✨ como símbolo de IA                          | Desktop                              | `Sparkles` em 12 arquivos, inclusive `components/EmptyState.tsx`                                                                                                                                                                                                                                                                                                                                   | Ícone da ação.                                                                            |
| 20  | Cor dura fora do tema                          | iOS, Android, extensão, CLI, Desktop | iOS `Color(hex:)` no onboarding e `.orange`/`.red` de sistema; Android 35 `Color(0x…)` fora de `ui/theme` e paleta de gráfico copiada do iOS (`IosMetrics.kt:91-107`); extensão `#ffffff` e `#14110f` em `panel.css`; CLI `Rgb(255,199,119)` e `Rgb(36,36,36)`; Desktop 84 hex em `.tsx` (mais em `ComputerCard.tsx` e `homeAnimation.tsx`) e `#ffead9`/`#943908` em `mexerica/shell/app-rail.css` | Trocar por token.                                                                         |
| 21  | Interruptor com branco fixo                    | Desktop                              | `components/ui/Switch.tsx`: bolinha `bg-white`, desligado em `bg-line-control` (1,46:1 no escuro)                                                                                                                                                                                                                                                                                                  | Token para a bolinha e trilho desligado com 3:1.                                          |
| 22  | Comentário do botão diz o contrário do código  | Desktop                              | `components/ui/button.tsx`: "ink, not a brand color", mas o primário é `action.primary` (laranja)                                                                                                                                                                                                                                                                                                  | Corrigir o comentário.                                                                    |
| 23  | Regra de ícones desatualizada                  | Desktop                              | `apps/desktop/CLAUDE.md` cita Font Awesome, que não é usado em `.tsx`                                                                                                                                                                                                                                                                                                                              | Atualizar para "Lucide".                                                                  |
| 24  | Popup do Chrome sem tema                       | Desktop                              | `apps/desktop/chrome-extension/popup.css`: `system-ui`, controles nativos, sem tokens                                                                                                                                                                                                                                                                                                              | Aplicar tokens da extensão.                                                               |
| 25  | CLI sem `NO_COLOR` e quase só em inglês        | CLI                                  | Nenhuma ocorrência de `NO_COLOR` em `apps/cli`; ajuda e TUI em inglês, tradução só em `src/mexerica/lang.rs`                                                                                                                                                                                                                                                                                       | Respeitar `NO_COLOR`; traduzir a TUI.                                                     |
| 26  | Extensão em 2 idiomas                          | extensão                             | `static/_locales/` só en e pt_BR                                                                                                                                                                                                                                                                                                                                                                   | Levar aos 10 idiomas dos apps.                                                            |
| 27  | Movimento sem padrão e reduzido parcial no iOS | iOS                                  | `.snappy`, `.easeOut` e `.spring` misturados; só 9 pontos leem `reduceMotion` (`ToolCallRow.swift:234` e `RootView.swift:38` não leem)                                                                                                                                                                                                                                                             | Constantes de movimento como no Android (`Motion.kt`) e checagem de movimento reduzido.   |
| 28  | Espaço sem tokens no Android                   | Android                              | Não há objeto de espaço; dp soltos nas telas                                                                                                                                                                                                                                                                                                                                                       | Criar `Space` igual ao iOS.                                                               |
| 29  | Selo de origem fora da escala (exceção aceita) | Desktop                              | `mexerica/composio/SourceTag.tsx`: selo "Mexerica Native"/"Mexerica Plugins" com 8 px e peso normal, em vez do Micro 11 px/500                                                                                                                                                                                                                                                                     | Exceção pedida pelo dono (18/12/2026), registrada no DESIGN.md 5.4; manter.               |
