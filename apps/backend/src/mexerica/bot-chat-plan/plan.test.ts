// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { botChatPlan } from './plan'
import { FRAMES } from './source'

import type { BotChatPlanSource, ChatRef, Run } from './source'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { PlanEntry } from '@/lib/claude-code-preview/plan-update'

const VIEWER = 'user-ana'
const TEAM = 'team-1'
const CHAT = 'chat-1'
const BOT = 'bot-1'
const at = (second: number) => new Date(Date.UTC(2030, 0, 1, 0, 0, second))
const FAKE_KEY = `sk-${'a1B2c3D4e5'.repeat(8)}`

const chat = (fields: Partial<ChatRef> = {}): ChatRef => ({
  sessionId: CHAT,
  userId: VIEWER,
  teamId: TEAM,
  kind: 'channel',
  agentSessionIds: [BOT],
  ...fields,
})

const noticeMetadata = (fields: { channel?: string; post?: string; sender?: string } = {}) => ({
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
})

const notice = (fields: Parameters<typeof noticeMetadata>[0] = {}, messageId = 'notice-1') =>
  ({
    messageId,
    sessionId: BOT,
    userId: VIEWER,
    index: 1,
    role: 'user',
    parts: [{ type: 'text', text: 'New messages in a Nuphos channel.' }],
    metadata: noticeMetadata(fields),
    createdAt: at(1),
    updatedAt: at(1),
  }) as unknown as AgentMessage

const TODOS: PlanEntry[] = [
  { content: 'Ler o contrato', status: 'completed' },
  { content: 'Escrever o resumo', status: 'in_progress' },
]

const frame = (event: Record<string, unknown>) => `data: ${JSON.stringify(event)}\n\n`
const planFrame = (todos: unknown[] = TODOS, id = 'acp-plan-0002') =>
  frame({
    type: 'tool-input-available',
    toolCallId: id,
    toolName: 'TodoWrite',
    input: { todos },
  })
const steer = (metadata: unknown) =>
  frame({ type: 'data-steering', data: { id: 's-1', text: 'Mais um pedido', metadata } })

type Options = {
  bot?: boolean
  /** One answer per read of the chat; the last one repeats. */
  chats?: (ChatRef | null)[]
  runs?: (Run | null)[]
  channels?: (string[] | null)[]
  frames?: (string[] | null)[]
  postAuthor?: string | null
}

const RUN: Run = { streamId: 's1', actorUserId: VIEWER }

/** Answers each read in turn, so a test can change the world between the two proofs. */
const sequence = <T>(items: T[]) => {
  let next = 0

  return () => items[Math.min(next++, items.length - 1)]!
}

function source(tail: AgentMessage[], options: Options = {}) {
  const calls: Record<string, unknown[][]> = {}
  const record = (name: string, args: unknown[]) => {
    calls[name] = [...(calls[name] ?? []), args]
  }
  const chats = sequence(options.chats ?? [chat()])
  const runs = sequence(options.runs ?? [RUN])
  const channels = sequence(options.channels ?? [[CHAT]])
  const frames = sequence(options.frames ?? [[planFrame()]])
  const fake: BotChatPlanSource = {
    chat: async (...args) => {
      record('chat', args)

      return chats()
    },
    bot: async (...args) => {
      record('bot', args)

      return options.bot === false || args[0] !== BOT
        ? null
        : { sessionId: BOT, userId: VIEWER, teamId: TEAM }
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
    run: async (...args) => {
      record('run', args)

      return runs()
    },
    runChannels: async () => channels(),
    frames: async (...args) => {
      record('frames', args)

      return frames()
    },
  }

  return { fake, calls }
}

const none = async (target: ChatRef, tail = [notice()], options: Options = {}) =>
  botChatPlan(target, VIEWER, source(tail, { chats: [target], ...options }).fake)

describe('the Bot checklist of a private 1:1 chat while its turn runs', () => {
  test('gives the masked steps of the run that answers only this chat', async () => {
    const { fake } = source([notice()])

    expect(await botChatPlan(chat(), VIEWER, fake)).toEqual({ state: 'live', items: TODOS })
  })

  test('delivers only masked steps and nothing of the transcript', async () => {
    const secret = [
      { content: `Usar a chave ${FAKE_KEY} no teste`, status: 'pending' },
      { content: 'x'.repeat(2500), status: 'pending' },
    ]
    const { fake } = source([notice()], { frames: [[planFrame(secret)]] })
    const plan = await botChatPlan(chat(), VIEWER, fake)
    const text = JSON.stringify(plan)

    expect(text).not.toContain('sk-')
    expect(text).not.toContain('xxxxxxxx')
    expect(Object.keys(plan ?? {}).sort((a, b) => a.localeCompare(b))).toEqual(['items', 'state'])
    expect(plan?.items.map((item) => Object.keys(item).sort((a, b) => a.localeCompare(b)))).toEqual(
      [
        ['content', 'status'],
        ['content', 'status'],
      ],
    )
  })

  test('reads the frames of the run it proved, and the Bot session of the viewer only', async () => {
    const { fake, calls } = source([notice()])

    await botChatPlan(chat(), VIEWER, fake)
    expect(calls.bot?.[0]).toEqual([BOT, VIEWER, TEAM])
    expect(calls.tail?.[0]).toEqual([BOT, VIEWER])
    expect(calls.post?.[0]).toEqual([CHAT, VIEWER, 'post-1'])
    expect(calls.frames?.[0]).toEqual([VIEWER, BOT, 's1'])
  })

  test('a notice of this chat that steered the run in is still this chat', async () => {
    const { fake } = source([notice()], {
      frames: [[planFrame(), steer(noticeMetadata()), planFrame(TODOS.slice(1), 'acp-plan-0003')]],
    })

    expect(await botChatPlan(chat(), VIEWER, fake)).toEqual({
      state: 'live',
      items: TODOS.slice(1),
    })
  })

  test('a plan that changes between the two proofs gives its newest steps', async () => {
    const { fake } = source([notice()], {
      frames: [[planFrame()], [planFrame(), planFrame(TODOS.slice(1), 'acp-plan-0003')]],
    })

    expect(await botChatPlan(chat(), VIEWER, fake)).toEqual({
      state: 'live',
      items: TODOS.slice(1),
    })
  })
})

describe('what is never this chat', () => {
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
    expect(await none(chat(fields as Partial<ChatRef>))).toBeNull()
  })

  test('a Bot the viewer does not own, even one a teammate brought in, gives nothing', async () => {
    expect(await none(chat(), [notice()], { bot: false })).toBeNull()
  })

  test('a turn that ended, an answered opening and no run give nothing', async () => {
    const answered = { ...notice(), role: 'assistant', messageId: 'answer-1' } as AgentMessage

    expect(await none(chat(), [notice()], { runs: [null] })).toBeNull()
    expect(await none(chat(), [notice(), answered])).toBeNull()
  })

  test('a run of someone else or of no known actor gives nothing', async () => {
    expect(
      await none(chat(), [notice()], { runs: [{ streamId: 's1', actorUserId: 'user-bia' }] }),
    ).toBeNull()
    expect(await none(chat(), [notice()], { runs: [{ streamId: 's1' }] })).toBeNull()
  })

  test('a run that answers another chat too, or that is unproven, gives nothing', async () => {
    for (const channels of [[CHAT, 'other-chat'], ['other-chat'], [], null])
      expect(await none(chat(), [notice()], { channels: [channels] })).toBeNull()
  })

  test('a turn opened by a person typing in the Task gives nothing', async () => {
    const typed = { ...notice(), metadata: undefined } as unknown as AgentMessage

    expect(await none(chat(), [typed])).toBeNull()
    expect(await none(chat(), [notice(), typed])).toBeNull()
  })

  test('a notice that only says it is this chat gives nothing', async () => {
    const forged = notice()

    forged.metadata = { ...forged.metadata!, source: 'nuphos' }
    expect(await none(chat(), [forged])).toBeNull()
  })

  test('the wake notice of another chat or of Slack gives nothing', async () => {
    for (const sender of ['channel:other-chat', `slack-channel:${CHAT}`, `channel:${CHAT}x`])
      expect(await none(chat(), [notice({ sender })])).toBeNull()
  })

  test('a notice linked to another team or a post someone else wrote gives nothing', async () => {
    const elsewhere = notice()

    elsewhere.metadata = { ...elsewhere.metadata!, resourceUrl: `/teams/team-2/agent/${CHAT}` }
    expect(await none(chat(), [elsewhere])).toBeNull()
    expect(await none(chat(), [notice()], { postAuthor: 'user-bia' })).toBeNull()
    expect(await none(chat(), [notice()], { postAuthor: null })).toBeNull()
  })

  test('a tail that may begin inside the opening gives nothing', async () => {
    const full = Array.from({ length: 12 }, (_value, i) => notice({}, `notice-${i}`))

    expect(await none(chat(), full)).toBeNull()
  })

  test('a cleared list, an unreadable list and a list the agent ran give nothing', async () => {
    const ran = planFrame(TODOS, 'toolu_01')

    expect(await none(chat(), [notice()], { frames: [[ran]] })).toBeNull()
    expect(await none(chat(), [notice()], { frames: [[planFrame([])]] })).toBeNull()
    expect(
      await none(chat(), [notice()], {
        frames: [[planFrame([{ content: 'Passo', status: 'mystery' }])]],
      }),
    ).toBeNull()
    expect(await none(chat(), [notice()], { frames: [null] })).toBeNull()
  })

  test('a run whose frames settled or may begin before what was read gives nothing', async () => {
    const settled = [planFrame(), frame({ type: 'atlas-turn-complete' })]
    const long = Array.from({ length: FRAMES }, () => planFrame())

    expect(await none(chat(), [notice()], { frames: [settled] })).toBeNull()
    expect(await none(chat(), [notice()], { frames: [long] })).toBeNull()
  })
})

describe('a turn whose origin is mixed or uncertain', () => {
  test('a message steered in that is not this chat’s own notice gives nothing', async () => {
    for (const metadata of [
      undefined,
      noticeMetadata({ channel: 'other-chat' }),
      noticeMetadata({ post: 'missing' }),
      { ...noticeMetadata(), source: 'nuphos' },
    ])
      expect(
        await none(chat(), [notice()], {
          frames: [[planFrame(), steer(metadata)]],
          ...(metadata && 'channelPost' in metadata && metadata.channelPost.id === 'missing'
            ? { postAuthor: null }
            : {}),
        }),
      ).toBeNull()
  })

  test('one person’s steer among this chat’s own gives nothing, wherever it falls', async () => {
    const typed = steer(undefined)

    expect(
      await none(chat(), [notice()], {
        frames: [[steer(noticeMetadata()), typed, planFrame()]],
      }),
    ).toBeNull()
  })
})

describe('the proof is taken again before anything leaves', () => {
  test('a turn that was replaced between the two proofs gives nothing', async () => {
    const runs = [RUN, { streamId: 's2', actorUserId: VIEWER }]

    expect(await none(chat(), [notice()], { runs })).toBeNull()
  })

  test('access revoked between the two proofs gives nothing', async () => {
    expect(await none(chat(), [notice()], { chats: [chat(), null] })).toBeNull()
  })

  test('a chat that stopped being private between the two proofs gives nothing', async () => {
    for (const changed of [
      chat({ group: true }),
      chat({ agentSessionIds: ['bot-2'] }),
      chat({ teamId: 'team-2' }),
    ])
      expect(await none(chat(), [notice()], { chats: [chat(), changed] })).toBeNull()
  })

  test('an audience that grew between the two proofs gives nothing', async () => {
    expect(await none(chat(), [notice()], { channels: [[CHAT], [CHAT, 'other-chat']] })).toBeNull()
  })

  test('a run that lost its frames between the two proofs gives nothing', async () => {
    expect(await none(chat(), [notice()], { frames: [[planFrame()], null] })).toBeNull()
  })

  test('an opening that changed between the two proofs gives nothing', async () => {
    let next = 0
    const { fake } = source([notice()])
    const changing: BotChatPlanSource = {
      ...fake,
      tail: async () => [notice({}, next++ === 0 ? 'notice-1' : 'notice-2')],
    }

    expect(await botChatPlan(chat(), VIEWER, changing)).toBeNull()
  })
})
