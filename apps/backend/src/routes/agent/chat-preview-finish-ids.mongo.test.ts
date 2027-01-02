import '@/routes/agent'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { getConversationWithMessages, upsertConversationShell } from '@/lib/agent/db/conversations'
import { setupAgentIndexes } from '@/lib/agent/db/events'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendTranscriptMessages, syncConversationTranscript } from '@/lib/agent/db/transcript'
import { getMemoryProvider } from '@/lib/agent/memory-slots'
import { PERSONAL_RECALL_UNAVAILABLE } from '@/lib/agent/memory-slots/recall-notice'
import { closeDb, connectDb } from '@/lib/db'
import { TURN_PART, runTurnKey } from '@/mexerica/turn-undo/reply-key'

import {
  finishPreviewTurn,
  persistHandedOffPreviewTurn,
  persistInterruptedPreviewTurn,
} from './chat-preview-finish'

import type { AgentRun } from './types'
import type { UIMessage } from 'ai'

const userId = new ObjectId().toHexString()
const reader = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const text = (value: string) => [{ type: 'text' as const, text: value }]
const chat = (name: string) => `${name}-${teamId}`
const live = test.skipIf(!process.env.TEST_MONGODB_URI)

beforeAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await connectDb()
  await seedActiveTeam(teamId, userId, reader)
  await setupAgentIndexes()
  for (const sessionId of ['same', 'stop', 'move', 'two', 'again', 'key', 'key-stored', 'recall'])
    await upsertConversationShell({
      sessionId: chat(sessionId),
      userId,
      teamId,
      title: '',
      firstMessage: 'Oi',
      agentRuntime: 'claude-code',
    })
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentMessages().deleteMany({ userId })
  await agentConversations().deleteMany({ userId })
  await removeTestTeam(teamId)
  await closeDb()
})

const said = async (sessionId: string) =>
  (
    await agentMessages()
      .find({ sessionId: chat(sessionId), userId })
      .sort({ index: 1 })
      .toArray()
  ).map(({ messageId, role, parts }) => [
    messageId,
    role,
    (parts as { text?: string }[]).map((part) => part.text ?? '').join(''),
  ])

function turn(sessionId: string, streamId: string, messages: UIMessage[], answer: string) {
  const frames: Record<string, unknown>[] = []

  return {
    frames,
    args: {
      run: { streamId, abortController: new AbortController() } as unknown as AgentRun,
      sessionId: chat(sessionId),
      teamId,
      userId,
      messages,
      firstMessage: 'Oi',
      locale: 'pt-BR',
      provider: 'claude-code',
      requestId: `${sessionId}-${streamId}`,
      text: answer,
      reasoning: '',
      orderedParts: text(answer),
      toolSteps: [],
      finalStepStart: 0,
      steered: [],
      memory: null,
      error: new Error('stopped'),
      emit: (frame: Record<string, unknown>) => {
        frames.push(frame)
      },
    },
  }
}

const ask = (id: string, value: string): UIMessage => ({ id, role: 'user', parts: text(value) })

live('a turn named after its message keeps both the message and the reply', async () => {
  const { args, frames } = turn('same', 'm1', [ask('m1', 'pergunta')], 'resposta')

  await finishPreviewTurn(args)
  expect(await said('same')).toEqual([
    ['m1', 'user', 'pergunta'],
    ['m1-reply', 'assistant', 'resposta'],
  ])
  const tail = frames.find((frame) => frame.type === 'atlas-transcript-tail')

  expect((tail?.messages as { id: string }[]).map(({ id }) => id)).toEqual(['m1', 'm1-reply'])

  // Stored again, as after a lost answer: neither message is written twice nor over.
  await finishPreviewTurn(turn('same', 'm1', [ask('m1', 'outra')], 'outra').args)
  expect(await said('same')).toEqual([
    ['m1', 'user', 'pergunta'],
    ['m1-reply', 'assistant', 'resposta'],
  ])
})

live(
  'the key that ties a round to its reply goes on the reply, never on the question',
  async () => {
    for (const stored of [false, true]) {
      const name = stored ? 'key-stored' : 'key'
      const { args } = turn(name, 'm1', [ask('m1', 'pergunta')], 'resposta')

      if (stored)
        await appendTranscriptMessages({
          sessionId: chat(name),
          userId,
          teamId,
          title: '',
          firstMessage: 'pergunta',
          messages: [{ id: 'm1', role: 'user', parts: text('pergunta') }] as never,
          preserveTitle: true,
        })
      const turnKey = runTurnKey(args.run)

      await finishPreviewTurn(args)
      const rows = await agentMessages()
        .find({ sessionId: chat(name), userId })
        .sort({ index: 1 })
        .toArray()

      expect(
        rows.map(({ messageId, parts }) => [
          messageId,
          (parts as { type: string; data?: unknown }[]).find(({ type }) => type === TURN_PART)
            ?.data,
        ]),
      ).toEqual([
        ['m1', undefined],
        ['m1-reply', { turnKey }],
      ])
    }
  },
)

live('a stopped turn and one a draining server hands on keep what was said', async () => {
  await persistInterruptedPreviewTurn(turn('stop', 'm1', [ask('m1', 'pergunta')], 'metade').args)
  expect((await said('stop')).map(([id, role]) => [id, role])).toEqual([
    ['m1', 'user'],
    ['m1-reply', 'assistant'],
  ])
  await persistHandedOffPreviewTurn(turn('move', 'm1', [ask('m1', 'pergunta')], 'metade').args)
  expect(await said('move')).toEqual([
    ['m1', 'user', 'pergunta'],
    ['m1-reply', 'assistant', 'metade'],
  ])
})

live('two devices in one chat, the older and the newer app, each keep their reply', async () => {
  const first = ask('phone', 'do celular')

  await finishPreviewTurn(turn('two', 'phone', [first], 'para o celular').args)
  await finishPreviewTurn(turn('two', 'phone2-turn', [ask('phone2', 'do outro')], 'ao outro').args)
  await finishPreviewTurn(turn('two', 'desk-stream', [ask('desk', 'do computador')], 'ao PC').args)
  expect((await said('two')).map(([id]) => id)).toEqual([
    'phone',
    'phone-reply',
    'phone2',
    'phone2-turn',
    'desk',
    'desk-stream',
  ])
})

live('a reply already stored under its stream is not stored a second time', async () => {
  const { args } = turn('again', 'stream', [ask('m1', 'pergunta')], 'resposta')

  await finishPreviewTurn(args)
  await finishPreviewTurn({
    ...args,
    messages: [...args.messages, { id: 'stream', role: 'assistant', parts: text('resposta') }],
  })
  expect((await said('again')).map(([id]) => id)).toEqual(['m1', 'stream'])
})

live(
  'an automatic recall failure stays with its reply in replay, reload and a legacy resync',
  async () => {
    const { args, frames } = turn('recall', 'm1', [ask('m1', 'pergunta')], 'resposta')

    await finishPreviewTurn({
      ...args,
      memory: {
        turnMemory: {
          resolution: {
            kind: 'active',
            providerId: 'native',
            source: 'session',
            provider: getMemoryProvider('native')!,
          },
          accumulator: null,
        },
        personalRecallNotice: async () => PERSONAL_RECALL_UNAVAILABLE,
      },
    })
    const tail = frames.find((frame) => frame.type === 'atlas-transcript-tail')
    const replay = tail?.messages as { id: string; parts: unknown[] }[]

    expect(replay[0]?.parts).not.toContainEqual(PERSONAL_RECALL_UNAVAILABLE)
    expect(replay[1]).toMatchObject({ id: 'm1-reply' })
    expect(replay[1]?.parts[0]).toEqual(PERSONAL_RECALL_UNAVAILABLE)
    expect(frames.some((frame) => frame.type === 'memory-provenance')).toBe(false)

    await syncConversationTranscript({
      sessionId: args.sessionId,
      userId,
      teamId,
      title: '',
      firstMessage: 'pergunta',
      messages: [
        { id: 'm1', role: 'user', parts: text('pergunta') },
        { id: 'm1-reply', role: 'assistant', parts: text('resposta') },
      ],
      preserveTitle: true,
    })
    await finishPreviewTurn(
      turn('recall', 'm2', [ask('m2', 'outro pedido')], 'outro resultado').args,
    )
    const history = await agentMessages()
      .find({ sessionId: args.sessionId, userId })
      .sort({ index: 1 })
      .toArray()

    expect(history).toHaveLength(4)
    expect(history[1]?.parts[0]).toEqual(PERSONAL_RECALL_UNAVAILABLE)
    expect(history[3]?.parts).not.toContainEqual(PERSONAL_RECALL_UNAVAILABLE)

    await agentConversations().updateOne(
      { sessionId: args.sessionId, userId },
      {
        $set: { participantIds: [reader], generalAccess: 'view' },
      },
    )
    const shared = await getConversationWithMessages(args.sessionId, reader, teamId)

    expect(shared?.messages[1]?.parts).toContainEqual({ type: 'text', text: 'resposta' })
    expect(shared?.messages[1]?.parts).not.toContainEqual(PERSONAL_RECALL_UNAVAILABLE)
  },
)
