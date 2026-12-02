# Pele Mexerica, parte 3: Mexeriquinhas 3D e catálogo de funções. Plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development
> (recomendado) ou superpowers:executing-plans para executar tarefa por tarefa. Os passos usam
> caixas (`- [ ]`) para acompanhar.

**Objetivo:** o rosto de cada bot passa a ser uma Mexeriquinha 3D cujo quadro acompanha o estado
do bot, escolhida num catálogo de 119 funções em 12 categorias, com busca e tradução em todas as
línguas do app.

**Arquitetura:** um arquivo de catálogo em `packages/mexeriquinhas/` é a origem; um script o
copia para o Desktop e para o servidor e gera os textos traduzíveis, e um teste garante que as
cópias estão iguais. O servidor passa a aceitar os ids das funções no campo de avatar que já
existe. No Desktop, `AgentAvatar` continua sendo o único lugar que desenha o rosto de um bot.

**Stack:** JSON + `node --test` no pacote; Bun, Hono e zod no servidor; React no Desktop;
imagens WebP copiadas de `brand/` pelo plugin da parte 1.

Especificação: `docs/superpowers/specs/2026-12-02-pele-mexerica-desktop-design.md`, Parte 3, e
o anexo `docs/superpowers/specs/2026-12-02-mexeriquinhas-funcoes.md`.
Depende das partes 1 e 2.

---

## Regras que valem para todas as tarefas

- **Nada é removido.** Cor de fundo do avatar, foto enviada, animação ao passar o mouse, selo
  do runtime, tela de trocar personagem, tour: tudo continua. Os 29 SVG do upstream e o código
  que os anima ficam no repositório; só deixam de ser oferecidos para escolha.
- **Contrato:** o servidor guarda no campo `avatar` o id de uma função (`codaba`), `base`, um
  dos 29 nomes antigos, ou a referência de uma imagem enviada. Nada do que já está gravado
  deixa de ser aceito. Nenhum dado é migrado.
- `t()` só aceita literal em inglês (`i18n.test.ts`), e toda chave tem de existir nos 7
  arquivos de `apps/desktop/src/i18n/locales/`, ordenados. Nenhum texto pode conter a palavra
  "agent" (`productWords.test.ts`).
- Siga `apps/desktop/CLAUDE.md` e a seção "Working Guidelines" do `README.md` (inclusive as
  regras de variáveis de ambiente do servidor: não leia `process.env` fora de `src/config`).
- Commits em português, `tipo(escopo): texto`, terminando com:

  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011Vf2s2PJ6SzTCBViFVDmqb
  ```

- Trabalhe só na branch `claude/stoic-carson-h7t2i9`. Não faça push; quem coordena faz.
- A suíte do Desktop já tinha 16 falhas antes deste trabalho. Falha nova é sua.

Verificação:

```bash
(cd apps/desktop && pnpm typecheck && pnpm lint)
```

```bash
(cd apps/desktop && pnpm test) > /tmp/desktop-test.txt 2>&1; echo "pnpm test saiu com $?"; grep "^not ok" /tmp/desktop-test.txt | sed 's/^not ok [0-9]* - //' | sort
```

```bash
(cd apps/backend && bun run typecheck && bun run lint && bun test src/lib/agent && bun run check:api)
```

```bash
bun run test && bun run format:check && bun run check:cycles
```

---

## O catálogo

`packages/mexeriquinhas/src/catalog.json` (já criado por quem coordena, a partir do catálogo
antigo conferido no anexo):

```json
{
  "version": 1,
  "arts": ["amazon", "assistente", "base", "…22 no total"],
  "frames": ["livre-1", "livre-2", "piscar", "trabalhando-1", "trabalhando-2", "precisa-resposta", "dormindo-1", "dormindo-2", "erro"],
  "sizes": [64, 128, 256],
  "categories": [{ "id": "diretoria", "en": "Leadership", "pt": "Diretoria" }],
  "roles": [
    {
      "id": "codaba",
      "name": "Codaba",
      "en": "Developer",
      "pt": "Desenvolvedor",
      "category": "tecnologia",
      "art": "developer",
      "aliases": ["dev", "developer"]
    }
  ],
  "defaults": ["berga", "pomarca", "…21 no total, uma função por arte"],
  "notProfessional": ["calmaca", "abracai"]
}
```

- `roles`: 119 funções. `name` é nome próprio e não se traduz. `en` é a chave de tradução.
  `pt` fica guardado para quando o português entrar no app (MEP-17).
- `defaults`: de onde sai o rosto de um bot sem escolha.
- `notProfessional`: funções que mostram o aviso "Não substitui profissional".

---

## Tarefa 1: pacote do catálogo, cópias e textos

**Arquivos:**

- Criar: `packages/mexeriquinhas/package.json`, `packages/mexeriquinhas/README.md`,
  `packages/mexeriquinhas/src/catalog.test.mjs`
- Criar: `scripts/sync-mexeriquinhas.mjs`
- Gerados pelo script (e versionados): `apps/desktop/src/mexerica/catalog.json`,
  `apps/backend/src/lib/agent/mexeriquinhas.json`,
  `apps/desktop/src/mexerica/catalogText.ts`

- [ ] **Passo 1: testes que falham** em `catalog.test.mjs` (rodam com `bun run test` na raiz,
      que já inclui `packages/*/src/*.test.mjs`):
  - são 119 funções, 12 categorias, 22 artes, 9 quadros;
  - ids únicos, em minúsculas com hífen; nenhum id de função igual a um dos 29 nomes do
    upstream nem a `base`;
  - toda função aponta para uma categoria e uma arte que existem; a arte não é `base`;
  - para cada arte, cada tamanho e cada quadro existe o arquivo
    `brand/assets/mexeriquinhas/<arte>/<tamanho>/<quadro>.webp`;
  - `defaults` tem 21 funções, uma por arte usada, sem repetir arte;
  - nenhum texto `en` se repete entre funções; nenhum contém a palavra "agent";
  - as duas cópias JSON são idênticas à origem, byte a byte;
  - `catalogText.ts` tem uma entrada por função e por categoria, com o texto `en` da origem.
- [ ] **Passo 2: `scripts/sync-mexeriquinhas.mjs`.** Copia o JSON para os dois destinos e gera
      `catalogText.ts` assim (a ordem é a do catálogo):

  ```ts
  // Generated by scripts/sync-mexeriquinhas.mjs from packages/mexeriquinhas/src/catalog.json.
  // Do not edit: change the catalog and run the script.
  import { t } from '../i18n/index.ts'

  /** What each role does, in the app's language. Keyed by role id. */
  export const ROLE_TEXT: Record<string, string> = {
    berga: t('Orchestrator'),
    codaba: t('Developer'),
  }

  /** Category names, in the app's language. Keyed by category id. */
  export const CATEGORY_TEXT: Record<string, string> = {
    diretoria: t('Leadership'),
  }
  ```

  Quando o texto em inglês de uma função já é chave do app com outro sentido, use o sufixo de
  contexto que o app já entende (`t('Calendar|role')`): confira cada texto contra
  `apps/desktop/src/i18n/locales/es.json` e decida caso a caso. O script roda o Prettier nos
  arquivos que escreve. `node scripts/sync-mexeriquinhas.mjs --check` não escreve nada e sai
  com erro se algo estiver diferente.

- [ ] **Passo 3:** `package.json` do pacote no molde de `packages/design-tokens/package.json`
      e um `README.md` curto: o que é o catálogo, como mudar uma função, qual comando rodar.
- [ ] **Passo 4:** rodar o script, ver os testes passarem, commit
      `feat(mexeriquinhas): catalogo de 119 funcoes com copias para Desktop e servidor`.

## Tarefa 2: servidor

**Arquivos:**

- Criar: `apps/backend/src/lib/agent/mexeriquinhas.ts`,
  `apps/backend/src/lib/agent/mexeriquinhas.test.ts`
- Modificar: `apps/backend/src/lib/agent/bot-avatars.ts`,
  `apps/backend/src/lib/agent/tools-sessions.ts`,
  `apps/backend/src/routes/agent/routes-conversations-avatar.ts` e os outros lugares que usam
  `BOT_AVATARS` ou `derivedAvatar` (`meetings.ts`, `notification-identity.ts`, `bots.ts`)

- [ ] **Passo 1: testes que falham** (`bun test`):
  - `MEXERIQUINHA_IDS` tem 119 ids mais `base`;
  - `derivedAvatar(id)` devolve sempre uma das 21 funções de `defaults`, a mesma para o mesmo
    id, e espalha: em 2.000 ids aleatórios aparecem as 21;
  - a rota de trocar avatar aceita `codaba`, aceita `base`, continua aceitando `07-ada` e
    recusa `nao-existe`;
  - o esquema das ferramentas `create_bot` e `update_self` oferece as 119 funções e a
    descrição do campo lista cada id com a função em inglês.
- [ ] **Passo 2:** `mexeriquinhas.ts` lê o JSON copiado e exporta `MEXERIQUINHA_IDS`,
      `MEXERIQUINHA_DEFAULTS` e `mexeriquinhaRole(id)`. Em `bot-avatars.ts`, a lista do
      upstream fica **intacta e na mesma ordem**; o tipo e a validação passam a aceitar a união
      das duas listas; `derivedAvatar` passa a escolher em `MEXERIQUINHA_DEFAULTS` com o mesmo
      hash FNV-1a (`hash % 21`). Atualize o comentário "Keep in step with…" para apontar o
      catálogo.
- [ ] **Passo 3:** nas ferramentas, o campo `avatar` usa só os ids das Mexeriquinhas e a
      descrição vira, por exemplo, "Its face, by role. One of: codaba (Developer), contamora
      (Accounting), …; one is picked otherwise." Gere a lista a partir do catálogo.
- [ ] **Passo 4:** confira `meetings.ts`, `notification-identity.ts` e qualquer outro uso para
      que um id novo não seja tratado como desconhecido. Onde o servidor monta endereço de
      imagem de avatar para notificação, use o quadro `livre-1` de 128 px se houver esse
      caminho; se o servidor só repassa o nome, nada muda.
- [ ] **Passo 5:** `bun run check:api`; se o esquema mudou, `bun run generate:api` e inclua o
      gerado. Verificação do servidor e commit
      `feat(backend): avatar de bot aceita as funcoes das Mexeriquinhas`.

## Tarefa 3: Desktop, regras puras

**Arquivos:**

- Criar: `apps/desktop/src/mexerica/mexeriquinhas.ts`,
  `apps/desktop/src/mexerica/mexeriquinhas.test.ts`,
  `apps/desktop/src/mexerica/mexeriquinhaState.ts`,
  `apps/desktop/src/mexerica/mexeriquinhaState.test.ts`,
  `apps/desktop/src/mexerica/mexeriquinhaSearch.ts`,
  `apps/desktop/src/mexerica/mexeriquinhaSearch.test.ts`
- Modificar: `apps/desktop/src/lib/botAvatars.ts`, `apps/desktop/src/lib/botAvatars.test.ts`

Interfaces (os nomes abaixo são os que as tarefas 4 e 5 usam):

```ts
// mexeriquinhas.ts
export type MexeriquinhaFrame =
  | 'livre-1' | 'livre-2' | 'piscar' | 'trabalhando-1' | 'trabalhando-2'
  | 'precisa-resposta' | 'dormindo-1' | 'dormindo-2' | 'erro'
export type MexeriquinhaRole = {
  id: string; name: string; en: string; pt: string
  category: string; art: string; aliases?: readonly string[]
}
export const MEXERIQUINHA_ROLES: readonly MexeriquinhaRole[]
export const MEXERIQUINHA_CATEGORIES: readonly { id: string; en: string; pt: string }[]
/** The role a stored avatar names, if it is one. */
export function mexeriquinhaRole(picked?: string | null): MexeriquinhaRole | undefined
/** The art set a Bot shows: its picked role's, `base`, or the one its id selects. */
export function mexeriquinhaArt(agentId: string, picked?: string | null): string
/** The file for one frame, at the smallest size that stays sharp in a `box`-px square at 2x. */
export function mexeriquinhaUrl(art: string, frame: MexeriquinhaFrame, box: number): string
export function mexeriquinhaNeedsNotice(roleId: string): boolean

// mexeriquinhaState.ts
export type MexeriquinhaState = 'erro' | 'precisa-resposta' | 'trabalhando' | 'dormindo' | 'livre'
/** Priority: failed, waiting on the person, working, dormant, free. */
export function mexeriquinhaState(snapshot: RuntimeExecution | undefined): MexeriquinhaState
/** The frames a state cycles through and how long each one shows, in ms. */
export function stateFrames(state: MexeriquinhaState): readonly { frame: MexeriquinhaFrame; ms: number }[]

// mexeriquinhaSearch.ts
/** Roles matching `query` by name, role text, category text or alias; all of them for ''. */
export function searchRoles(
  query: string,
  text: { role: Record<string, string>; category: Record<string, string> },
): readonly MexeriquinhaRole[]
```

- [ ] **Passo 1: testes que falham.**
  - `mexeriquinhaArt('qualquer', 'codaba') === 'developer'`; com `'base'` devolve `'base'`;
    com `'07-ada'`, com `undefined` e com um nome desconhecido devolve a arte da função que o
    id escolhe em `defaults`, a mesma que o servidor escolhe para o mesmo id (compare com um
    vetor fixo de 5 ids calculado com o hash FNV-1a).
  - `mexeriquinhaUrl('developer', 'livre-1', 28)` termina em
    `/mexerica/mexeriquinhas/developer/64/livre-1.webp`; com caixa 36 usa `128`; com 96 usa
    `256`.
  - Estado: `phase: 'failed'` dá `erro` mesmo com `state: 'active'`; pedido pendente
    (`requestPending` ou `requests` não vazio) dá `precisa-resposta`; `state: 'active'` dá
    `trabalhando`; `dormant` e `disconnected` dão `dormindo`; `idle`, `undefined` e o resto dão
    `livre`.
  - `stateFrames('trabalhando')` alterna `trabalhando-1` e `trabalhando-2` (cerca de 450 ms
    cada); `dormindo` alterna devagar (cerca de 1.600 ms); `livre` passa a maior parte em
    `livre-1`, com `piscar` curto (cerca de 160 ms) a cada 4 s ou mais; `erro` e
    `precisa-resposta` têm um quadro só.
  - Busca: `''` devolve as 119 na ordem do catálogo; `'dev'` acha Codaba pelo apelido;
    `'contabil'` acha Contamora quando o texto da função é "Contabilidade"; `'financas'` acha
    as funções da categoria "Finanças" mesmo sem acento; maiúsculas não importam; texto sem
    resultado devolve lista vazia.
- [ ] **Passo 2:** implementar. O hash é o mesmo FNV-1a de `derivedBotAvatar` em
      `lib/botAvatars.ts`. A busca normaliza com `normalize('NFD')` e remove os diacríticos.
- [ ] **Passo 3: `lib/botAvatars.ts`.** A lista `BOT_AVATARS` e as funções de hoje ficam (os
      testes de paridade com iOS e Android usam). Acrescente o que a tela de escolha e o
      `AgentAvatar` precisam para saber se um nome guardado é uma Mexeriquinha. Não mude o que
      `derivedBotAvatar` devolve.
- [ ] **Passo 4:** verificação e commit `feat(desktop): regras das Mexeriquinhas (arte, estado e busca)`.

## Tarefa 4: Desktop, desenho do rosto

**Arquivos:**

- Criar: `apps/desktop/src/mexerica/MexeriquinhaImage.tsx`,
  `apps/desktop/src/mexerica/MexeriquinhaImage.test.tsx`
- Modificar: `apps/desktop/src/components/agent/AgentAvatar.tsx`,
  `apps/desktop/src/components/agent/AgentAvatar.test.tsx`,
  `apps/desktop/src/components/channels/ChannelTyping.tsx`

Comportamento:

- `MexeriquinhaImage({ art, state, animate, blinkOnHover, size, className, style })` desenha um
  `<img>` com o quadro atual. Com `animate`, percorre `stateFrames(state)`; sem, mostra o
  primeiro quadro. Com `blinkOnHover` e parado em `livre`, passar o mouse mostra `piscar` uma
  vez. Com "reduzir movimento" ligado (`useReducedMotion`), nunca troca de quadro. Os quadros
  do ciclo são pré-carregados para a troca não piscar em branco. Um temporizador por imagem
  animada, limpo ao desmontar; janela oculta não anima (`document.hidden`).
- `AgentAvatar`: quando o rosto não é foto enviada, desenha `MexeriquinhaImage` com
  `mexeriquinhaArt(agentId, picked)`. O estado vem de `useAgentRuntimeStates().get(agentId)`.
  - Lista de bots (`animated` verdadeiro) e `looping`: anima.
  - Outros lugares: parado, no primeiro quadro do estado; ao lado de mensagem já enviada, usa
    `livre-1` (acrescente uma prop `still`, padrão `false`, e passe-a nas linhas de mensagem).
  - Disco atrás: sem cor escolhida (`none` ou vazio), **não** há disco. Com cor escolhida, o
    disco de hoje aparece com a cor.
  - O selo do runtime e o caso "sem rosto, só o ícone do runtime" (`face={false}`) não mudam.
- `ChannelTyping.tsx`: o avatar da linha "está pensando" recebe `looping`, para alternar os
  quadros de "trabalhando" enquanto os três pontinhos aparecem.
- `BotAvatarImage` e `lib/botAvatarMotion.ts` não são apagados.

- [ ] **Passo 1: testes que falham** (`bun test`): rosto com `codaba` desenha imagem cujo
      endereço contém `/developer/`; rosto sem cor não tem o elemento `data-avatar-background`
      e com cor `peach` tem; foto enviada continua desenhando a foto; `face={false}` continua
      desenhando só o ícone do runtime; com reduzir movimento o endereço não muda depois de
      avançar o relógio; estado `failed` desenha `erro`.
- [ ] **Passo 2:** implementar `MexeriquinhaImage` e ligar em `AgentAvatar`.
- [ ] **Passo 3:** `ChannelTyping` e a prop `still` nas linhas de mensagem.
- [ ] **Passo 4:** rodar todos os `*.test.tsx` de `src/components/agent/` e
      `src/components/channels/`; ajustar os que esperavam o SVG antigo sem afrouxar o que
      garantem. Verificação e commit `feat(desktop): Mexeriquinha 3D como rosto do bot, com quadro pelo estado`.

## Tarefa 5: Desktop, tela de escolha, tour e traduções

**Arquivos:**

- Criar: `apps/desktop/src/mexerica/MexeriquinhaPicker.tsx`,
  `apps/desktop/src/mexerica/MexeriquinhaPicker.test.tsx`
- Modificar: `apps/desktop/src/components/agent/ChangeBotAvatarDialog.tsx`,
  `AgentAvatarGrid.tsx`, `BotIdentityFields.tsx`, `AvatarBackgroundPicker.tsx` (só se preciso),
  `apps/desktop/src/views/onboarding/tour/faces.ts`, `BotParts.tsx`, `AppDemoPage.tsx`,
  `NotificationsPage.tsx`, e os 8 arquivos de `apps/desktop/src/i18n/locales/`

Tela de escolha (`MexeriquinhaPicker`), usada em todo lugar que hoje mostra a grade de
personagens:

- Campo de busca no topo (`aria-label` "Search roles"), com foco ao abrir.
- Sem busca: as 12 categorias na ordem do catálogo, cada uma com título e suas funções. Cada
  função é um botão com o desenho parado (`livre-1`), o nome e a função (`ROLE_TEXT[id]`). A
  primeira opção, antes das categorias, é a Mexeriquinha `base` com o texto "No role".
- Com busca: uma lista só, com o resultado de `searchRoles`; sem resultado, o texto
  "No role matches “{query}”".
- A função escolhida fica marcada (`aria-pressed`). Teclado: Tab e setas percorrem, Enter
  escolhe.
- Psicóloga e Terapeuta mostram, abaixo da função, "Does not replace a professional".
- A lista rola dentro do diálogo; o diálogo não cresce além da janela.
- O que a tela de hoje tem além da grade continua: escolher a cor de fundo, enviar foto,
  remover foto. Escolher grava pelo mesmo caminho de hoje
  (`PATCH /conversations/:id/avatar` via a função de API que o diálogo já usa).

Tour de boas-vindas: os rostos de exemplo passam a ser Mexeriquinhas (use funções de `defaults`),
com os mesmos nomes e textos de hoje.

Traduções: os 119 textos de função, os 12 de categoria e os textos novos de tela, nas 8 línguas
(`es`, `id`, `ja`, `ko`, `pt-BR`, `th`, `zh-CN`, `zh-TW`).

- Traduza a **função**, no registro em que um app de trabalho nomeia um cargo naquela língua.
- Nomes de produto e siglas ficam como estão: Amazon, Mercado Livre, Shopee, eBay, Meta Ads,
  Google Ads, Instagram, TikTok, YouTube, X (Twitter), Telegram, LinkedIn, WhatsApp, Discord,
  Figma, Blender, Photoshop, Canva, Wall Street, CEO, COO, CFO, CMO, CIO, SEO, AEO, QA, SDR,
  GTD, GTM, B3, LGPD, HR quando a língua usa a sigla.
- Mantenha os marcadores `{…}` iguais aos da chave.
- Depois de editar, `node scripts/sort-locales.mjs` (em `apps/desktop`).

- [ ] **Passo 1: testes que falham** (`MexeriquinhaPicker.test.tsx`): sem busca aparecem 12
      títulos de categoria e 120 botões de escolha (119 funções e "No role"); digitar "dev"
      deixa Codaba; digitar "zzzz" mostra a mensagem de vazio; clicar numa função chama
      `onPick('codaba')`; a função atual tem `aria-pressed="true"`; Calmaçã mostra o aviso.
- [ ] **Passo 2:** implementar o seletor e trocar a grade antiga por ele nos diálogos e
      formulários. `AgentAvatarGrid` continua existindo para quem ainda o importar.
- [ ] **Passo 3:** tour.
- [ ] **Passo 4:** traduções nas 8 línguas e ordenação. Rode
      `node --experimental-strip-types --test src/i18n/*.test.ts` até passar.
- [ ] **Passo 5:** suíte inteira do Desktop comparada com as 16 falhas conhecidas; todos os
      comandos de verificação do topo. Commit
      `feat(desktop): escolha de Mexeriquinha por funcao, com categorias, busca e traducoes`.

## Tarefa 6: fechamento

- [ ] **Passo 1:** `node scripts/sync-mexeriquinhas.mjs --check` passa.
- [ ] **Passo 2:** procurar usos que sobraram do desenho antigo fora dos arquivos mantidos de
      propósito:

  ```bash
  cd apps/desktop && grep -rn "bot-avatars/\|BotAvatarImage\|botAvatarUrl" src --include=*.tsx --include=*.ts | grep -v "\.test\."
  ```

  Cada resultado tem de ser um dos arquivos mantidos (`BotAvatarImage.tsx`, `botAvatars.ts`,
  `botAvatarMotion.ts`) ou ser trocado pela Mexeriquinha.

- [ ] **Passo 3:** inventário do que continua: cor de fundo, foto enviada, piscar ao passar o
      mouse, selo do runtime, tela de trocar personagem, tour, escolha pelo próprio bot. Para
      cada um, o arquivo e a linha onde mora.
- [ ] **Passo 4:** verificação completa (Desktop, servidor, raiz) e commit do que restar.
