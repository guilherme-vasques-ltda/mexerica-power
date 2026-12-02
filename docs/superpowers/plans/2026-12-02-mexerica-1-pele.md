# Pele Mexerica, parte 1: paleta, fonte e logo. Plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development
> (recomendado) ou superpowers:executing-plans para executar tarefa por tarefa. Os passos usam
> caixas (`- [ ]`) para acompanhar.

**Objetivo:** o Desktop passa a usar as cores, a fonte e a logo da Mexerica, sem mudar a
estrutura de nenhuma tela.

**Arquitetura:** a paleta troca só os valores de `packages/design-tokens/src/tokens.mjs`. A fonte
entra como pacote embutido. As imagens da marca são copiadas de `brand/` para a pasta pública do
Desktop por um plugin do Vite, então `brand/` continua sendo a única origem.

**Stack:** tokens em `.mjs` lidos pelo Tailwind, React, Vite, testes com `node --test`.

Especificação: `docs/superpowers/specs/2026-12-02-pele-mexerica-desktop-design.md`, Parte 1.

---

## Regras que valem para todas as tarefas

- **Nada é removido.** Todo recurso continua existindo. O que este plano não cita é adaptado
  ao estilo novo, nunca apagado. Arquivos do upstream (`nuphos-*.png`) ficam onde estão.
- Leia `README.md` (seção "Working Guidelines") e `apps/desktop/CLAUDE.md` antes de mexer.
- Mexa o mínimo nos arquivos do upstream. Código novo vai para `apps/desktop/src/mexerica/`.
- Commits em português, no formato `tipo(escopo): texto`, terminando com:

  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011Vf2s2PJ6SzTCBViFVDmqb
  ```

- Trabalhe só na branch `claude/stoic-carson-h7t2i9`. Não faça push; quem coordena faz.
- A suíte do Desktop já tem 16 falhas antes deste trabalho (textos com o nome da marca e
  testes que dependem de permissão de arquivo). Elas não são suas. Falha nova é sua.

Comandos de verificação (a partir de `apps/desktop`, salvo indicação):

```bash
pnpm typecheck
```

```bash
pnpm lint
```

```bash
node --experimental-strip-types --experimental-test-module-mocks --test "src/lib/themeContrast.test.ts" "src/lib/retiredPalette.test.ts" "src/mexerica/*.test.ts"
```

```bash
(cd ../.. && bun run test && bun run format:check)
```

---

## Tarefa 1: paleta nos tokens

**Arquivos:**

- Modificar: `packages/design-tokens/src/tokens.mjs`
- Modificar: `packages/design-tokens/src/tokens.test.mjs`
- Conferir: `apps/desktop/src/lib/themeContrast.test.ts`, `apps/desktop/src/index.css`

- [ ] **Passo 1: trocar os valores.** Em `tokens.mjs`, nos dois temas, usar exatamente:

  | Token            | `light`                              | `dark`                               |
  | ---------------- | ------------------------------------ | ------------------------------------ |
  | `surface.canvas` | `#F3E9DA`                            | `#120E0B`                            |
  | `surface.panel`  | `#FBF2E4` (novo, logo após `canvas`) | `#211A15` (novo, logo após `canvas`) |
  | `surface.sheet`  | `#FFF8EE`                            | `#1B1511`                            |
  | `surface.raised` | `#FFFDF9`                            | `#261E18`                            |
  | `surface.sunken` | `#F0E6D6`                            | `#2B221B`                            |
  | `state.hover`    | `{ color: '#2A1C14', alpha: 0.04 }`  | `{ color: '#FFF8EE', alpha: 0.05 }`  |
  | `state.selected` | `{ color: '#F58A1F', alpha: 0.16 }`  | `{ color: '#F58A1F', alpha: 0.18 }`  |
  | `text.primary`   | `#2A1C14`                            | `#FFF8EE`                            |
  | `text.secondary` | `#5E4E42`                            | `#C2B4A4`                            |
  | `text.tertiary`  | `#6B5A4D`                            | `#A89A8B`                            |
  | `text.inverse`   | `#FFF8EE`                            | `#1B1511`                            |
  | `text.link`      | `#9A4805`                            | `#F58A1F`                            |
  | `line.control`   | `#EADFCF`                            | `#3A2E25`                            |
  | `line.focus`     | `#6B5A4D`                            | `#A89A8B`                            |
  | `action.primary` | `#B4530A`                            | `#F58A1F`                            |
  | `status.success` | `#3A7023`                            | `#7DBB5B`                            |

  `status.warning`, `status.danger`, `status.attention`, `data.1` e todos os `avatar.*` não
  mudam. Atualize os comentários do arquivo que citam a paleta antiga ("Matches nuphos.ai's
  light palette", "The primary action is ink") para dizer o que vale agora: superfícies Creme e
  Noite da marca; a ação primária é o Laranja da marca no escuro e um laranja queimado no
  claro, porque `text.inverse` também é o texto sobre `status.danger` e `status.attention`.

- [ ] **Passo 2: rodar os testes de token e ver a única falha esperada.**

  ```bash
  cd packages/design-tokens && node --test src/tokens.test.mjs
  ```

  Esperado: passam todos menos os que comparam com valores fixos da paleta antiga
  (`hexToChannels('#F5F4F2')`, `'20, 19, 18'` e semelhantes).

- [ ] **Passo 3: atualizar só as expectativas fixas** em `tokens.test.mjs` para os valores
      novos (por exemplo `surface.canvas` escuro `#120E0B` vira `'18, 14, 11'`). Não afrouxe
      nenhuma regra de contraste. Rode de novo: todos passam.

- [ ] **Passo 4: contraste no Desktop.**

  ```bash
  cd apps/desktop && node --experimental-strip-types --test src/lib/themeContrast.test.ts src/lib/retiredPalette.test.ts
  ```

  Se `themeContrast` reprovar algum par, ajuste o **valor do token** em passos pequenos na
  direção do contraste (escurecer no claro, clarear no escuro) até passar, e registre o valor
  final na tabela da especificação. Não mude o teste.

- [ ] **Passo 5: cores fixas que espelham a paleta antiga.** Procure os hex antigos fora dos
      tokens e troque pelo token ou pelo valor novo equivalente:

  ```bash
  cd apps/desktop && grep -rnE "#(141312|1A1917|242321|272624|F5F4F2|FCFBF9|FFFFFE|EEECE8|1C1A17|F2F0EC)" --include=*.ts --include=*.tsx --include=*.css --include=*.html src electron index.html
  ```

  Inclui a cor de fundo da janela no processo principal do Electron (evita um clarão da cor
  antiga ao abrir). Em `index.css`, os blocos de variáveis que repetem tons neutros da paleta
  antiga (sombras, fios de 1 px, barra de rolagem, mapa de calor) ficam como estão, a não ser
  que fiquem visivelmente frios sobre o Creme ou a Noite; nesse caso aqueça o tom mantendo a
  mesma opacidade.

- [ ] **Passo 6: verificação e commit.** `pnpm typecheck`, `pnpm lint`, testes acima,
      `bun run test` e `bun run format:check` na raiz.

  ```bash
  git add packages/design-tokens apps/desktop && git commit -m "feat(desktop): paleta da Mexerica nos tokens de cor"
  ```

## Tarefa 2: fonte Nunito

**Arquivos:**

- Modificar: `apps/desktop/package.json`, `apps/desktop/pnpm-lock.yaml`
- Modificar: `apps/desktop/src/main.tsx`, `apps/desktop/tailwind.config.js`,
  `apps/desktop/src/index.css`
- Criar: `apps/desktop/src/mexerica/font.test.ts`

- [ ] **Passo 1: teste que falha.** `src/mexerica/font.test.ts`:

  ```ts
  import assert from 'node:assert/strict'
  import { readFileSync } from 'node:fs'
  import { test } from 'node:test'

  import config from '../../tailwind.config.js'

  test('Nunito is the first sans font in Tailwind and in the base stylesheet', () => {
    const sans = config.theme.extend.fontFamily.sans

    assert.equal(sans[0], 'Nunito Variable')
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')

    assert.match(css, /font-family:\s*'Nunito Variable'/)
  })

  test('the font ships with the app instead of loading from the network', () => {
    const entry = readFileSync(new URL('../main.tsx', import.meta.url), 'utf8')

    assert.match(entry, /@fontsource-variable\/nunito/)
  })
  ```

  Rode e veja falhar. Se o Node não importar `tailwind.config.js` por causa de algum import
  dele, leia o arquivo como texto e confira com regex, como no segundo teste.

- [ ] **Passo 2: instalar.** `cd apps/desktop && pnpm add @fontsource-variable/nunito`
      (licença OFL). Só o `package.json` e o `pnpm-lock.yaml` do Desktop mudam.

- [ ] **Passo 3: ligar.** Em `src/main.tsx`, junto dos outros imports de estilo,
      `import '@fontsource-variable/nunito'`. Em `tailwind.config.js`,
      `sans: ['Nunito Variable', '-apple-system', 'BlinkMacSystemFont', 'Inter', 'system-ui', 'sans-serif']`.
      Em `index.css`, na regra base que hoje começa com `-apple-system`, ponha
      `'Nunito Variable'` na frente. A fonte monoespaçada não muda. Se houver política de
      segurança de conteúdo restringindo fontes, confirme que `font-src 'self'` basta.

- [ ] **Passo 4: verificar e commitar.**

  ```bash
  git add apps/desktop && git commit -m "feat(desktop): fonte Nunito embutida no app"
  ```

## Tarefa 3: imagens da marca copiadas de `brand/`

**Arquivos:**

- Criar: `apps/desktop/scripts/copy-brand-assets.ts`
- Criar: `apps/desktop/scripts/copy-brand-assets.test.ts`
- Modificar: `apps/desktop/vite.config.ts`, `apps/desktop/.gitignore`
- Modificar: `apps/desktop/package.json` (incluir `scripts/*.test.ts` no `test`, se ainda não
  estiver coberto)

O que copiar (origem em `brand/assets/`, destino em `apps/desktop/public/mexerica/`):

| Origem                                                  | Destino                          |
| ------------------------------------------------------- | -------------------------------- |
| `logo/02-logo-plana/svg/mexerica-logo-claro.svg`        | `logo/mexerica-logo-claro.svg`   |
| `logo/02-logo-plana/svg/mexerica-logo-escuro.svg`       | `logo/mexerica-logo-escuro.svg`  |
| `logo/03-simbolo/svg/mexerica-simbolo.svg`              | `logo/mexerica-simbolo.svg`      |
| o PNG de 512 px do ícone do app em `logo/05-icone-app/` | `logo/mexerica-icone.png`        |
| `mexeriquinhas/<conjunto>/<64\|128\|256>/<quadro>.webp` | `mexeriquinhas/…` (mesma árvore) |

- [ ] **Passo 1: teste que falha.** `copyBrandAssets(brandDir, publicDir)` copia a árvore
      acima para uma pasta temporária; o teste confere que os 3 SVG e o PNG existem, que
      `mexeriquinhas/developer/128/trabalhando-1.webp` existe, que são 22 conjuntos com 27
      arquivos cada, que rodar duas vezes não falha, e que um arquivo que não está na lista
      (por exemplo `LEIA-ME.txt`) não é copiado.

- [ ] **Passo 2: implementar** `copyBrandAssets` com `node:fs` (`cpSync`, `mkdirSync`),
      sem dependência nova. Exportar também `mexericaBrandAssets(): Plugin`, que chama a cópia
      em `buildStart`, para valer no `dev` e no `build`.

- [ ] **Passo 3: ligar no Vite.** Em `vite.config.ts`, adicionar `mexericaBrandAssets()` à
      lista de plugins. Em `.gitignore` do Desktop, adicionar `public/mexerica/`.

- [ ] **Passo 4: conferir de verdade.** `cd apps/desktop && pnpm exec vite build` e ver que
      `dist/mexerica/logo/mexerica-logo-claro.svg` existe. Se o build completo não rodar neste
      ambiente, rode a função direto e diga isso no relato.

- [ ] **Passo 5: commit.**

  ```bash
  git add apps/desktop && git commit -m "feat(desktop): copia as imagens da marca de brand/ para o app"
  ```

## Tarefa 4: logo e ícone da Mexerica nas telas

**Arquivos:**

- Modificar: `apps/desktop/src/views/LoginView.tsx`
- Modificar: `apps/desktop/src/components/AppErrorBoundary.tsx`
- Modificar: os demais lugares que mostram `/nuphos-icon.png` ou `/nuphos-lockup-*.png`
- Criar: `apps/desktop/src/mexerica/brandAssets.ts`, `apps/desktop/src/mexerica/brandAssets.test.ts`

- [ ] **Passo 1: um lugar só para os caminhos.** `src/mexerica/brandAssets.ts`:

  ```ts
  /** Paths of the brand images the Vite plugin copies from `brand/` into `public/mexerica/`. */
  export const BRAND_SYMBOL = '/mexerica/logo/mexerica-simbolo.svg'
  export const BRAND_APP_ICON = '/mexerica/logo/mexerica-icone.png'

  /** The flat logo with the name: brown on light surfaces, cream on dark ones. */
  export function brandLogo(theme: 'light' | 'dark'): string {
    return `/mexerica/logo/mexerica-logo-${theme === 'dark' ? 'escuro' : 'claro'}.svg`
  }
  ```

  Teste: `brandLogo('dark')` termina em `escuro.svg`, `brandLogo('light')` em `claro.svg`, e
  nenhum arquivo em `src/` (fora de testes) ainda cita `nuphos-icon.png` ou `nuphos-lockup`.

- [ ] **Passo 2: trocar os usos.** Encontre todos:

  ```bash
  cd apps/desktop && grep -rn "nuphos-icon\|nuphos-lockup" src electron
  ```

  Login usa `brandLogo(resolved)` com `alt` "Mexerica" e mantém a altura de hoje. Onde hoje
  aparece o ícone quadrado do app (tela de erro, consentimento, tour, notificação de exemplo,
  primeira abertura) entra `BRAND_APP_ICON`; onde cabe só um símbolo pequeno, `BRAND_SYMBOL`.
  O link de download de logo no assistente do Lark passa a baixar o ícone da Mexerica com nome
  de arquivo `mexerica-logo.png`. Não apague os PNG antigos de `public/`.

- [ ] **Passo 3: verificação completa da parte 1.** Todos os comandos do topo deste plano,
      mais a suíte inteira do Desktop comparada com a lista de 16 falhas conhecidas:

  ```bash
  cd apps/desktop && pnpm test > /tmp/desktop-test.txt 2>&1; echo "pnpm test saiu com $?"; grep "^not ok" /tmp/desktop-test.txt | sed 's/^not ok [0-9]* - //' | sort
  ```

- [ ] **Passo 4: commit.**

  ```bash
  git add apps/desktop && git commit -m "feat(desktop): logo e icone da Mexerica no login e nas telas de marca"
  ```
