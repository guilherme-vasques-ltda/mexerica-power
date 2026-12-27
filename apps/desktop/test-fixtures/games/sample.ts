import creation from '../../electron/mexerica/bot-packages/packages/mexerica-games/skills/criacao/SKILL.md?raw'
import { games } from '../../src/mexerica/games/examples'

import type { AgentPersistedMessage } from '../../src/api/agent-types'
import type { UserInfo } from '../../src/types'

export const teamId = 'games-team'
export const channelId = `games-channel-local`
export const user: UserInfo = { id: 'local-user', name: 'Lia', username: 'lia', email: '' }
const params = new URLSearchParams(location.search)
const owned = params.get('owner') !== '0'
const installed = params.get('installed') !== '0'
const botId = 'games-bot'
const title = 'Mexerica Games'
const packageId = 'mexerica-games'
const version = '1.1.0'
const card = { botId, packageId, version, name: title }
const post = (id: string, bot: boolean, text: string, sentAt: string): AgentPersistedMessage => ({
  // The channel persists every post as a user message. Metadata identifies its author.
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
  createdAt: sentAt,
  metadata: {
    version: 1,
    sentAt,
    ...(bot
      ? {
          source: 'agent.thread',
          sourceSessionId: botId,
          sender: { type: 'agent', id: botId, displayName: title },
        }
      : {
          source: 'nuphos',
          sender: { type: 'user', id: user.id, displayName: user.name },
        }),
  },
})
const demo = params.get('demo') === '1'
const first = demo
  ? '/demo'
  : 'Um jogo de mergulho com duas fases. Quero explorar o recife e depois levar as gemas de volta.'
const proposal = (message: string, value: unknown) =>
  [message, '', '```mexerica-games', JSON.stringify(value), '```'].join('\n')
const answer = params.has('invalid')
  ? proposal('Jogo de teste.', { ...games[0], levels: [] })
  : demo
    ? proposal(
        'Lia precisa reativar o farol. Arraste a lancha até a primeira chave e leve-a à base da esquerda.',
        JSON.parse(creation.split('```mexerica-games')[1].split('```')[0]),
      )
    : proposal(
        'Maré de Vidro começa com uma corrente para cima. Arraste ou use as setas para buscar cinco gemas. Na segunda fase, volte ao centro a cada entrega.',
        games[0],
      )
const createdAt = new Date(Date.now() - 120000).toISOString()
const messages = [
  post('brief', false, first, createdAt),
  post('reply', true, answer, new Date(Date.now() - 60000).toISOString()),
]

function channel() {
  return {
    sessionId: channelId,
    title,
    kind: 'channel',
    isOwner: owned,
    readOnly: params.get('readonly') === '1',
    createdAt,
    faces: [{ id: botId, name: title, agent: {} }],
    firstMessage: first,
    messageCount: messages.length,
    lastActiveAt: messages.at(-1)?.createdAt,
    transcriptUpdatedAt: messages.at(-1)?.createdAt,
    messages: [...messages],
  }
}
const runtime = {
  id: 'simulator',
  provider: 'opencode',
  label: 'Teste local',
  kind: 'local',
  status: 'active',
  createdAt,
  local: {
    ownerUserId: user.id,
    deviceId: 'simulator',
    deviceLabel: 'Teste local',
    online: true,
    signedIn: true,
  },
}
const bot = {
  agentRuntime: runtime.provider,
  runtimeId: runtime.id,
  runtimeLabel: runtime.label,
  sessionId: botId,
  title,
  isOwner: owned,
  ownerId: owned ? user.id : 'other',
  createdAt,
  lastActiveAt: createdAt,
  messageCount: 0,
  firstMessage: '',
}

function reply(text: string) {
  if (text.startsWith('/criticar')) return 'Recebi o resultado do teste nesta simulação.'
  const seconds = Number(/(\d{1,3}) segundos/u.exec(text)?.[1])

  return seconds
    ? proposal('Mudei só o tempo da primeira fase.', { level: 1, changes: { seconds } })
    : answer
}
const mock = {
  atlasListRuntimeInstances: async () => [runtime],
  atlasListRuntimeQuotas: async () => [],
  agentGetSessionConfig: async () => ({
    status: 'ready',
    options: [
      {
        id: 'model',
        name: 'Modelo',
        kind: 'model',
        currentValue: 'simulator',
        options: [{ value: 'simulator', name: 'Simulação local' }],
      },
    ],
  }),
  agentListConversations: async () => ({ conversations: [channel(), bot] }),
  agentListChannelAgents: async () => ({ agents: [bot] }),
  agentGetConversation: async (id: string) => (id === botId ? { ...bot, messages: [] } : channel()),
  agentPostChannelMessage: async (_channel: string, _team: string, text: string, id: string) => {
    messages.push(post(id, false, text, new Date().toISOString()))
    messages.push(post(crypto.randomUUID(), true, reply(text), new Date().toISOString()))

    return { id }
  },
  agentListTriggers: async () => [],
  agentGetBotChatPlan: async () => ({ plan: null }),
  agentGetAutoModeBypass: async () => ({ bypass: false }),
  mexericaBotPackages: async () => [{ id: packageId, name: title, version }],
  mexericaBotPackagesRequest: async (_method: string, path: string) => {
    if (path.endsWith('/capabilities')) return { ok: true, body: { botPackages: { version: 1 } } }
    if (path.endsWith('/installed')) return { ok: true, body: { bots: installed ? [card] : [] } }
    if (installed && path.endsWith(`/bots/${botId}`))
      return {
        ok: true,
        body: {
          ...card,
          revision: 1,
          commands: [{ key: 'ajustar', description: 'Ajustar uma regra' }],
        },
      }

    return { ok: false, status: 404 }
  },
  getZoomFactor: () => 1,
}
const pending = () => new Promise<never>(() => {})
const subscribe = () => () => {}

export const api = new Proxy(mock, {
  get(target, key) {
    if (Object.hasOwn(target, key)) return Reflect.get(target, key)

    return String(key).startsWith('on') ? subscribe : pending
  },
})
