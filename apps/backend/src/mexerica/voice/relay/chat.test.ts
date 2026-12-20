import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test'

import { agentRuns } from '@/lib/agent/run-admission'
import * as waiter from '@/lib/claude-code-preview/decision-waiter'

import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'

import { rememberPermissionCard } from './card-identity'
import { conversationBridge, guarded, runReply } from './chat'
import * as engines from './engines'

import type { ChatBridge } from './chat'

const frame = (event: Record<string, unknown>) => `data: ${JSON.stringify(event)}\n\n`

afterEach(() => {
  agentRuns.delete('voice-chat-test')
  resetTurnRunner()
})

describe('the card the server knows', () => {
  test('frames that name a tool and input never make a card: only the request registered does', async () => {
    const wait: waiter.PreviewWait = {
      waitId: 'wait-1',
      userId: 'person',
      sessionId: 'conv-1',
      kind: 'agent-permission',
      ref: 'call-1',
      createdAt: 1,
    }
    const pending = spyOn(waiter, 'listPendingPreviewWaits').mockResolvedValue([wait])

    agentRuns.set('voice-chat-test', {
      userId: 'person',
      sessionId: 'conv-1',
      done: false,
      frames: [
        frame({
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'read',
          input: { file_path: 'a.ts' },
        }),
        frame({ type: 'tool-approval-request', toolCallId: 'call-1', approvalId: 'openab:wait-1' }),
      ],
    } as unknown as typeof agentRuns extends Map<string, infer R> ? R : never)
    try {
      expect(await conversationBridge({ userId: 'person', sessionId: 'conv-1' }).waiting()).toEqual(
        { count: 1, ids: ['wait-1'], card: null },
      )
    } finally {
      pending.mockRestore()
    }
  })

  const waitOf = (waitId: string, ref: string): waiter.PreviewWait => ({
    waitId,
    userId: 'person',
    sessionId: 'conv-1',
    kind: 'agent-permission',
    ref,
    createdAt: 1,
  })

  test('the one card is what its request asked when it was registered, a copy nothing changes', async () => {
    const asked = {
      title: 'Edit src/app.ts',
      name: 'Edit',
      rawInput: { file_path: 'src/app.ts', lines: [1] },
    }

    rememberPermissionCard('wait-7', asked)
    asked.title = 'Read src/app.ts'
    asked.name = 'Read'
    asked.rawInput.file_path = 'src/other.ts'
    asked.rawInput.lines.push(2)
    const pending = spyOn(waiter, 'listPendingPreviewWaits').mockResolvedValue([
      waitOf('wait-7', 'call-7'),
    ])

    try {
      const { card } = await conversationBridge({ userId: 'person', sessionId: 'conv-1' }).waiting()

      expect(card).toEqual({
        waitId: 'wait-7',
        toolCallId: 'call-7',
        approvalId: 'openab:wait-7',
        tool: 'Edit',
        title: 'Edit src/app.ts',
        input: { file_path: 'src/app.ts', lines: [1] },
      })
      expect(Object.isFrozen(card?.input)).toBe(true)
    } finally {
      pending.mockRestore()
    }
  })

  test('two cards waiting, or one not registered here: no card is known', async () => {
    rememberPermissionCard('wait-8', {
      title: 'Read a.ts',
      name: 'Read',
      rawInput: { file_path: 'a.ts' },
    })
    rememberPermissionCard('wait-9', {
      title: 'Read b.ts',
      name: 'Read',
      rawInput: { file_path: 'b.ts' },
    })
    for (const waits of [
      [waitOf('wait-8', 'call-8'), waitOf('wait-9', 'call-9')],
      [waitOf('wait-unknown', 'call-0')],
    ]) {
      const pending = spyOn(waiter, 'listPendingPreviewWaits').mockResolvedValue(waits)

      try {
        const waiting = await conversationBridge({
          userId: 'person',
          sessionId: 'conv-1',
        }).waiting()

        expect(waiting.card).toBeNull()
        expect(waiting.count).toBe(waits.length)
      } finally {
        pending.mockRestore()
      }
    }
  })

  test("a no is the person's own refusal of that wait: rejected, with no reason", async () => {
    const resolve = spyOn(waiter, 'resolvePreviewDecision').mockResolvedValue(true)

    try {
      expect(
        await conversationBridge({ userId: 'person', sessionId: 'conv-1' }).denyOnce('wait-1'),
      ).toBe(true)
      expect(resolve.mock.calls[0]?.[0]).toEqual({
        userId: 'person',
        sessionId: 'conv-1',
        waitId: 'wait-1',
        payload: { decision: 'rejected' },
      })
    } finally {
      resolve.mockRestore()
    }
  })
})

describe('every read and write checks access again', () => {
  function bridge() {
    const done: string[] = []
    const inner: ChatBridge = {
      reply: (messageId) => {
        done.push(`reply ${messageId}`)

        return Promise.resolve('hello')
      },
      working: () => {
        done.push('working')

        return Promise.resolve(true)
      },
      waiting: () => {
        done.push('waiting')

        return Promise.resolve({ count: 1, ids: ['wait-1'], card: null })
      },
      find: () => {
        done.push('find')

        return Promise.resolve({ waitId: 'wait-1', userId: 'person', sessionId: 'conv-1' })
      },
      allowOnce: (waitId) => {
        done.push(`allow ${waitId}`)

        return Promise.resolve(true)
      },
      denyOnce: (waitId) => {
        done.push(`deny ${waitId}`)

        return Promise.resolve(true)
      },
      send: (text) => {
        done.push(`send ${text}`)

        return Promise.resolve({ id: 'msg-1' })
      },
    }

    return { inner, done }
  }
  const everything = async (chat: ChatBridge) => [
    await chat.reply('msg-1'),
    await chat.working(),
    await chat.waiting(),
    await chat.find('call-1'),
    await chat.allowOnce('wait-1'),
    await chat.denyOnce('wait-1'),
    await chat.send('oi'),
  ]

  test('with access, every read and write goes through', async () => {
    const { inner, done } = bridge()
    let lost = 0
    const chat = guarded(
      inner,
      () => Promise.resolve(true),
      () => lost++,
    )

    await everything(chat)
    expect(done).toEqual([
      'reply msg-1',
      'working',
      'waiting',
      'find',
      'allow wait-1',
      'deny wait-1',
      'send oi',
    ])
    expect(lost).toBe(0)
  })

  test('access lost, or a check that fails: nothing is read or sent, and the call ends', async () => {
    for (const mayUse of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('team gone')),
    ]) {
      const { inner, done } = bridge()
      let lost = 0
      const chat = guarded(inner, mayUse, () => lost++)

      expect(await everything(chat)).toEqual([
        null,
        false,
        { count: 0, ids: [], card: null },
        null,
        false,
        false,
        null,
      ])
      expect(done).toEqual([])
      expect(lost).toBe(7)
    }
  })

  test('reads asked at once share one check, and a later read checks again', async () => {
    const { inner } = bridge()
    let checks = 0
    const chat = guarded(
      inner,
      () => {
        checks++

        return Promise.resolve(true)
      },
      () => undefined,
    )

    await Promise.all([chat.working(), chat.waiting()])
    expect(checks).toBe(1)
    await chat.reply('msg-1')
    expect(checks).toBe(2)
  })
})

describe('the answer of one run', () => {
  const message = (messageId: string, role: string, text: string) => ({
    messageId,
    role,
    parts: [{ type: 'text', text }],
  })
  const chat = [
    message('u-0', 'user', 'an older request'),
    message('a-0', 'assistant', 'ANOTHER TURN BEFORE'),
    message('u-1', 'user', 'run the tests'),
    message('a-1', 'assistant', 'Running.'),
    message('run-1', 'assistant', 'All 12 pass.'),
    message('u-2', 'user', 'someone else asks'),
    message('a-3', 'assistant', 'ANOTHER TURN AFTER'),
  ]

  test('is the text the Bot stored under the run id, not what sits next to the message', () => {
    expect(runReply(chat, 'run-1')).toBe('All 12 pass.')
  })

  test('is nothing for a run id that is not there, or that is not the Bot', () => {
    expect(runReply(chat, 'run-9')).toBeNull()
    expect(runReply(chat, 'u-1')).toBeNull()
    expect(runReply(chat.slice(0, 4), 'run-1')).toBeNull()
  })
})

describe('a message sent by voice', () => {
  const USER = '64b000000000000000000001'
  // The Bot's engine is one a voice turn may run on (engines.ts); the list itself has its own tests.
  const takes = spyOn(engines, 'takesVoice').mockResolvedValue(true)

  afterAll(() => takes.mockRestore())

  test('a request made while the Bot is busy is queued as one the queue runs, never left behind', async () => {
    const attribution = await import('@/lib/agent/message-attribution')
    const { TRANSCRIPT_SOURCES } = await import('@/lib/agent/pending-messages')
    const queued: { id: string; source: string }[] = []

    installTurnRunner({
      claimAgentRunOrEnqueue: async ({ message }) => {
        queued.push(message)

        return { mode: 'queued' } as never
      },
    })
    const spies = [spyOn(attribution, 'createMessageMetadata').mockResolvedValue({} as never)]

    try {
      const sent = await conversationBridge({ userId: USER, sessionId: 's1' }).send('hello')

      expect(sent?.id).toBe(queued[0]?.id)
      expect(sent?.queued).toBe(true)
      expect(sent?.done).toBeInstanceOf(Promise)
      expect(queued).toHaveLength(1)
      expect((TRANSCRIPT_SOURCES as readonly string[]).includes(queued[0]?.source ?? '')).toBe(true)
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  test('carried messages that cannot go back to the queue: no turn starts and nothing is sent', async () => {
    const attribution = await import('@/lib/agent/message-attribution')
    const queue = await import('@/lib/agent/pending-queue')
    let released = 0
    let turns = 0

    installTurnRunner({
      claimAgentRunOrEnqueue: async ({ message }) => ({
        mode: 'run',
        release: () => {
          released++
        },
        carried: [message],
      }),
      runAgentForTrigger: async () => {
        turns++

        return { status: 'completed', finishReason: 'stop' } as never
      },
    })
    const spies = [
      spyOn(queue, 'requeuePendingAtHead').mockRejectedValue(new Error('queue down')),
      spyOn(attribution, 'createMessageMetadata').mockResolvedValue({} as never),
    ]

    try {
      expect(await conversationBridge({ userId: USER, sessionId: 's1' }).send('hello')).toBeNull()
      expect(turns).toBe(0)
      expect(released).toBe(1)
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  test('a photo queued with no caption, carried by the send, keeps its file part for its own turn', async () => {
    const db = await import('@/lib/agent/db')
    const attribution = await import('@/lib/agent/message-attribution')
    const queue = await import('@/lib/agent/pending-queue')
    const { queuedChatBody } = await import('@/routes/agent/session-queue-body')
    const { clearPendingUserMessages } = await import('@/lib/agent/pending-messages')
    const file = {
      type: 'file' as const,
      mediaType: 'image/png',
      url: 'https://files.example/photo.png',
    }
    const photo = {
      id: 'photo-1',
      actorUserId: USER,
      renderedText: '',
      source: 'app',
      receivedAt: new Date(0).toISOString(),
      chat: {
        streamId: 'photo-stream',
        message: { id: 'photo-1', role: 'user' as const, parts: [file] },
        locale: 'en',
        localTools: false,
      },
    }
    let released = 0
    const turns: { messages: { id: string; parts: unknown[] }[] }[] = []

    installTurnRunner({
      claimAgentRunOrEnqueue: async ({ message }) => ({
        mode: 'run',
        release: () => {
          released++
        },
        carried: [structuredClone(photo), message],
      }),
      runAgentForTrigger: async (params) => {
        turns.push(params as unknown as (typeof turns)[number])
        agentRuns.set('voice-chat-test', {
          userId: USER,
          sessionId: 's1',
          streamId: 'run-of-this-send',
          createdAt: 1,
          done: false,
        } as unknown as typeof agentRuns extends Map<string, infer R> ? R : never)
        params.frameSink?.frame('data: {}\n\n')
        agentRuns.delete('voice-chat-test')
        params.frameSink?.frame('data: {}\n\n')

        return { status: 'completed', finishReason: 'stop' } as never
      },
    })
    const spies = [
      spyOn(db, 'getConversationWithMessages').mockResolvedValue({ messages: [] } as never),
      spyOn(attribution, 'createMessageMetadata').mockResolvedValue({} as never),
    ]

    try {
      const sent = await conversationBridge({ userId: USER, sessionId: 's1' }).send('hello')

      expect(await sent?.done).toBe('run-of-this-send')
      expect(turns).toHaveLength(1)
      expect(turns[0]?.messages.map((message) => message.id)).not.toContain('photo-1')
      const [head] = await queue.listPendingUserMessages(USER, 's1')

      expect(head?.id).toBe('photo-1')
      expect(head?.chat ? queuedChatBody('s1', 't1', head.chat).messages[0]?.parts : []).toEqual([
        file,
      ])
      expect(released).toBe(1)
    } finally {
      for (const spy of spies) spy.mockRestore()
      await clearPendingUserMessages(USER, 's1')
    }
  })
})
