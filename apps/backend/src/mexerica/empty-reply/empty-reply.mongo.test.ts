// MEP-1739 against a real MongoDB: how a Task's silent turn is stored, the one turn that follows it
// and what the person is told. Runs when TEST_MONGODB_URI is set.
import '@/routes/agent'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages, takePendingUserMessages } from '@/lib/agent/pending-queue'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import * as runtime from '@/lib/claude-code-preview/session-execution-state'
import { closeDb, connectDb } from '@/lib/db'
import { classifyTurn, outcomeBody } from '@/lib/push/turn-outcome'
import { finishAnsweredTurn } from '@/routes/agent/chat-preview-empty-reply'
import { createClaudeCodeAutonomousUpdateHandler } from '@/routes/agent/chat-preview-autonomous'
import { claimAgentRunOrEnqueue } from '@/routes/agent/claim-or-enqueue'
import { claimAgentRunForSession } from '@/routes/agent/run-registry'

import { EMPTY_REPLY_SENDER, emptyReplyNoteId } from './note'

import type { AgentConversation } from '@/lib/agent/db'
import type { TriggerRunParams } from '@/lib/agent/turn-runner'
import type { Mock } from 'bun:test'
import type { AgentRun } from '@/routes/agent/types'
import type { UIMessage } from 'ai'

const { runTurn } = await import('@/lib/agent/conversation-turn')
const owner = new ObjectId().toHexString()
const teammate = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()

const person = (id = owner) => ({
  version: 1 as const,
  sender: { type: 'user' as const, id, displayName: 'Ana' },
  source: 'nuphos' as const,
  sentAt: new Date().toISOString(),
})
const read = {
  type: 'tool-Read',
  toolCallId: 'c1',
  state: 'output-available',
  input: {},
  output: 'ok',
}
const called = (name: string) => ({ ...read, type: `tool-${name}`, toolCallId: name })
const said = (text: string) => ({ type: 'text', text })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a Task that ends without an answer', () => {
  let sessionId = ''
  let release: (() => void) | null = null
  let runs: TriggerRunParams[] = []
  let state: Mock<typeof runtime.conversationExecutionState> | undefined

  const conversation = async () =>
    (await agentConversations().findOne({ sessionId })) as AgentConversation
  const waiting = () => listPendingUserMessages(owner, sessionId)
  const stored = () => agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()

  async function open(extra: Record<string, unknown> = {}, metadata: unknown = person()) {
    sessionId = `empty-${new ObjectId().toHexString()}`
    await agentConversations().insertOne({
      sessionId,
      userId: owner,
      teamId,
      title: 'Task',
      firstMessage: 'go',
      messageCount: 1,
      metadata: { locale: 'pt-BR' },
      createdAt: new Date(),
      lastActiveAt: new Date(),
      ...extra,
    } as never)
    await agentMessages().insertOne({
      sessionId,
      userId: owner,
      index: 0,
      messageId: 'm1',
      role: 'user',
      parts: [said('go')],
      metadata,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    release = await claimAgentRunForSession(owner, sessionId)
    expect(release).not.toBeNull()
  }

  /** The end of a turn, as chat-preview-turn hands it over. */
  async function end(
    parts: unknown[],
    {
      input = { id: 'm1', text: 'go', metadata: person() as unknown },
      actorUserId = owner,
      ranToEnd = true,
      stream = 'stream-1',
    } = {},
  ) {
    const frames: Record<string, unknown>[] = []

    await finishAnsweredTurn({
      run: { streamId: stream, abortController: new AbortController() } as unknown as AgentRun,
      sessionId,
      teamId,
      userId: owner,
      messages: [
        { id: input.id, role: 'user', metadata: input.metadata, parts: [said(input.text)] },
      ] as UIMessage[],
      firstMessage: 'go',
      locale: 'pt-BR',
      provider: 'claude-code',
      requestId: stream,
      text: '',
      reasoning: '',
      orderedParts: parts as UIMessage['parts'],
      toolSteps: [],
      finalStepStart: 0,
      steered: [],
      memory: null,
      emit: (frame) => frames.push(frame),
      ...(ranToEnd ? { answersPerson: { actorUserId } } : {}),
    })

    return frames
  }

  /** The queued note's own turn, ending with `parts`. */
  async function answerWith(parts: unknown[]) {
    const [note] = await waiting()
    let frames: Record<string, unknown>[] = []

    installTurnRunner({
      runAgentForTrigger: async (params: TriggerRunParams) => {
        runs.push(params)
        const input = params.messages.at(-1)!

        await agentMessages().insertOne({
          sessionId,
          userId: owner,
          index: (await conversation()).messageCount,
          messageId: input.id,
          role: 'user',
          parts: input.parts,
          metadata: input.metadata,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as never)
        await agentConversations().updateOne({ sessionId }, { $inc: { messageCount: 1 } })
        frames = await end(parts, {
          input: {
            id: input.id,
            text: (input.parts[0] as { text: string }).text,
            metadata: input.metadata,
          },
          stream: 'stream-2',
        })

        return { status: 'completed' as const, finishReason: 'stop' }
      },
    } as never)
    await takePendingUserMessages(owner, sessionId, [note!])
    await runTurn(
      { userId: owner, teamId, targetSessionId: sessionId },
      await conversation(),
      note!.source,
      [note!],
    )

    return frames
  }

  beforeAll(async () => {
    await connectDb()
    await seedActiveTeam(teamId, owner)
  })

  beforeEach(() => {
    runs = []
    installTurnRunner({ claimAgentRunOrEnqueue } as never)
    state = spyOn(runtime, 'conversationExecutionState').mockResolvedValue({ state: 'idle' })
  })

  afterEach(async () => {
    release?.()
    release = null
    state?.mockRestore()
    resetTurnRunner()
    await clearPendingUserMessages(owner, sessionId)
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ sessionId })
  })

  afterAll(async () => {
    await removeTestTeam(teamId)
    await closeDb()
  })

  test('a promise before a lookup gets one summary, unless the result was delivered', async () => {
    await open()
    await end([said('Vou conferir.'), read])
    expect((await waiting()).map((note) => note.id)).toEqual([emptyReplyNoteId('m1')])
    await answerWith([said('Vou conferir.')])
    expect((await stored()).at(-1)!.parts.at(-1)).toMatchObject({
      type: 'turn-interrupted',
      code: 'no_reply',
    })
    expect(runs).toHaveLength(1)
    expect(await waiting()).toEqual([])
  })

  test('gets one turn to write it, told not to act again, in the person’s language', async () => {
    await open()
    await end([read, said('_(no response)_')])
    const notes = await waiting()

    expect(notes.map(({ id, source, ownTurn }) => ({ id, source, ownTurn }))).toEqual([
      { id: emptyReplyNoteId('m1'), source: 'agent.resource', ownTurn: true },
    ])
    expect(notes[0]!.metadata?.sender).toMatchObject({
      id: EMPTY_REPLY_SENDER,
      displayName: 'Mexerica',
    })
    expect(notes[0]!.renderedText.split('\n')[0]).toBe(
      'O Agente fez o trabalho, mas não escreveu a resposta. Pedimos que ele responda agora.',
    )
    expect(notes[0]!.renderedText).toContain('Do not run, repeat or undo any action')

    await answerWith([said('Pronto: está feito.')])
    expect(runs).toHaveLength(1)
    expect(await waiting()).toEqual([])
    expect(JSON.stringify((await stored()).at(-1)!.parts)).not.toContain('turn-interrupted')
  })

  test('silent again, it tells the person and asks no more', async () => {
    await open()
    await end([read])
    const frames = await answerWith([read])
    const notice = (await stored()).at(-1)!.parts.at(-1) as Record<string, unknown>

    expect(notice).toMatchObject({ type: 'turn-interrupted', reason: 'error', code: 'no_reply' })
    expect(notice.message).toStartWith(
      'O Agente fez o trabalho, mas não escreveu a resposta, mesmo',
    )
    expect(await waiting()).toEqual([])

    const outcome = classifyTurn({
      frames: [...frames, { type: 'atlas-turn-complete' }].map(
        (frame) => `data: ${JSON.stringify(frame)}\n\n`,
      ),
      aborted: false,
    })

    expect(outcome?.kind).toBe('failed')
    expect(outcomeBody(outcome!, null, 'pt-BR')).toBe('O Agente terminou sem responder com texto.')
  })

  test('the same end seen twice, as after a restart, asks once', async () => {
    await open()
    await end([read])
    await end([read], { stream: 'stream-again' })
    expect(await waiting()).toHaveLength(1)

    await answerWith([said('Feito.')])
    await agentMessages().deleteMany({ sessionId, messageId: 'stream-2' })
    await end([read], { stream: 'stream-late' })
    expect(await waiting()).toEqual([])
    expect(runs).toHaveLength(1)
  })

  test.each([
    [
      'delivered after a promise',
      [said('Vou conferir.'), read, called('report_task')],
      {},
      person(),
      true,
    ],
    ['wrote its answer', [read, said('Feito.')], {}, person(), true],
    ['did no work', [], {}, person(), true],
    ['was stopped or paused', [read], {}, person(), false],
    [
      'left a question open',
      [read],
      { inputRequests: [{ id: 'q', question: 'A ou B?', status: 'open' }] },
      person(),
      true,
    ],
    ['delivered elsewhere', [read, called('send_message_to_thread')], {}, person(), true],
    ['belongs to a Bot', [read], { avatar: '05-rembrandt' }, person(), true],
    ['is archived', [read], { archivedAt: new Date() }, person(), true],
    ['answered a Trigger', [read], {}, systemSender('trigger:1', 'Trigger'), true],
    [
      'answered another agent',
      [read],
      {},
      {
        ...person(),
        source: 'agent.thread',
        sourceSessionId: 'parent',
        sender: { type: 'agent', id: 'parent', displayName: 'Parent' },
      },
      true,
    ],
  ] as const)('a turn that %s is left alone', async (_name, parts, extra, metadata, ranToEnd) => {
    await open(extra, metadata)
    await end([...parts], { input: { id: 'm1', text: 'go', metadata }, ranToEnd })
    expect(await waiting()).toEqual([])
    expect(JSON.stringify((await stored()).at(-1)!.parts)).not.toContain('turn-interrupted')
  })

  test('work left in the background speaks when it ends', async () => {
    await open()
    state?.mockResolvedValue({ state: 'idle', asyncTasks: { a: { id: 'a', state: 'running' } } })
    await end([read])
    expect(await waiting()).toEqual([])
  })

  test('a person who wrote again is answered by that turn, before or after the note queued', async () => {
    await open()
    await enqueuePendingUserMessage(
      owner,
      sessionId,
      buildPendingUserMessage({
        renderedText: 'e aí?',
        source: 'app',
        actorUserId: owner,
        metadata: person(),
      }),
    )
    await end([read])
    expect((await waiting()).map((message) => message.renderedText)).toEqual(['e aí?'])

    await clearPendingUserMessages(owner, sessionId)
    await end([read], { stream: 'stream-b' })
    await agentMessages().insertOne({
      sessionId,
      userId: owner,
      index: 50,
      messageId: 'm2',
      role: 'user',
      parts: [said('deixa')],
      metadata: person(),
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await answerWith([said('tarde')])
    expect(runs).toEqual([])
  })

  test('a teammate’s turn is answered as them, never as the owner, and not once they lost access', async () => {
    await open({}, person(teammate))
    await end([read], {
      actorUserId: teammate,
      input: { id: 'm1', text: 'go', metadata: person(teammate) },
    })
    expect((await waiting())[0]?.actorUserId).toBe(teammate)
    // No membership is stored for the teammate, so the note does not stand.
    await answerWith([said('x')])
    expect(runs).toEqual([])
  })

  test('a turn a restart handed on is settled where it ends', async () => {
    await open()
    await agentMessages().insertOne({
      sessionId,
      userId: owner,
      index: 1,
      messageId: 'partial',
      role: 'assistant',
      parts: [read],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await agentConversations().updateOne({ sessionId }, { $set: { messageCount: 2 } })
    const handler = createClaudeCodeAutonomousUpdateHandler({
      begin: () => ({
        emit: () => {},
        finish: () => {},
        handleTool: () => {},
        showPlan: () => 'plan',
        toolSteps: () => [{ toolCallId: 'c2', toolName: 'Edit', input: {}, output: 'ok' } as never],
      }),
    })
    const context = {
      teamId,
      conversationId: sessionId,
      userId: owner,
      conversationOwnerUserId: owner,
      locale: 'pt-BR',
      handedOffTurnKey: 'turn-1',
    }

    await handler.update({
      ...context,
      update: {
        kind: 'agent',
        update: { kind: 'tool', toolCallId: 'c2', title: 'Edit', status: 'completed' },
      },
    } as never)
    await handler.update({
      ...context,
      update: {
        kind: 'complete',
        runtimeSnapshot: { state: 'idle', lastOutcome: { stopReason: 'end_turn' } },
      },
    } as never)
    for (let tries = 0; tries < 50 && (await waiting()).length === 0; tries++) await Bun.sleep(20)
    expect((await waiting()).map((message) => message.id)).toEqual([emptyReplyNoteId('m1')])
  })
})
