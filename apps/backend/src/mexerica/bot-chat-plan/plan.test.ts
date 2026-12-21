// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { botChatPlan } from './plan'

import type { BotChatPlanSource } from './plan'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { PlanEntry } from '@/lib/claude-code-preview/plan-update'

type Chat = Parameters<typeof botChatPlan>[0]

const VIEWER = 'user-ana'
const TEAM = 'team-1'
const CHAT = 'chat-1'
const BOT = 'bot-1'
const at = (second: number) => new Date(Date.UTC(2030, 0, 1, 0, 0, second))
const FAKE_KEY = `sk-${'a1B2c3D4e5'.repeat(8)}`

const chat = (fields: Partial<Chat> = {}): Chat => ({
  sessionId: CHAT,
  userId: VIEWER,
  teamId: TEAM,
  kind: 'channel',
  agentSessionIds: [BOT],
  ...fields,
})

const notice = (fields: { channel?: string; post?: string; sender?: string } = {}) =>
  ({
    messageId: 'notice-1',
    sessionId: BOT,
    userId: VIEWER,
    index: 1,
    role: 'user',
    parts: [{ type: 'text', text: 'New messages in a Nuphos channel.' }],
    metadata: {
      version: 1,
      sender: {
        type: 'system',
        id: fields.sender ?? `channel:${fields.channel ?? CHAT}`,
        displayName: 'Chat',
      },
      source: 'agent.resource',
      resourceUrl: `/teams/${TEAM}/agent/${fields.channel ?? CHAT}`,
      sentAt: at(1).toISOString(),
      channelPost: {
        id: fields.post ?? 'post-1',
        sender: { type: 'user', id: VIEWER, displayName: 'Ana' },
        text: 'Faça o resumo',
        more: 0,
      },
    },
    createdAt: at(1),
    updatedAt: at(1),
  }) as unknown as AgentMessage

const reported = (todos: unknown[], id = 'acp-plan-0001') => ({
  type: 'tool',
  toolCallId: id,
  toolName: 'TodoWrite',
  state: 'output-available',
  input: { todos },
})

const answer = (parts: unknown[] = [], fields: Record<string, unknown> = {}) =>
  ({
    messageId: 'answer-1',
    sessionId: BOT,
    userId: VIEWER,
    index: 2,
    role: 'assistant',
    parts,
    createdAt: at(9),
    updatedAt: at(9),
    ...fields,
  }) as unknown as AgentMessage

const TODOS: PlanEntry[] = [
  { content: 'Ler o contrato', status: 'completed' },
  { content: 'Escrever o resumo', status: 'in_progress' },
]

function source(
  tail: AgentMessage[],
  options: {
    bot?: boolean
    run?: { streamId: string } | null
    channels?: string[] | null
    live?: unknown[] | null
    botPost?: string | null
    postAuthor?: string | null
  } = {},
) {
  const calls: Record<string, unknown[][]> = {}
  const record = (name: string, args: unknown[]) => {
    calls[name] = [...(calls[name] ?? []), args]
  }
  const fake: BotChatPlanSource = {
    bot: async (...args) => {
      record('bot', args)

      return options.bot === false ? null : { sessionId: BOT, userId: VIEWER, teamId: TEAM }
    },
    tail: async (...args) => {
      record('tail', args)

      return tail
    },
    post: async (...args) => {
      record('post', args)

      return options.postAuthor === null
        ? null
        : ({
            messageId: 'post-1',
            metadata: {
              version: 1,
              sender: { type: 'user', id: options.postAuthor ?? VIEWER, displayName: 'Ana' },
              source: 'nuphos',
              sentAt: at(0).toISOString(),
            },
          } as unknown as AgentMessage)
    },
    botPost: async (...args) => {
      record('botPost', args)

      return options.botPost === undefined ? 'bot-post-1' : options.botPost
    },
    run: async () => options.run ?? null,
    runChannels: async () => (options.channels === undefined ? [CHAT] : options.channels),
    live: async () =>
      options.live === null
        ? null
        : { startedAt: null, updatedAt: null, parts: (options.live ?? []) as never },
  }

  return { fake, calls }
}

const ended = (parts: unknown[] = [reported(TODOS)]) => [notice(), answer(parts)]

describe('the Bot checklist of a private 1:1 chat', () => {
  test('an ended turn gives the masked steps and the Bot post they go under', async () => {
    const { fake } = source(ended())

    expect(await botChatPlan(chat(), VIEWER, fake)).toEqual({
      state: 'ended',
      items: TODOS,
      after: 'bot-post-1',
    })
  })

  test('a running turn answering only this chat gives its live steps', async () => {
    const live = [{ type: 'tool', id: 'acp-plan-0002', name: 'TodoWrite', input: { todos: TODOS } }]
    const { fake } = source([notice()], { run: { streamId: 's' }, live })

    expect(await botChatPlan(chat(), VIEWER, fake)).toEqual({ state: 'live', items: TODOS })
  })

  test('delivers only masked steps and nothing of the transcript', async () => {
    const secret = [
      { content: `Usar a chave ${FAKE_KEY} no teste`, status: 'pending' },
      { content: 'x'.repeat(2500), status: 'pending' },
    ]
    const { fake } = source(ended([reported(secret)]))
    const plan = await botChatPlan(chat(), VIEWER, fake)
    const text = JSON.stringify(plan)

    expect(text).not.toContain('sk-')
    expect(text).not.toContain('xxxxxxxx')
    expect(Object.keys(plan ?? {}).sort((a, b) => a.localeCompare(b))).toEqual([
      'after',
      'items',
      'state',
    ])
    expect(plan?.items.map((item) => Object.keys(item).sort((a, b) => a.localeCompare(b)))).toEqual(
      [
        ['content', 'status'],
        ['content', 'status'],
      ],
    )
  })

  test('reads only the Bot session of the viewer and the posts of this chat', async () => {
    const { fake, calls } = source(ended())

    await botChatPlan(chat(), VIEWER, fake)
    expect(calls.bot).toEqual([[BOT, VIEWER, TEAM]])
    expect(calls.tail).toEqual([[BOT, VIEWER]])
    expect(calls.post).toEqual([[CHAT, VIEWER, 'post-1']])
    expect(calls.botPost?.[0]?.slice(1)).toEqual([BOT, at(1), at(9)])
  })
})

describe('what is never this chat', () => {
  const none = async (target: Chat, tail = ended(), viewer = VIEWER, options = {}) =>
    botChatPlan(target, viewer, source(tail, options).fake)

  test.each([
    ['a group chat', { group: true as const }],
    ['an outside Slack chat', { external: 'slack' as const }],
    ['an external Bot link', { externalBotDirectLink: 'link-1' }],
    ['an external Bot private room', { externalBotPrivateRoom: true as const }],
    ['a chat with two Bots', { agentSessionIds: [BOT, 'bot-2'] }],
    ['a chat with another member', { participantIds: ['user-bia'] }],
    ['a chat of another owner', { userId: 'user-bia' }],
    ['a chat with no Bot', { agentSessionIds: [] }],
    ['a Task', { kind: undefined }],
  ])('%s gives nothing', async (_name, fields) => {
    expect(await none(chat(fields as Partial<Chat>))).toBeNull()
  })

  test('a Bot the viewer does not own, even one a teammate brought in, gives nothing', async () => {
    expect(await none(chat(), ended(), VIEWER, { bot: false })).toBeNull()
  })

  test('a turn opened by a person typing in the Task gives nothing', async () => {
    const typed = { ...notice(), metadata: undefined } as unknown as AgentMessage

    expect(await none(chat(), [typed, answer([reported(TODOS)])])).toBeNull()
  })

  test('a notice that only says it is this chat gives nothing', async () => {
    const forged = notice()

    forged.metadata = { ...forged.metadata!, source: 'nuphos' }
    expect(await none(chat(), [forged, answer([reported(TODOS)])])).toBeNull()
  })

  test('the wake notice of another chat or of Slack gives nothing', async () => {
    for (const sender of ['channel:other-chat', `slack-channel:${CHAT}`, `channel:${CHAT}x`])
      expect(await none(chat(), [notice({ sender }), answer([reported(TODOS)])])).toBeNull()
  })

  test('a notice linked to another team or a post someone else wrote gives nothing', async () => {
    const elsewhere = notice()

    elsewhere.metadata = { ...elsewhere.metadata!, resourceUrl: `/teams/team-2/agent/${CHAT}` }
    expect(await none(chat(), [elsewhere, answer([reported(TODOS)])])).toBeNull()
    expect(await none(chat(), ended(), VIEWER, { postAuthor: 'user-bia' })).toBeNull()
    expect(await none(chat(), ended(), VIEWER, { postAuthor: null })).toBeNull()
  })

  test('one foreign message in the opening gives nothing', async () => {
    const typed = {
      ...notice(),
      messageId: 'typed',
      metadata: undefined,
    } as unknown as AgentMessage

    expect(await none(chat(), [notice(), typed, answer([reported(TODOS)])])).toBeNull()
  })

  test('a tail that may begin inside the opening gives nothing', async () => {
    const full = Array.from({ length: 11 }, () => notice())

    expect(await none(chat(), [...full, answer([reported(TODOS)])])).toBeNull()
  })

  test('an autonomous continuation, an unanswered opening and a missing Bot post give nothing', async () => {
    expect(
      await none(chat(), [notice(), answer([reported(TODOS)], { turnOrigin: 'autonomous' })]),
    ).toBeNull()
    expect(await none(chat(), [notice()])).toBeNull()
    expect(await none(chat(), ended(), VIEWER, { botPost: null })).toBeNull()
  })

  test('a list the agent ran, a cleared list and an unreadable list give nothing', async () => {
    const ran = reported(TODOS, 'toolu_01')

    expect(await none(chat(), ended([ran]))).toBeNull()
    expect(await none(chat(), ended([reported([])]))).toBeNull()
    expect(
      await none(chat(), ended([reported([{ content: 'Passo', status: 'mystery' }])])),
    ).toBeNull()
  })

  test('a running turn that answers another chat too, or that is unproven, gives nothing', async () => {
    const live = [{ type: 'tool', id: 'acp-plan-0002', name: 'TodoWrite', input: { todos: TODOS } }]

    for (const channels of [[CHAT, 'other-chat'], ['other-chat'], [], null])
      expect(
        await none(chat(), [notice()], VIEWER, { run: { streamId: 's' }, channels, live }),
      ).toBeNull()
  })

  test('a running turn never falls back to the plan of an ended one', async () => {
    const options = { run: { streamId: 's' }, live: [] }

    expect(await none(chat(), ended(), VIEWER, options)).toBeNull()
  })
})
