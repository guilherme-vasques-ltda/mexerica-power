# Pele Mexerica, parte 2: barra de ícones, faixa do topo e caixa da lista. Plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development
> (recomendado) ou superpowers:executing-plans para executar tarefa por tarefa. Os passos usam
> caixas (`- [ ]`) para acompanhar.

**Objetivo:** a janela ganha uma faixa do topo de ponta a ponta (time, navegação, logo no
centro, linha laranja), uma barra de ícones fixa à esquerda e a lista de bots numa caixa própria
com campo de busca. Nenhum recurso some.

**Arquitetura:** os componentes novos ficam em `apps/desktop/src/mexerica/shell/` e reaproveitam
os componentes do upstream (`SidebarPageTabs`, `TeamSwitcherMenu`, `SidebarUserEntry`,
`SidebarInvitations`, `SidebarHistoryButtons`, `SidebarToggleButton`, menus do Base UI). Os
arquivos do upstream só mudam para montar as peças novas e deixar de desenhar o que mudou de
lugar.

**Stack:** React, Tailwind com os tokens de `packages/design-tokens`, Base UI, lucide-react,
testes com `node --test` (`*.test.ts`) e `bun test` por arquivo (`*.test.tsx`).

Especificação: `docs/superpowers/specs/2026-12-02-pele-mexerica-desktop-design.md`, Parte 2.
Depende da parte 1 (token `surface.panel`, `brandLogo`, `BRAND_SYMBOL`).

---

## Regras que valem para todas as tarefas

- **Nada é removido.** Cada recurso da tabela "O que muda de lugar" da especificação tem de
  continuar funcionando no lugar novo. Antes de tirar um botão de onde está, ponha o
  equivalente no lugar novo e confira que faz a mesma coisa.
- **Nomes acessíveis não mudam.** Os testes de ponta a ponta acham os controles pelo papel e
  pelo nome (`button` "Connectors", abas "Bots", "Tasks", "Inbox"). Um botão que vira só ícone
  mantém o mesmo nome em `aria-label` e ganha dica de texto com o mesmo nome. Os `id` das abas
  (`sidebar-bots-tab` etc.) não mudam.
- Siga `apps/desktop/CLAUDE.md`: componentes do Base UI e de `src/components/ui/`; nada de
  `<button>` cheio feito à mão (`primitiveGuard.test.ts` reprova); erros pelo toast.
- Todo texto novo passa por `t('…')` com literal em inglês e entra nos 8 arquivos de
  `src/i18n/locales/` (es, id, ja, ko, pt-BR, th, zh-CN, zh-TW), ordenados
  (`node scripts/sort-locales.mjs`). `i18n.test.ts` reprova chave faltando ou sobrando. Tirar um
  texto do código obriga a tirar a chave dos 8 arquivos.
- Cores só por token (`bg-surface-panel`, `text-secondary`, `bg-action-primary`); nada de hex
  nem de escala do Tailwind (`retiredPalette.test.ts` reprova).
- Commits em português, `tipo(escopo): texto`, terminando com:

  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011Vf2s2PJ6SzTCBViFVDmqb
  ```

- Trabalhe só na branch `claude/stoic-carson-h7t2i9`. Não faça push; quem coordena faz.
- A suíte do Desktop já tinha 16 falhas antes deste trabalho. Falha nova é sua.

Verificação (a partir de `apps/desktop`):

```bash
pnpm typecheck
```

```bash
pnpm lint
```

```bash
pnpm test > /tmp/desktop-test.txt 2>&1; echo "pnpm test saiu com $?"; grep "^not ok" /tmp/desktop-test.txt | sed 's/^not ok [0-9]* - //' | sort
```

```bash
for f in $({ git diff --relative --name-only --diff-filter=d main... -- 'src/**/*.test.tsx'; git ls-files --others --modified --exclude-standard -- 'src/**/*.test.tsx'; ls src/components/sidebar/*.test.tsx src/mexerica/*.test.tsx src/mexerica/*/*.test.tsx 2>/dev/null; } | sort -u); do [ -f "$f" ] || continue; bun test "$f" || break; done
```

```bash
(cd ../.. && bun run test && bun run format:check && bun run check:cycles)
```

---

## Como a janela é montada hoje

- `src/app/workspace/WorkspaceSplits.tsx` (fim do arquivo) devolve uma linha: o encaixe da
  barra lateral (`SidebarSlotHost`) e a mesa dos painéis (`.workspace-desk`).
- `src/components/sidebar/Sidebar.tsx` devolve um espaçador com a largura da lista e um
  `<aside>` absoluto com: `SidebarHeaderBar` (faixa de 44 px que serve de barra de título:
  recolher, busca, estatísticas, voltar/avançar), `SidebarTeamSwitcher`, as páginas
  (`SidebarTeamPages`, com as abas e o Arquivo no pé) e `SidebarFooter` (perfil, convites,
  Conectores, ajuda).
- Com a lista recolhida, o painel do canto superior esquerdo mostra `CornerSidebarToggle`.
- `NoTeamSidebar.tsx` e `SidebarNamePreview.tsx` montam versões reduzidas com as mesmas peças.

## Como fica

```
+--------------------------------------------------------------------------+
| o o o  [ícone Time v] [recolher] [<] [>]      mexerica                   |  TopBar, 44 px
+==========================================================================+  linha laranja, 2 px
| B  | [ Buscar     ⌘K ] |                                                 |
| T  | Bots           +  |                                                 |
| C  | [fixado] [fixado] |                 painéis                         |
| E  | bot                |                                                 |
|    |                    |                                                 |
| Co |                    |                                                 |
| Aj |                    |                                                 |
| Cv |                    |                                                 |
| Pe |                    |                                                 |
+----+-------------------+-------------------------------------------------+
 rail   caixa da lista
```

---

## Tarefa 1: faixa do topo

**Arquivos:**

- Criar: `src/mexerica/shell/TopBar.tsx`, `src/mexerica/shell/TopBar.test.tsx`
- Modificar: `src/components/sidebar/Sidebar.tsx`, `src/components/sidebar/header.tsx`,
  `src/components/sidebar/team-switcher-menu.tsx`, `src/components/sidebar/NoTeamSidebar.tsx`,
  `src/app/workspace/WorkspaceSplits.tsx`, `src/app/workspace/CornerSidebarToggle.tsx` e os
  cabeçalhos de painel que usam `CORNER_TITLEBAR_CLASS`, `src/index.css`

O que a faixa tem, da esquerda para a direita:

1. A folga dos botões da janela do macOS (`titlebar-lead-pad`), como hoje.
2. A troca de time: o `TeamSwitcherMenu` que já existe, com gatilho compacto (ícone do time,
   nome, setas; sem fundo; largura pelo conteúdo, com limite e reticências). O menu aberto é o
   mesmo de hoje, com todos os itens.
3. Recolher a lista (`SidebarToggleButton`) e voltar/avançar (`SidebarHistoryButtons`, com o
   histórico ao segurar o botão, como hoje).
4. No centro da janela, a logo plana (`brandLogo(tema)`), 28 px de altura, `alt` "Mexerica",
   sem capturar o mouse. Quando a largura da janela não deixa 16 px livres entre a logo e os
   controles da esquerda, mostra só a fruta (`BRAND_SYMBOL`).
5. Embaixo, de ponta a ponta, uma linha de 2 px no Laranja da marca, igual nos dois temas.
   `action.primary` não serve, porque no claro ele é o laranja queimado. Crie o token
   `line.brand` (`#F58A1F` em `light` e em `dark`) em `tokens.mjs` e use `bg-line-brand`. Cor
   cheia, sem brilho nem degradê.

Regras:

- A faixa é a área de arrastar a janela (`titlebar-drag`); os controles são `titlebar-no-drag`.
- Ela fica **acima** da barra lateral e dos painéis, na largura toda. Em `WorkspaceSplits.tsx`
  o retorno vira uma coluna: a faixa e, embaixo, a linha que existe hoje.
- A faixa precisa dos dados que hoje chegam ao `Sidebar` (segmento do time, ações do menu,
  recolher, histórico). Passe-os pelo mesmo caminho que leva o `Sidebar` ao `SidebarSlotHost`
  (um segundo encaixe, `topBar`, ao lado de `sidebar`), em vez de duplicar estado.
- `SidebarHeaderBar` e `SidebarTeamSwitcher` deixam de ser desenhados dentro do `<aside>`
  quando a faixa existe. Os componentes continuam exportados.
- Como recolher agora mora na faixa, o painel do canto não precisa mais repetir o botão: com a
  faixa presente, `CornerSidebarToggle` não desenha nada e os cabeçalhos de painel não
  reservam a folga dos botões da janela (eles agora ficam abaixo da faixa). Confira os cinco
  lugares que usam `CornerSidebarToggle` / `CORNER_TITLEBAR_CLASS`.
- Sem time (`NoTeamSidebar`) a faixa aparece com o que houver: troca de time em carregamento
  ou "criar time", e a logo.
- No Windows e no Linux os controles da janela continuam onde estão hoje; confira em
  `electron/` como a barra de título é configurada por plataforma e não mude isso.

- [ ] **Passo 1: teste que falha** (`TopBar.test.tsx`, `bun test`): a faixa desenha o nome do
      time, um botão "Collapse sidebar"/"Expand sidebar" (use o nome que o botão tem hoje),
      voltar e avançar com os nomes de hoje e uma imagem com `alt` "Mexerica"; com
      `compactLogo` desenha a fruta; sem `teamSegment` não quebra.
- [ ] **Passo 2:** token `line.brand` e teste de token passando.
- [ ] **Passo 3:** `TopBar.tsx` e a variante compacta do gatilho em `team-switcher-menu.tsx`
      (prop `compact`, padrão `false`, para não mudar os outros usos).
- [ ] **Passo 4:** montar em `WorkspaceSplits.tsx` e tirar a faixa antiga do `<aside>`.
- [ ] **Passo 5:** canto dos painéis e `NoTeamSidebar`.
- [ ] **Passo 6:** verificação e commit
      `feat(desktop): faixa do topo com time, navegacao, logo e linha laranja`.

## Tarefa 2: barra de ícones

**Arquivos:**

- Criar: `src/mexerica/shell/AppRail.tsx`, `src/mexerica/shell/AppRail.test.tsx`,
  `src/mexerica/shell/SettingsMenu.tsx`, `src/mexerica/shell/RailButton.tsx`
- Modificar: `src/components/sidebar/Sidebar.tsx`, `SidebarTeamPages.tsx`,
  `SidebarPageTabs.tsx`, `SidebarPageTab.tsx`, `SidebarFooter.tsx`, `help-menu.tsx`,
  `SidebarArchiveSection.tsx`, `SidebarStatsButton.tsx`, `NoTeamSidebar.tsx`,
  `SidebarNamePreview.tsx`, `src/index.css`

A barra tem 52 px de largura, fica à esquerda da caixa da lista, na altura toda abaixo da faixa
do topo, sobre `surface.canvas`. Ela **não** recolhe junto com a lista.

**Em cima:**

- As três abas de hoje, na vertical. Reaproveite `SidebarPageTabs` com uma prop
  `orientation: 'horizontal' | 'vertical'` (padrão `'horizontal'`): na vertical cada aba é um
  ícone (Bots, Tarefas, Caixa de entrada) com dica de texto, o contador vira um selo no canto do
  ícone, o arrastar para reordenar troca de eixo, e Alt+seta usa cima/baixo. Tudo o mais fica
  igual: `role="tab"`, `id`, nome acessível com o contador ("Bots · 3"), atalhos, anúncio para
  leitor de tela, dicas de atalho.
- Estatísticas: o `SidebarStatsButton` de hoje, no tamanho dos botões da barra.

**Embaixo:**

- Conectores: botão só com ícone, `aria-label` "Connectors", `aria-pressed` como hoje, chama
  o mesmo `onSelect('team.integrations')`.
- Ajustes: botão com engrenagem que abre `SettingsMenu`, um menu do Base UI com:
  1. "My preferences" (o `onOpenMyPreferences` de hoje);
  2. "Team settings" (o `onOpenSettings` de hoje, com o atalho mostrado);
  3. "Computers & runtimes" (o `onOpenComputers` de hoje, com o atalho);
  4. "Archive": abre os chats arquivados. Use a página de Arquivo que já existe
     (`ArchivedChatsView`, item "Archive" de `MAIN_PANE_NAV_ITEMS` em
     `src/lib/teamOverviewNav.ts`) pelo mesmo `onSelect` que as outras páginas usam. Confira que
     a página permite ver e desarquivar como a lista do pé permitia; se faltar alguma ação,
     mantenha também a lista do pé, aberta por este item. O item só aparece quando há chat
     arquivado ou a carga falhou, a mesma regra de `SidebarArchiveSection`.
  5. "Help", um submenu com o conteúdo de `SidebarHelpMenu` (novidades, atualização pronta,
     atalhos de teclado, paleta de desenvolvimento). Extraia o conteúdo do menu de ajuda para
     um componente (`HelpMenuItems`) usado nos dois lugares; os diálogos que ele abre
     (leitor de novidades, confirmação de atualização) continuam funcionando. O ponto de
     "atualização pronta" que hoje aparece no botão de ajuda aparece na engrenagem.
     Os três primeiros itens continuam também no menu do time, como hoje.
- Convites: o `SidebarInvitations` de hoje, só quando há convite.
- Perfil: o `SidebarUserEntry compact` de hoje, com o mesmo menu.

Regras:

- Os contadores e o selo do Dock hoje são calculados dentro de `SidebarTeamPages`. Tire o
  cálculo para um hook (`useSidebarCounts(sections, teamId)`) chamado por quem desenha as duas
  peças, e passe o resultado às abas. O efeito que atualiza o selo do Dock continua existindo
  uma vez só.
- Em escopo aberto (conta de nuvem, cluster, Grafana, repositório), as abas continuam
  visíveis; escolher uma volta para a lista do time naquela página, usando o caminho de volta
  que já existe.
- `SidebarFooter` deixa de ser desenhado no `<aside>` (o componente continua existindo e
  exportado). A linha de abas no pé de `SidebarTeamPages` deixa de ser desenhada.
- Sem time: a barra mostra Ajustes (só os itens que fazem sentido sem time) e Perfil.
- `SidebarNamePreview` (prévia usada no tour) passa a mostrar a barra e a caixa no estilo novo.

- [ ] **Passo 1: testes que falham** (`AppRail.test.tsx`): há três elementos `role="tab"` com
      os nomes de hoje; "Bots · 2" quando o contador é 2; um botão "Connectors"; um botão
      "Settings" cujo menu tem "My preferences", "Team settings", "Computers & runtimes",
      "Archive" (só com arquivados) e "Help"; o perfil aparece; convites só com convite.
      Acrescente a `sidebar-tab-order`/`SidebarPageTabs` um teste de que reordenar na vertical
      grava a mesma ordem que na horizontal.
- [ ] **Passo 2:** `orientation` em `SidebarPageTabs` e `SidebarPageTab`.
- [ ] **Passo 3:** `useSidebarCounts` e `HelpMenuItems`.
- [ ] **Passo 4:** `RailButton`, `SettingsMenu`, `AppRail`.
- [ ] **Passo 5:** montar no `Sidebar.tsx` (a barra fora do `<aside>` que recolhe; o espaçador
      passa a somar a largura da barra), tirar o rodapé e a linha de abas, tratar
      `NoTeamSidebar` e `SidebarNamePreview`.
- [ ] **Passo 6:** rodar os testes de `src/components/sidebar/` e ajustar os que procuravam as
      peças no lugar antigo, sem afrouxar o que eles garantem.
- [ ] **Passo 7:** verificação e commit `feat(desktop): barra de icones com abas, conectores, ajustes e perfil`.

## Tarefa 3: caixa da lista com busca

**Arquivos:**

- Criar: `src/mexerica/shell/ListSearchField.tsx`, `src/mexerica/shell/ListSearchField.test.tsx`
- Modificar: `src/components/sidebar/Sidebar.tsx`, `src/index.css`

- A caixa é o `<aside>` de hoje com outra pele: fundo `surface.panel`, cantos arredondados
  com o mesmo raio das folhas dos painéis (`--sheet-radius`), e o mesmo recuo que as folhas têm
  em relação à mesa (`--sheet-inset`) em cima, embaixo e entre a caixa e os painéis.
  Arrastar a borda para mudar a largura e o espiar com a lista recolhida continuam.
- No topo da caixa, `ListSearchField`: um botão com cara de campo (ícone de lupa, texto
  "Search", tecla `⌘K` ou `Ctrl K` conforme a plataforma), `aria-label` igual ao do botão de
  busca de hoje, que chama o mesmo `onSearch`. `SidebarSearchButton` deixa de ser desenhado na
  faixa do topo; o componente continua existindo.
- O resto da caixa não muda: cabeçalho da página, fixados, lista, cartões de primeiros passos
  e do Slack, seletor de identidade nos escopos de nuvem.

- [ ] **Passo 1: teste que falha:** o campo tem o nome acessível do botão de busca de hoje e
      chama `onSearch` no clique e no Enter.
- [ ] **Passo 2:** implementar o campo e a pele da caixa.
- [ ] **Passo 3:** conferir as regras de CSS que dependiam da altura da faixa antiga dentro do
      `<aside>` (por exemplo a alça de redimensionar em `top-[55px]`).
- [ ] **Passo 4:** verificação e commit `feat(desktop): lista de bots em caixa propria com campo de busca`.

## Tarefa 4: ícone discreto do time

**Arquivos:**

- Criar: `src/mexerica/teamIcons.ts`, `src/mexerica/teamIcons.test.ts`,
  `src/mexerica/TeamIconPicker.tsx`, `src/mexerica/renderTeamIcon.ts`
- Modificar: `src/views/settings/GeneralSection.tsx`, o ponto que monta o ícone do segmento do
  time (procure onde `teamSegment.icon` é criado)

- `teamIcons.ts`: as oito opções, cada uma com `id`, texto em inglês e ícone do lucide:
  `person` (User), `team` (Users), `office` (Building2), `work` (Briefcase), `shop` (Store),
  `home` (House), `study` (GraduationCap), `sport` (Trophy). A primeira é o padrão.
- **Na faixa do topo:** time sem imagem mostra o ícone `person` em traço fino na cor
  `text-secondary`, no lugar do quadrado com as iniciais. Time com imagem mostra a imagem em
  20 px. Nos outros lugares em que o time aparece (lista de times no menu, ajustes), nada muda.
- **Em Ajustes do time, seção Geral:** acima do envio de imagem que já existe, uma linha
  "Icon" com as oito opções (`TeamIconPicker`). Escolher uma desenha o ícone num PNG de
  128 px com fundo transparente e traço `#8C7B6C` (`renderTeamIcon`, com canvas) e envia pelo
  `api.atlasSetTeamAvatar(team.id, bytes)` que já existe. Enviar imagem própria e remover a
  imagem continuam como hoje. Só quem pode mudar o ícone hoje pode escolher uma opção.
- Erros pelo toast (`toast.apiError`), como o envio de imagem faz hoje.

- [ ] **Passo 1: testes que falham:** são oito opções com `id` únicos, a primeira é `person`,
      todo texto tem tradução; `renderTeamIcon` devolve bytes de PNG (assinatura `89 50 4E 47`)
      quando há canvas, e o teste é pulado com motivo quando não há.
- [ ] **Passo 2:** implementar as três peças e ligar na faixa do topo e em `GeneralSection`.
- [ ] **Passo 3:** verificação e commit `feat(desktop): icone discreto do time com oito opcoes`.

## Tarefa 5: fechamento da parte 2

- [ ] **Passo 1: testes de ponta a ponta.** Procure em `scripts/e2e/` os seletores que
      dependiam do lugar antigo (rodapé, linha de abas, botões da faixa) e ajuste só o que
      quebrou. Se `bun run e2e` rodar neste ambiente, rode; se não, diga no relato o que
      impediu.
- [ ] **Passo 2: inventário.** Para cada linha da tabela "O que muda de lugar" da
      especificação, aponte o arquivo e a linha onde o recurso mora agora. Qualquer linha sem
      destino é defeito a corrigir antes de fechar.
- [ ] **Passo 3: suíte inteira** do Desktop comparada com as 16 falhas conhecidas, mais os
      comandos de verificação do topo.
- [ ] **Passo 4: commit** do que restar: `test(desktop): cenarios e testes no layout novo`.
