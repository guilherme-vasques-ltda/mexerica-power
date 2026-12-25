<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/assets/logo/06-web-e-redes/readme-hero-escuro-1280x420.png">
    <source media="(prefers-color-scheme: light)" srcset="brand/assets/logo/06-web-e-redes/readme-hero-claro-1280x420.png">
    <img alt="Mexerica Power — Bots de IA que trabalham com o seu time, no mesmo chat" src="brand/assets/logo/06-web-e-redes/readme-hero-claro-1280x420.png" width="100%">
  </picture>
</div>

# Mexerica Power

[![Licença: Apache-2.0](https://img.shields.io/badge/Licen%C3%A7a-Apache%202.0-F58A1F.svg)](LICENSE)
[![Documentação](https://img.shields.io/badge/Docs-docs.mexerica.app-F58A1F.svg)](https://docs.mexerica.app)
[![Site](https://img.shields.io/badge/Site-mexerica.app-F58A1F.svg)](https://mexerica.app)
[![Download](https://img.shields.io/badge/Download-mexerica.app%2Fdownload-F58A1F.svg)](https://mexerica.app/download)
[![Mexerica para Chrome](https://img.shields.io/badge/Chrome-Mexerica%20para%20Chrome-2A1C14.svg)](https://chromewebstore.google.com/detail/pnljfiofbejipilpehifomcblmafddlf)
[![DCO 1.1](https://img.shields.io/badge/DCO-1.1-5C9B3A.svg)](DCO)
[![GitHub Discussions](https://img.shields.io/badge/GitHub-Discussions-5C9B3A.svg)](https://github.com/guilherme-vasques-ltda/mexerica-power/discussions)

**Bots de IA que trabalham com o seu time, no mesmo chat.**

A Mexerica Power é um workspace de código aberto (Apache-2.0) para times que
trabalham com agentes de IA. Cada Bot roda com a conta do provedor que você já
usa — Claude Code, Codex, OpenCode, Grok Build, Antigravity ou Hermes — no seu
computador ou em um servidor próprio, e o time inteiro acompanha e conduz o
trabalho no mesmo chat: todos veem as mesmas mensagens, chamadas de ferramentas
e resultados.

Use a Mexerica para desenvolver e revisar código, investigar incidentes,
consultar sistemas conectados ou automatizar rotinas recorrentes sem depender
de um único computador ligado.

<div align="center">
  <img alt="Mexerica Desktop — workspace compartilhado com vários Bots de IA lado a lado" src="brand/assets/logo/06-web-e-redes/readme-desktop-preview-1440x860.png" width="100%">
</div>

### Mexeriquinhas

![Mexeriquinhas — avatares 3D dos Bots na Mexerica](brand/assets/logo/06-web-e-redes/readme-mexeriquinhas-showcase-1280x360.png)

A Mexerica traz conjuntos de personagens 3D e papéis de Bot definidos em
[`packages/mexeriquinhas`](packages/mexeriquinhas/README.md). A arte 3D dos
personagens é liberada sob Apache-2.0 e as marcas, logos e banners da Mexerica
seguem a licença de marca em
[`brand/LICENCA-DA-ARTE.md`](brand/LICENCA-DA-ARTE.md).

## Uma feira organizada com Bots

Na equipe fictícia Pomar, a Nina prepara o guia da feira, o Lume monta o mapa
das bancas e o Caju revisa a programação. Estas telas do Desktop usam dados de exemplo.

**O que precisa de mim?** No quadro de Projetos, a primeira coluna reúne uma
pergunta sobre a capa e um convite que aguarda aprovação. As outras mostram
o trabalho em andamento e o que já ficou pronto.

[![Quadro da Feira do Pomar com dois trabalhos esperando você, três em andamento e três prontos](mexerica/galeria/quadro.png)](mexerica/galeria/quadro.png)

**Qual foto vai na capa?** No chat, a Nina explica a diferença entre as fotos.
Você pode escolher uma delas, sugerir outra opção ou adiar a decisão.

[![Nina pergunta se o guia deve mostrar a praça com o coreto ou as bancas da feira](mexerica/galeria/pergunta.png)](mexerica/galeria/pergunta.png)

O quadro depende de Projetos estar habilitado no servidor. Para usar um
serviço externo, o Bot precisa de uma conexão configurada e das permissões
para a ação.

## O que está disponível

- **Mexerica Desktop** para macOS (Apple Silicon), Windows e Linux, no
  [canal oficial de download](https://mexerica.app/download).
- **Mexerica para Chrome** na
  [Chrome Web Store](https://chromewebstore.google.com/detail/pnljfiofbejipilpehifomcblmafddlf).
- **iPhone e iPad** em beta pelo TestFlight, com vagas limitadas; o convite
  fica em [mexerica.app/download](https://mexerica.app/download).
- **Android** em teste interno, sem distribuição pública no momento.
- **CLI `mexerica`** e **imagens de runtime** para servidores e contêineres,
  compiladas a partir do código-fonte neste repositório.
- **Servidor próprio** pela receita de Docker Compose em [`deploy/compose`](deploy/compose/README.md),
  com opções de produção em [`deploy/mexerica`](deploy/mexerica/README.md),
  [`deploy/helm`](deploy/helm/README.md) e [`deploy/railway`](deploy/railway/README.md).

A documentação oficial está em [docs.mexerica.app](https://docs.mexerica.app).

## Áreas do workspace

- **Bots e Berga.** Converse com um Bot em particular ou com vários Bots e
  pessoas nos canais da equipe. Peça que um Bot delegue trabalho em segundo
  plano: os trabalhos auxiliares herdam os acessos e o modo de permissão dele e
  relatam o resultado de volta ao chat. O **Berga** coordena os especialistas
  da equipe em uma conversa privada por pessoa e por equipe: ele não executa
  arquivos nem ferramentas, entrega etapas aos Bots e acompanha o resultado na
  **Torre de controle**, com aprovações automáticas, verificação de trabalhos
  parados e Modo Diretor.
- **Projetos.** Reúna até 20 repositórios do GitHub, cada um com a sua branch,
  as instruções do projeto e quem pode vê-lo. Trabalhos e Bots do projeto já
  sabem quais repositórios usar; o agente clona ou atualiza o que falta no
  computador em que roda. Um projeto privado abre na conversa de um Bot só dele,
  com os Trabalhos e o Contexto ao lado. Exige a instalação do GitHub App do Mexerica na
  organização ou conta dona dos repositórios.
- **Trabalhos e Caixa de entrada.** Um Trabalho é uma conversa isolada para um
  pedido pontual, criada por você, delegada por um Bot ou disparada por uma
  automação, um webhook ou a CLI. A **Caixa de entrada** reúne só o que precisa
  da sua resposta: perguntas abertas, pedidos de aprovação, menções em canais
  compartilhados e pedidos de colegas para usar o seu computador.
- **Minhas tarefas, Pessoas e Notas.** Três áreas pessoais, privadas por
  pessoa dentro de cada equipe e sincronizadas nos seus aparelhos. **Minhas
  tarefas** organiza listas, prioridades, datas, repetição e uma Caixa de
  entrada própria. **Pessoas** guarda contatos, datas importantes e rotinas de
  contato. **Notas** é um mural de cartões com categorias, fixação e arquivo.
  Cada área pode ser desligada nas Configurações.
- **Cofre.** Guarda tokens, chaves de API e senhas cifrados nos seus próprios
  aparelhos; o servidor guarda apenas dados cifrados e não consegue abrir um
  item. Os Bots usam o segredo pelo nome, e a saída das ferramentas mostra
  `[vault:NAME]` no lugar do valor. Um aparelho novo entra com aprovação de
  outro aparelho do Cofre ou com a senha do Cofre.
- **Skills.** Instruções reutilizáveis que ensinam os Bots a trabalhar do jeito
  da equipe, pessoais ou compartilhadas. **Descobrir** procura skills no
  catálogo público `skills.sh` através do seu servidor e permite instalá-las no
  espaço escolhido. Skills orientam o comportamento, sem conceder ferramentas
  nem permissões além das que o Bot já tem.
- **Catálogo.** Reúne **Conectores**, **Plugins**, **Apps dos dispositivos** e
  **Marketplace**, com os modelos de Bot e as skills. O catálogo **Mexerica Plugins** reúne
  conexões gerenciadas para ferramentas de engenharia, produto e operação —
  como GitHub, Linear, Slack, Notion, Figma, Canva, Trello, Supabase, Vercel,
  provedores de nuvem, bancos de dados e contas Google (Gmail e Agenda). Também
  é possível cadastrar servidores **MCP** próprios. Cada conexão fica no escopo
  da equipe ou pessoal e é liberada Bot por Bot.
- **Skyberga.** Assistente de tela do macOS em um painel flutuante. Mostra onde
  clicar em **Mostre-me**, age em **Segundo plano** sem mexer no seu mouse e no
  seu teclado, e pode clicar e digitar em **Agir**, sempre com a sua
  permissão. **Apontar e Pedir** envia uma pergunta sobre um ponto da tela.
  Apps protegidos e campos de senha nunca são lidos nem controlados;
  **Esc duas vezes** para tudo.
- **Agenda e automações.** Gatilhos por horário, por webhook ou por evento de
  uma conta conectada acordam um Bot sem ninguém escrever na hora. O
  **Calendário de automações** reúne em mês, semana, dia ou próximos 7 dias as execuções, as
  próximas verificações dos **Loops**, os lembretes e as tarefas pessoais.
- **Voz.** A extensão do Chrome grava áudio que entra como texto na conversa, e
  os canais aceitam anexos de áudio.

## Aplicativos

- **Desktop (Mac, Windows e Linux).** Reúne as conversas e as ferramentas do
  dia a dia numa janela só, com áreas de trabalho que abrem Browser, Files,
  Terminal, Architecture, Designs, Monitoring, Custom boards e **Desktop**,
  para ver e controlar a tela de um computador ou Box remoto, ao lado da
  conversa. Painéis mostram repositórios e pull requests de GitHub e
  GitLab, issues do Linear, Kubernetes, Grafana, provedores de nuvem, bancos de
  dados e logs. O tema, o idioma e as atualizações ficam nas Configurações.
- **Celular (iOS e Android).** Acompanhe conversas, canais, trabalhos e
  aprovações, responda perguntas, fale com o Berga, use Skills e Cofre e veja
  computadores e runtimes da equipe. O app é a mesma conta e o mesmo servidor
  do Desktop. iOS pelo TestFlight (beta limitada) e Android em teste interno.
- **CLI.** O cliente de terminal `mexerica` fala com a mesma API do Desktop e
  oferece uma interface em tela cheia e comandos para scripts, como `exec`,
  `conversations`, `projects`, `vault` e `agent`. A distribuição pré-compilada
  ainda não foi publicada; compile em [`apps/cli`](apps/cli/README.md).
- **Mexerica para Chrome.** Painel lateral ao lado de qualquer site, com a
  mesma conta do app: usa a página, o título, o texto selecionado e o conteúdo
  da aba; anota até 10 pontos da tela; e trabalha no navegador em abas
  separadas com os modos **Perguntar antes**, **Automático** ou **Somente
  leitura**. Também responde a menções `@mexericabot` no X: a resposta é
  publicada por você, nunca pela extensão. Requer Chrome 120 ou mais novo no
  computador.

## Arquitetura

```mermaid
flowchart LR
  subgraph Apps["Aplicativos"]
    Desktop["Desktop (Mac · Windows · Linux)"]
    Mobile["iOS e Android"]
    CLI["CLI (Rust)"]
    Chrome["Mexerica para Chrome"]
  end

  subgraph Core["Backend (Bun / Hono)"]
    API["API HTTP e WebSocket"]
    Mongo[("MongoDB")]
    Storage[("S3 / Cloudflare R2 / RustFS")]
    Redis[("Redis / Valkey (opcional)")]
  end

  subgraph Runtimes["Runtimes dos Bots"]
    Gateway["Gateway ACP"]
    Providers["Claude Code · Codex · OpenCode · Grok Build · Antigravity · Hermes"]
  end

  subgraph Isolated["Processo separado (GPL-3.0-only)"]
    WA["apps/whatsapp-bridge"]
  end

  Desktop --> API
  Mobile --> API
  CLI --> API
  Chrome --> API
  API --> Mongo
  API --> Storage
  API --> Redis
  API <-->|"WebSocket / túnel ACP"| Gateway
  Gateway --> Providers
  API <-->|"socket Unix local"| WA
```

## Código no repositório

| Caminho                                                        | Licença                                                    | O que é                                                                  |
| -------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| [`apps/backend`](apps/backend/README.md)                       | Apache-2.0                                                 | API em Bun/Hono: contas, equipes, sessões, runtime, integrações          |
| [`apps/desktop`](apps/desktop/README.md)                       | Apache-2.0                                                 | Aplicativo Electron/React para Mac, Windows e Linux                      |
| [`apps/runtime`](apps/runtime/README.md)                       | Apache-2.0 (OpenAB: MIT)                                   | Imagens de runtime dos agentes e adaptadores ACP                         |
| [`apps/ios`](apps/ios/README.md)                               | Apache-2.0                                                 | Aplicativo SwiftUI para iPhone e iPad                                    |
| [`apps/android`](apps/android/README.md)                       | Apache-2.0                                                 | Aplicativo Android em Jetpack Compose                                    |
| [`apps/cli`](apps/cli/README.md)                               | Apache-2.0                                                 | Cliente de terminal em Rust                                              |
| [`apps/extension`](apps/extension/README.md)                   | Apache-2.0                                                 | Extensão Mexerica para Chrome                                            |
| [`apps/whatsapp-bridge`](apps/whatsapp-bridge/README.md)       | **GPL-3.0-only** ([LICENSE](apps/whatsapp-bridge/LICENSE)) | Ponte do WhatsApp Web em processo separado, ligada por socket Unix local |
| [`packages/comment-anchor`](packages/comment-anchor/README.md) | Apache-2.0                                                 | Âncora dos comentários dos entregáveis, a mesma no Desktop e no servidor |
| [`packages/design-tokens`](packages/design-tokens/README.md)   | Apache-2.0                                                 | Tokens de design compartilhados pelas superfícies                        |
| [`packages/mexeriquinhas`](packages/mexeriquinhas/README.md)   | Apache-2.0                                                 | Catálogo de papéis e arte 3D dos avatares dos Bots                       |
| `packages/personal-areas`                                      | Apache-2.0                                                 | Tipos compartilhados de Minhas tarefas, Pessoas e Notas                  |
| [`packages/skyberga`](packages/skyberga/README.md)             | Apache-2.0                                                 | Contratos compartilhados do Skyberga entre backend, Electron e HUD       |

`apps/whatsapp-bridge` é um programa separado sob **GPL-3.0-only**
([`apps/whatsapp-bridge/LICENSE`](apps/whatsapp-bridge/LICENSE)), não
Apache-2.0. O servidor só conversa com ele por um socket Unix local e nunca o
importa. O gateway OpenAB em `apps/runtime/openab` é MIT
([`apps/runtime/openab/LICENSE`](apps/runtime/openab/LICENSE)).

As imagens multi-arquitetura (`linux/amd64` e `linux/arm64`) de runtime são
publicadas em
[`ghcr.io/guilherme-vasques-ltda/mexerica-runtime`](apps/runtime/mexerica/README.md)
com as variantes `claude-code`, `codex`, `grok`, `antigravity`, `opencode`,
`hermes` e `dsh`.

## Documentação

- **Documentação oficial:** [docs.mexerica.app](https://docs.mexerica.app) —
  introdução, início rápido, conceitos, Bots, runtimes, automações, Berga,
  Loops, Projetos, áreas pessoais, Cofre, Skills, Memórias, Conectores, canais,
  aplicativos e auto-hospedagem.
- **Documentação de cada aplicativo:** nos READMEs das pastas em **Código no
  repositório**, acima.
- **Índice do código:** [`openwiki/quickstart.md`](openwiki/quickstart.md) e
  [`openwiki/index.md`](openwiki/index.md), com um mapa gerado de arquitetura,
  backend, turnos e runtimes, Desktop, aplicativos móveis, CLI, desenvolvimento
  local, auto-hospedagem, releases e testes.
- **Auto-hospedagem:** [`deploy/compose/README.md`](deploy/compose/README.md),
  [`deploy/mexerica/README.md`](deploy/mexerica/README.md) (Ubuntu com Podman
  sem root e Cloudflare Tunnel),
  [`deploy/helm/README.md`](deploy/helm/README.md) (Kubernetes) e
  [`deploy/railway/README.md`](deploy/railway/README.md) (Railway).
- **Operação e releases:** [`docs/releases.md`](docs/releases.md) e
  [`apps/runtime/mexerica/README.md`](apps/runtime/mexerica/README.md).

## Auto-hospedagem

```sh
cd deploy/compose
./init-env.sh
docker compose up -d --build --wait --wait-timeout 600
```

`deploy/compose` sobe uma pilha mínima completa com um `docker compose up`:
MongoDB, armazenamento compatível com S3, backend e um runtime de agente.
Clientes apontam para o seu servidor pela tela de login (Desktop e iOS em
**Autohospedado? Defina o endpoint da API**, Android nas **configurações de
servidor** e a CLI pelo endereço salvo). Detalhes, requisitos e o que fica
desligado em servidor próprio estão no
[`deploy/compose/README.md`](deploy/compose/README.md) e no
[`deploy/mexerica/README.md`](deploy/mexerica/README.md).

<a id="local-development"></a>

## Desenvolvimento local

Pré-requisitos: Bun para o backend, Node.js 24 e pnpm para o Desktop, `jq`
para os testes da raiz, Docker para a pilha local e Rust para o runtime local.

```bash
bun run dev          # pilha local, backend, runtime e Desktop
bun run e2e scripts/e2e/chains/1.ts
bun run check:changed --fix   # lint, formato e verificações só dos arquivos alterados
bun run format:check
```

Cada pasta traz os comandos de build, teste e lint no seu README; veja também
[CONTRIBUTING.md](CONTRIBUTING.md). O guia de verificação por área está em
[CONTRIBUTING.md](CONTRIBUTING.md#verification-before-merge) e na seção
**Working Guidelines** abaixo.

<a id="parallel-instances"></a>

### Instâncias em paralelo

Cada checkout ou worktree pode rodar `bun run dev` ao mesmo tempo. Todas as
instâncias compartilham uma mesma pilha local, e cada uma ganha portas
próprias, perfil do Desktop, login, logs e o nome do diretório como instância.

```bash
bun run dev:instances           # nome, estado, portas, uso de disco e worktree de cada instância
bun run dev:instances rm <name> # para e apaga o perfil, o login, os logs e o worktree limpo dessa instância
```

## Tarefas privadas de texto na OpenAI

A prévia no servidor vem ligada por padrão, mas só aceita novas tarefas com a
agenda Redis e a chave de cifragem configuradas. Cada envio exige a chave OpenAI
da própria pessoa, consentimento e limite de gasto. Ainda não está disponível
nos aplicativos. Para desligar novos envios, configure `MEXERICA_OPENAI_ASYNC=false`;
leitura e exclusão de tarefas existentes continuam disponíveis.

## Working Guidelines

`AGENTS.md` and `CLAUDE.md` point coding agents here. This section holds the
repository rules for people and agents alike; how we work day to day (decide
and go, check only what changed, no cross-review unless asked) is at the top of
[`AGENTS.md`](AGENTS.md).

### Pull requests

- Open PRs ready for review. Use a draft only when the change is genuinely
  unfinished or a draft was asked for.
- Titles follow Semantic Commit Messages, e.g.
  `fix(agent): improve agent chat traces`, with no tool prefix such as
  `[codex]`.
- Develop and check backend-only changes from `apps/backend` and desktop-only
  changes from `apps/desktop`. A contract change that affects both lands in one
  PR so the API and the desktop client stay compatible.
- **Keep OpenWiki and User Docs always up to date:** OpenWiki (`openwiki/`) is
  our regenerated technical reference for agents (do not hand-edit); the user
  manual in `apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/*.md`
  (consulted by Berga via `mexerica_docs` and all Bots) and `docs.mexerica.app`
  (`guilherme-vasques-ltda/docs`, all 21 supported languages — noting `ur`/`gn`
  Mintlify platform schema status where applicable) serve end users in plain
  language. Every PR that adds or changes user-facing behavior, limits, UI
  labels, or flags must update the matching bundled reference doc in the same PR
  and track the matching `docs.mexerica.app` update.

### Localization (i18n)

- The apps ship 21 languages: `en`, `pt-BR`, `es`, `fr`, `id`, `ja`, `ko`,
  `th`, `zh-CN`/`zh-Hans`, `zh-TW`/`zh-Hant`, `hi`, `pt-PT`, `it`, `bn`, `ru`,
  `ur` (right to left), `gn`, `es-AR`, `de`, `pl` and `uk`. Every new or changed
  text a person sees (UI, errors, notifications, emails) ships in all of them,
  on every surface it touches, in the same PR.
- Check and fill with `node scripts/i18n-check.mjs` (Desktop, iOS and Android):
  it lists what is missing, `--export <file>` writes the missing texts with the
  English, and `--apply <file>` writes the filled file back, refusing empty,
  untranslated or placeholder-changed entries. `scripts/i18n-check.test.mjs`
  fails while any language lacks a text, and while an iOS key that is only a name
  (`home.bar.inbox`) lacks its English. The Chrome extension, the CLI and the
  server maps are typed per language, so the typecheck catches a missing one.
- Words, glossary, the forbidden internal terms and right-to-left rules live in
  `DESIGN.md` §7.3 and §7.4. `pt-BR` follows its own reviewed wording (for
  example "chave", never "token").

### CI and runners

Every GitHub-hosted job in this repository shares one organization-wide pool of
runners, and GitHub has no job priority. Linux and Windows jobs barely wait: on
2026-12-25, 135 jobs ran at once and none waited more than 21 seconds. Macs do
wait: that week at most 17 ran at once, and one job waited 12 minutes. A
pull-request job that holds a Mac delays releases, so:

- Use macOS runners only for steps that need Xcode or the iOS simulator. The
  macOS slots are the scarcest, and releases and TestFlight wait for them too.
- Give every job a `timeout-minutes` and every pull-request workflow a
  `concurrency` group with `cancel-in-progress: true`. A hung simulator or a
  superseded run otherwise holds a runner for hours.
- Never run a fork's pull request on a self-hosted runner. The
  repository is public, so that runner would execute anyone's code.

A workflow added only to capture screenshots or a recording for a pull request
lives on its own branch, so `workflow_dispatch` cannot start it:

- Gate each job on `[run]` in the commit message, e.g.
  `if: contains(github.event.head_commit.message, '[run]')`. Otherwise every
  push to the branch, including merges from main, runs it again.
- Delete the workflow file once the evidence is captured, and the branch with
  it. A leftover workflow keeps firing on later pushes.

### Backend environment variables

`apps/backend/src/config.ts` and the section files under
`apps/backend/src/config/` are the only place backend env vars are read and
documented. `src/config.env-sync.test.ts` enforces the rules below in CI.

- Read env only through the helpers in `src/config/env.ts` (`required()`,
  `optional()`, `bool()`, …), in the section that owns the feature. No other
  file under `src/` or `scripts/` may touch `process.env` or `Bun.env`; tests
  and the test's `BYPASS_ALLOWLIST` are the exceptions.
- Adding, removing or renaming a var updates `apps/backend/.env.example` in the
  same PR, with a comment and a sensible placeholder. Platform-injected vars
  (`HOSTNAME`, `GIT_SHA`, …) go in the test's `INFRA_ALLOWLIST` instead.

## Contribuir e comunidade

Contribuições são bem-vindas. Leia [CONTRIBUTING.md](CONTRIBUTING.md) antes de
abrir uma issue ou um pull request, e siga o
[Código de Conduta](CODE_OF_CONDUCT.md) em todos os espaços do projeto.

- **DCO:** assine todo commit com `git commit -s`, certificando o
  [Developer Certificate of Origin 1.1](DCO).
- **Dúvidas e pedidos:** [SUPPORT.md](SUPPORT.md) e
  [GitHub Discussions](https://github.com/guilherme-vasques-ltda/mexerica-power/discussions).
- **Checks de pull request:** o fluxo
  [`.github/workflows/mexerica-pr-checks.yml`](.github/workflows/mexerica-pr-checks.yml)
  roda formatação, DCO, lint, testes de scripts e checks condicionais de backend
  e Desktop; a análise estática de segurança roda em
  [`.github/workflows/mexerica-codeql.yml`](.github/workflows/mexerica-codeql.yml).
- **Marca e arte:** [TRADEMARK.md](TRADEMARK.md) e
  [`brand/LICENCA-DA-ARTE.md`](brand/LICENCA-DA-ARTE.md).

## Segurança

Não abra issue nem pull request público para uma vulnerabilidade. Relate pelo
[relato privado de vulnerabilidades do GitHub](https://github.com/guilherme-vasques-ltda/mexerica-power/security/advisories/new),
conforme [SECURITY.md](SECURITY.md): o relato fica privado entre você e os
mantenedores, e você acompanha a análise na mesma conversa.

## Licença e atribuição

O código deste repositório está sob a
[Apache License 2.0](LICENSE). Atribuições, avisos de terceiros e a identificação
das alterações feitas nesta obra derivada estão em [NOTICE](NOTICE); o
copyright do projeto é de Guilherme Vasques Ltda.

- **Código do repositório:** [Apache-2.0](LICENSE), com as atribuições em
  [NOTICE](NOTICE).
- **`apps/whatsapp-bridge`:** [GPL-3.0-only](apps/whatsapp-bridge/LICENSE);
  programa separado, ligado só por socket Unix local.
- **Gateway OpenAB (`apps/runtime/openab`):**
  [MIT](apps/runtime/openab/LICENSE).
- **Marca, logo, mascote e arte:** [TRADEMARK.md](TRADEMARK.md) e
  [`brand/LICENCA-DA-ARTE.md`](brand/LICENCA-DA-ARTE.md).
