import { sambaConversation } from './samba'
import { bookConversation } from './book'
import { launchConversation } from './launch'
import { project } from './project'
import { parseProduction, productionRequest } from '../../src/mexerica/motion/production'
import cutSkill from '../../electron/mexerica/bot-packages/packages/mexerica-motion/skills/corte/SKILL.md?raw'

import type { AgentPersistedMessage } from '../../src/api/agent-types'
import type { UserInfo } from '../../src/types'

export const teamId = 'motion-team'
const samba = new URLSearchParams(location.search).has('samba') ? sambaConversation() : undefined
const mode = samba ? 'samba' : (project?.plan.estilo ?? 'simple')

export const channelId = `motion-channel-${mode}`
export const user: UserInfo = { id: 'local-user', name: 'Lia', username: 'lia', email: '' }
const params = new URLSearchParams(location.search)
const owned = params.get('owner') !== '0'
const installed = params.get('installed') !== '0'
const botId = 'motion-bot'
const title = 'Mexerica Motion'
const packageId = 'mexerica-motion'
const version = '1.8.0'
const launch = project?.plan.estilo === 'lancamento' ? launchConversation(project.plan) : undefined
const book = project?.plan.estilo === 'encaixe' ? bookConversation(project) : undefined
const card = { botId, packageId, version, name: title }
const plan = {
  marca: 'GOMO',
  titulo: 'O sol cabe numa lata.',
  destaque: 'Tangerina com gás.',
  final: 'Abra o verão.',
  versao: 'A',
  segundos: 8,
}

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
const proposal = (message: string) =>
  [message, '', '```mexerica-motion', JSON.stringify(plan), '```'].join('\n')
const first =
  samba?.first ??
  book?.first ??
  launch?.first ??
  (project
    ? 'Faltam vinte minutos para o show. Como mostrar que uma mensagem no Mexerica corrige o cartaz e o post? Quero um filme de 20 segundos.'
    : 'Quero um Reel de 8 segundos pra lançar a GOMO de tangerina. Clima de verão, sem locução.')
const production = (message: string, data: unknown) =>
  [message, '', '```mexerica-producao', JSON.stringify(data), '```'].join('\n')
const answer =
  samba?.answer ??
  book?.answer ??
  launch?.answer ??
  (project
    ? production(
        'Eu abriria na mesa de luz, às 21h40. O palco mudou de 02 para 05. Um pedido corrige o cartaz e depois o post. O 05 reaparece no palco quando o show começa.\n\nO corte usa os clipes e as quatro pistas já disponíveis. Você pode rever as cenas ou pedir outra frase para o final.',
        project.plan,
      )
    : proposal(
        'Eu abriria com a lata. Dá para reconhecer a GOMO no primeiro segundo, mesmo sem som. Na opção B, a fruta aparece primeiro. Qual você prefere?',
      ))
// ?pedido adds a request to edit a scene of a general project, as the studio writes it.
const cutBlock = /```mexerica-producao\n([\s\S]+?)\n```/.exec(cutSkill)?.[1] ?? '{}'
const cut = params.has('pedido') ? parseProduction(JSON.parse(cutBlock)) : undefined
const createdAt = new Date(Date.now() - 120000).toISOString()
const messages = [
  post('brief', false, first, createdAt),
  post('reply', true, answer, new Date(Date.now() - 60000).toISOString()),
  ...(cut
    ? [
        post(
          'request',
          false,
          productionRequest('editar', cut, cut.cenas.at(-1)?.id ?? ''),
          new Date().toISOString(),
        ),
      ]
    : []),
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
  if (samba) return samba.reply(text)
  if (book) return book.reply(text)
  if (launch) return launch.reply(text)
  const line = text.trim().split('\n').at(-1)?.trim() ?? ''
  const final = /^(?:\/editar +)?final *:([^`]{1,46})$/iu.exec(line)?.[1].trim()

  if (project) {
    if (final) {
      let base = project.plan

      try {
        const src = text.split('\n')[0].replace(/^\/editar\s+/u, '')

        if (src.startsWith('{')) base = JSON.parse(src).projeto ?? base
      } catch {
        /* A plain text edit uses the sample. */
      }

      return production('Mudei só a assinatura.', {
        ...base,
        cenas: base.cenas.map((s) => (s.id === 'assinatura' ? { ...s, texto: final } : s)),
      })
    }
    if (text.startsWith('/producao')) return answer

    return 'Simulação local. Para mudar a última cena, envie “Final: Seu time no Mexerica”.'
  }
  if (final && final.length <= 45) {
    plan.final = final

    return proposal('Mudei só a frase de encerramento. Confira a terceira cena.')
  }
  if (text.startsWith('/editar')) {
    const end = /"final"\s*:\s*"([^"`\\]{1,45})"/u.exec(text)?.[1].trim()

    if (end) plan.final = end
    if (/"versao"\s*:\s*"B"/u.test(text)) plan.versao = 'B'

    return proposal('Aqui está a revisão do roteiro para comparar no estúdio.')
  }

  return 'Este teste roda localmente. Para mudar a última cena, envie “Final: Dá um gole.”'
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
          commands: [
            { key: 'editar', description: 'Ajustar as cenas do vídeo' },
            ...(launch
              ? [{ key: 'lancamento', description: 'Criar um filme de lançamento do Mexerica' }]
              : []),
          ],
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
