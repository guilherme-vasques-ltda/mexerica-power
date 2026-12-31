// The Bot editor with made-up data, from a chat and from Settings, for screenshots:
// vite --config vite.bot-editor-preview.config.mjs; ?theme=dark, ?lang=en, ?style=classic,
// ?bot=lia|tuco|rui (the chat; Rui is a teammate's), ?open=<a Settings key, like bots.list>,
// ?versions=none|old|keep|many (no earlier text; a server without them; one that deletes none; 50, where v5 does not load).
import '@fontsource-variable/nunito'

import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)

const now = '2026-12-20T12:00:00Z'
const bot = (sessionId: string, title: string, avatar: string, extra: object) => ({
  sessionId,
  title,
  avatar,
  avatarBackground: 'sky',
  agentRuntime: 'claude-code',
  runtimeId: 'r1',
  runtimeLabel: 'Computador de exemplo',
  isOwner: true,
  firstMessage: '',
  messageCount: 0,
  createdAt: now,
  lastActiveAt: now,
  ...extra,
})
let bots = [
  bot('lia', 'Lia', 'pitchaya', {
    instructions: 'Você cuida dos pedidos da Padaria Sol.\nResponda com carinho e frases curtas.',
  }),
  bot('tuco', 'Tuco', 'cartangerina', {
    avatarBackground: 'mint',
    instructions: 'Você organiza a agenda da Padaria Sol.',
  }),
  bot('rui', 'Rui', 'baiacu', { isOwner: false }),
]
const pack = (id: string, name: string, description: string, state: string) => ({
  id: `mcp:${id}`,
  kind: 'mcp',
  name,
  description,
  state,
})
const note = (id: string, kind: string, text: string) => ({
  id,
  kind,
  text,
  version: 1,
  authorId: 'u1',
  origin: 'human',
  createdAt: now,
  updatedAt: now,
  expiresAt: null,
  forgottenAt: null,
  canManage: true,
})
const notes: Record<string, unknown[]> = {
  lia: [note('n1', 'decision', 'Entregas só de terça a sábado.')],
  tuco: [note('n2', 'note', 'Reunião da equipe toda segunda às 9h.')],
}
const edit = (id: string, change: object) => {
  bots = bots.map((row) => (row.sessionId === id ? { ...row, ...change } : row))
}
// Earlier instructions of each Bot, newest first; saving and restoring add one, as the server does.
const versions: Record<
  string,
  { revision: number; source: string; createdAt?: string; instructions: string }[]
> = {
  lia: [
    {
      revision: 3,
      source: 'person',
      createdAt: '2026-12-20T12:00:00Z',
      instructions: 'Você cuida dos pedidos da Padaria Sol.\nResponda com carinho e frases curtas.',
    },
    {
      revision: 2,
      source: 'card',
      createdAt: '2026-12-18T12:30:00Z',
      instructions: 'Você cuida dos pedidos da Padaria Sol.\nConfirme o endereço antes de fechar.',
    },
    {
      revision: 1,
      source: 'earlier',
      instructions: 'Você cuida dos pedidos.',
    },
  ],
}

if (params.get('versions') === 'many')
  versions.lia = Array.from({ length: 50 }, (_, index) => ({
    revision: 50 - index,
    source: 'person',
    createdAt: '2026-12-20T12:00:00Z',
    instructions: Array.from({ length: 30 }, (_line, at) =>
      at % 7 === index % 7 ? `Regra ${at + 1}, versão ${50 - index}.` : `Regra ${at + 1}.`,
    ).join('\n'),
  }))
const keep = (id: string, instructions: string, source: string) => {
  const held = versions[id] ?? []
  const revision = (held[0]?.revision ?? 0) + 1

  versions[id] = [{ revision, source, createdAt: new Date().toISOString(), instructions }, ...held]
  edit(id, { instructions })

  return { instructions, revision }
}
let teammatesMcp = false
const credentials = {
  personalCredentials: [],
  integrations: [],
  clusters: [],
  vaultItems: [],
  mcpServers: [],
}

type VersionRef = { sessionId: string; revision: number }

const known: Record<string, (...args: never[]) => unknown> = {
  agentListConversations: () => ({ conversations: bots, nextCursor: null }),
  agentGetConversation: (id: string) => bots.find((row) => row.sessionId === id),
  agentGetCredentialOptions: () => credentials,
  agentGetAutoModeBypass: () => ({ bypass: false }),
  agentListBotGuestChats: () => ({ chats: [] }),
  agentGetTeamDirectory: () => ({
    members: [
      {
        id: 'u1',
        name: 'Ana Souza',
        bots: [{ sessionId: 'lia', title: 'Lia', public: false, teammatesMcp }],
      },
    ],
  }),
  agentSetTeammatesMcp: (_id: string, _team: string, allowed: boolean) => {
    teammatesMcp = allowed

    return { teammatesMcp }
  },
  mexericaPublicBotsAvailable: () => true,
  agentRenameConversation: (id: string, title: string) => {
    edit(id, { title })

    return { title }
  },
  agentSetBotInstructions: (id: string, instructions: string) => {
    keep(id, instructions, 'person')

    return { instructions }
  },
  mexericaInstructionVersionsOffered: () => params.get('versions') !== 'old',
  mexericaInstructionVersions: ({ sessionId }: { sessionId: string }) =>
    params.get('versions') === 'none' ? [] : (versions[sessionId] ?? []),
  mexericaInstructionVersion: ({ sessionId, revision }: VersionRef) => {
    if (params.get('versions') === 'many' && revision === 5) throw new Error('offline')

    return versions[sessionId]?.find((version) => version.revision === revision)
  },
  mexericaInstructionVersionDeleteOffered: () => params.get('versions') !== 'keep',
  mexericaDeleteInstructionVersion: ({ sessionId, revision }: VersionRef) => {
    versions[sessionId] = (versions[sessionId] ?? []).filter((row) => row.revision !== revision)
  },
  mexericaRestoreInstructions: ({ sessionId, revision }: VersionRef) =>
    keep(
      sessionId,
      versions[sessionId]?.find((version) => version.revision === revision)?.instructions ?? '',
      'restore',
    ),
  agentSetConversationAvatar: (id: string, avatar: string, _team: string, background: string) =>
    edit(id, { avatar, avatarBackground: background }),
  mexericaBotPacksRequest: (_method: string, path: string) =>
    path.endsWith('/capabilities')
      ? { ok: true, body: { botPacks: { version: 1 } } }
      : {
          ok: true,
          body: {
            packs: [
              pack('a', 'pedidos', 'Pedidos da loja', 'always'),
              pack('b', 'estoque', 'Consulta de estoque', 'catalog'),
            ],
            otherPacks: [],
          },
        },
  mexericaBotPackages: () => [{ id: 'atendente', version: '1.1.0', name: 'Atendente da loja' }],
  mexericaBotPackagesRequest: (_method: string, path: string) =>
    path.endsWith('/capabilities')
      ? { ok: true, body: { botPackages: { version: 1 } } }
      : path.endsWith('/installed')
        ? { ok: true, body: { bots: [{ botId: 'lia', packageId: 'atendente', version: '1.0.0' }] } }
        : path.endsWith('/bots/lia')
          ? {
              ok: true,
              body: {
                packageId: 'atendente',
                version: '1.0.0',
                revision: 1,
                requirements: [],
                commands: [{ key: 'pedido', description: 'Monta um pedido novo', needs: [] }],
                memories: [{ id: 'm1', text: 'Conferir o endereço antes de fechar.' }],
              },
            }
          : { ok: false, status: 404 },
  atlasListRuntimeInstances: () => [
    {
      id: 'r1',
      provider: 'claude-code',
      label: 'Computador de exemplo',
      status: 'active',
      kind: 'managed',
      createdAt: now,
    },
  ],
  atlasGetRuntimeInstanceStatus: () => ({}),
  agentListTriggers: (_team: string, id: string) => [
    {
      id: 't1',
      userId: 'u1',
      name: id === 'lia' ? 'Resumo dos pedidos' : 'Agenda do dia',
      triggerType: 'cron',
      cronExpression: '0 9 * * 1-5',
      timeZone: 'America/Sao_Paulo',
      targetSessionId: id,
      messageTemplate: 'Faça o resumo',
      enabled: true,
      canManage: true,
    },
  ],
  mexericaComponents: () => [{ id: 'whatsapp-bridge', installed: '1.0.0' }],
  mexericaWhatsappCapabilities: () => ({ version: 1, contacts: null }),
  mexericaWhatsapp: (_team: string, _bot: string, op: { kind: string }) =>
    op.kind === 'number' ? { state: 'connected', maskedNumber: '+55 •• ••••-••50' } : null,
  mexericaBotToolsOffer: () => ({ translation: true }),
  mexericaBotTools: () => ({ transcription: true, translation: false }),
  mexericaBotInitiative: () => ({
    supported: true,
    available: true,
    deletionPending: false,
    enabled: false,
    quietStart: 1320,
    quietEnd: 480,
    timeZone: null,
    turnedOffAt: null,
    limits: { perBot: 4, perPerson: 6, asksPerBot: 4, ignored: 3 },
    decisions: [],
  }),
  mexericaReservedOffer: () => true,
  mexericaReservedRead: () => false,
  mexericaResearch: (op: { kind: string }) =>
    op.kind === 'offer'
      ? { research: { services: ['exa'], callsPerTurn: 10, callsPerDay: 50 } }
      : {
          active: 'exa',
          keys: [{ provider: 'exa', last4: 'k9q2', status: 'ok', checkedAt: now }],
          bots: { exa: ['lia'] },
        },
  memoryCenter: (_team: string, cmd: { op: string; sessionId?: string; state?: string }) =>
    cmd.op === 'targets'
      ? {
          targets: bots
            .filter((row) => row.isOwner)
            .map(({ sessionId, title }) => ({ scope: 'bot', sessionId, title, canWrite: true })),
        }
      : { items: cmd.state === 'active' ? (notes[cmd.sessionId ?? ''] ?? []) : [] },
}
const lists = /^(agentList|atlasList|list)/

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, name: string) => {
      if (name === 'apiUrlSync') return () => 'https://exemplo.test'
      if (name.startsWith('on')) return () => () => {}

      return async (...args: never[]) => target[name]?.(...args) ?? (lists.test(name) ? [] : null)
    },
  }),
})

const { Chat } = await import('./Chat')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { queryClient } = await import('../../src/lib/query/client')
const { receiveAgentAvatars } = await import('../../src/lib/agentAvatarChoices')
const { rememberAgentCommands } = await import('../../src/components/agent/panel/slashUsage')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (params.get('style') === 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
receiveAgentAvatars(bots, Date.now())
rememberAgentCommands('r1', [
  { name: 'resumo', description: 'Resume a conversa até aqui' },
  { name: 'revisar', description: 'Confere o último pedido' },
])
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <ToastProvider>
        <Chat first={params.get('bot') ?? 'lia'} open={params.get('open')} />
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>,
)
