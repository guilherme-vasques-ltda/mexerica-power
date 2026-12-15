// BERGA's continuity through the real turn preparation: what a fresh session on
// each provider reads after a move, built from the database.
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { useMemoryAudience } from '@/lib/test/doubles/memory-audience'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { createAgentRun } from '@/routes/agent/run-registry'

import { listBergaRequests } from './dispatch'
import { bergaRequests, setupBergaDispatch } from './dispatch-store'
import { registerBergaOpenWork } from './history'
import { registerBerga } from './routes'
import { leaderTools } from './tools'

import type { BergaRequestDoc } from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { UIMessage } from 'ai'

const TEAM = new ObjectId().toHexString()
const OTHER_TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const BERGA = `berga-${new ObjectId().toHexString()}`
const PLAIN = `plain-${new ObjectId().toHexString()}`

useMemoryAudience({ memoryAudience: async () => 'private' })

const filler = (index: number): UIMessage => ({
  id: `f${String(index)}`,
  role: index % 2 === 0 ? 'user' : 'assistant',
  parts: [{ type: 'text', text: `step ${String(index)} ${'x'.repeat(1_500)}` }],
})
const MESSAGES: UIMessage[] = [
  {
    id: 'm1',
    role: 'user',
    parts: [
      {
        type: 'text',
        text: 'Prepare the board report from the attached numbers; do not email it.',
      },
      {
        type: 'transfer-upload',
        groupId: 'b'.repeat(24),
        status: 'ready',
        files: [{ fileName: 'q3-numbers.xlsx', size: 10, status: 'ready' }],
      } as never,
    ],
  },
  {
    id: 'm2',
    role: 'assistant',
    parts: [
      {
        type: 'tool-berga_delegate',
        toolCallId: 'call-1',
        state: 'output-available',
        input: { steps: [{ botId: 'analyst', title: 'Summarize Q3', prompt: 'x' }] },
        output: {},
      } as never,
    ],
  },
  ...Array.from({ length: 30 }, (_, index) => filler(index)),
  { id: 'now', role: 'user', parts: [{ type: 'text', text: 'Where are we?' }] },
]

function conversation(sessionId: string, extra: Partial<AgentConversation>): AgentConversation {
  return {
    sessionId,
    userId: OWNER,
    teamId: TEAM,
    title: 'BERGA',
    firstMessage: '',
    messageCount: MESSAGES.length,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  }
}

function turnArgs(
  sessionId: string,
  provider: PreviewChatTurnArgs['endpoint']['provider'],
  teamId = TEAM,
): PreviewChatTurnArgs {
  return {
    run: createAgentRun(OWNER, sessionId, `stream-${new ObjectId().toHexString()}`),
    sessionId,
    teamId,
    userId: OWNER,
    origin: 'user',
    messages: MESSAGES,
    firstMessage: 'start',
    locale: 'en-US',
    endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider },
  }
}

/** The continuity block inside a fresh-session prompt. */
const block = (text: string) =>
  text.slice(text.indexOf('Berga continuity'), text.indexOf('Recent turns:'))

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA continuity on a fresh session', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertMany([
      conversation(BERGA, {
        metadata: { source: 'agent.berga' },
        agentRuntime: 'claude-code',
        inputRequests: [
          {
            id: 'card-format',
            category: 'preference',
            question: 'Slides or a document?',
            askedAt: new Date(),
            status: 'open',
          },
        ],
      }),
      conversation(PLAIN, { title: 'Report' }),
    ])
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: [BERGA, PLAIN] } })
    await closeDb()
  })

  test('every provider of a Claude → Codex → Antigravity → Claude switch reads the same record', async () => {
    const before = await agentConversations().findOne({ sessionId: BERGA })
    const fresh: string[] = []

    for (const provider of ['claude-code', 'codex', 'antigravity', 'claude-code'] as const) {
      await agentConversations().updateOne(
        { sessionId: BERGA },
        { $set: { agentRuntime: provider } },
      )
      const turn = await preparePreviewTurn(turnArgs(BERGA, provider), `request-${provider}`)

      fresh.push(turn.freshSessionMessage(false))
      // A turn on a live session gets no history at all: nothing to replay.
      expect(turn.message).not.toContain('Berga continuity')
    }
    expect(new Set(fresh.map(block)).size).toBe(1)
    const [first = ''] = fresh

    expect(first).toContain('Prepare the board report from the attached numbers; do not email it.')
    expect(first).toContain('Slides or a document? (card card-format)')
    expect(first).toContain('berga_delegate: Summarize Q3 (call call-1)')
    expect(first).toContain('q3-numbers.xlsx (message m1)')
    // The current message is the turn's own input, never restated as history.
    expect(block(first)).not.toContain('Where are we?')
    // The identity and the stored state are untouched by preparing the turns.
    const after = await agentConversations().findOne({ sessionId: BERGA })

    expect(after?.metadata).toEqual(before?.metadata)
    expect(after?.inputRequests).toEqual(before?.inputRequests)
    expect(after?.messageCount).toBe(MESSAGES.length)
    expect(after?.parentSessionId).toBeUndefined()
  })

  test('another chat, or a request naming another team, gets only the native preamble', async () => {
    const plain = await preparePreviewTurn(turnArgs(PLAIN, 'codex'), 'request-plain')

    expect(plain.freshSessionMessage(false)).not.toContain('Berga continuity')
    const forged = await preparePreviewTurn(turnArgs(BERGA, 'codex', OTHER_TEAM), 'request-forged')

    expect(forged.freshSessionMessage(false)).not.toContain('Slides or a document?')
  })
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('registered BERGA request readers', () => {
  const day = new Date('2026-01-01T00:00:00Z')
  const scope = { userId: OWNER, teamId: TEAM }
  const make = (label: string, extra: Partial<BergaRequestDoc> = {}): BergaRequestDoc => ({
    _id: `${BERGA}-${label}`,
    ...scope,
    originSessionId: BERGA,
    turnKey: label,
    stepsHash: label,
    locale: 'en',
    title: label,
    status: 'running',
    steps: [],
    createdAt: day,
    updatedAt: day,
    deadlineAt: day,
    ...extra,
  })
  const active = make('original')
  const completed = Array.from({ length: 51 }, (_, index) =>
    make(`closed-${String(index)}`, {
      createdAt: new Date(day.getTime() + 1),
      status: index % 2 === 0 ? 'done' : 'failed',
    }),
  )
  const room = new ObjectId(TEAM)
  const owner = new ObjectId(OWNER)
  const overview = () =>
    mergeToolHandlers(leaderTools(), {
      ...scope,
      sessionId: BERGA,
      locale: 'en',
      turnKey: 'turn',
      turnOrigin: 'user',
      bergaRole: 'leader',
    }).berga_overview!({})

  beforeAll(async () => {
    await connectDb()
    await setupBergaDispatch()
    registerBerga()
    await teams().insertOne({
      _id: room,
      name: 'Synthetic team',
      avatarUrl: '',
      ownerID: owner,
      contactEmails: [],
      createdAt: day,
      updatedAt: day,
      members: [{ userId: owner, role: 'EDITOR', joinedAt: day }],
    })
    await agentConversations().insertOne(
      conversation(BERGA, { metadata: { source: 'agent.berga' } }),
    )
  })

  afterAll(async () => {
    registerBergaOpenWork(null)
    await bergaRequests().deleteMany({ _id: { $regex: `^${BERGA}-` } })
    await teams().deleteOne({ _id: room })
    await agentConversations().deleteOne({ sessionId: BERGA })
    await closeDb()
  })

  test.each([49, 50, 51])('finds older open work behind %i finished requests', async (count) => {
    await bergaRequests().deleteMany(scope)
    await bergaRequests().insertMany([active, ...completed.slice(0, count)])
    const before = await bergaRequests().find(scope).sort({ _id: 1 }).toArray()

    for (const provider of ['claude-code', 'codex'] as const) {
      const turn = await preparePreviewTurn(turnArgs(BERGA, provider), `request-${provider}`)

      expect(turn.message).not.toContain(active._id)
      expect(turn.freshSessionMessage(false)).toContain(`(request ${active._id})`)
      expect(turn.freshSessionMessage(true)).toContain(`(request ${active._id})`)
    }
    const result = await overview()
    const payload = result.structuredContent as { requests: { id: string }[]; more: boolean }

    expect(result.isError).toBeFalsy()
    expect(payload.requests).toHaveLength(12)
    expect(payload.requests[0]?.id).toBe(active._id)
    expect(payload.requests.filter(({ id }) => id === active._id)).toHaveLength(1)
    expect(payload.more).toBe(true)
    const recent = await listBergaRequests(scope)

    expect(recent).toHaveLength(50)
    expect(recent.some(({ id }) => id === active._id)).toBe(count === 49)
    expect(await bergaRequests().find(scope).sort({ _id: 1 }).toArray()).toEqual(before)
  })

  test('limits continuity to the owner and conversation, including old origin formats', async () => {
    await bergaRequests().deleteMany({ _id: { $regex: `^${BERGA}-` } })
    const noOrigin = make('missing-origin')
    const paused = make('paused', { pausedAt: day })
    const foreign = make('foreign-session', { originSessionId: PLAIN })
    const foreignChannel = make('foreign-channel', { originSessionId: '', originChannelId: PLAIN })
    const outsider = make('another-owner', { userId: new ObjectId().toHexString() })
    const anotherTeam = make('another-team', { teamId: OTHER_TEAM })
    const blank = make('blank-origin', { originSessionId: '' })
    const nil = make('null-origin', { originSessionId: null as never })
    const stopped = make('already-stopped', { status: 'stopped' })

    await bergaRequests().insertMany([
      noOrigin,
      paused,
      foreign,
      foreignChannel,
      outsider,
      anotherTeam,
      blank,
      nil,
      stopped,
    ])
    await bergaRequests().updateOne({ _id: noOrigin._id }, { $unset: { originSessionId: '' } })

    const turn = await preparePreviewTurn(turnArgs(BERGA, 'codex'), 'same-turn')
    const text = turn.freshSessionMessage(true)
    const allowed = [paused, nil, noOrigin, blank]

    expect(text).toContain(`paused; do not resume without the owner] (request ${paused._id})`)
    for (const request of allowed) expect(text).toContain(`(request ${request._id})`)
    for (const request of [foreign, foreignChannel, outsider, anotherTeam, stopped])
      expect(text).not.toContain(request._id)
    expect(allowed.map(({ _id }) => text.indexOf(_id))).toEqual(
      allowed.map(({ _id }) => text.indexOf(_id)).sort((a, b) => a - b),
    )
    const shared = await preparePreviewTurn(
      { ...turnArgs(BERGA, 'codex'), actorUserId: outsider.userId },
      'shared-turn',
    )

    expect(shared.freshSessionMessage(true)).not.toContain(noOrigin._id)
    const result = await overview()
    const payload = result.structuredContent as { requests: { id: string }[] }

    expect(payload.requests.slice(0, allowed.length).map(({ id }) => id)).toEqual(
      allowed.map(({ _id }) => _id),
    )
    expect(payload.requests.some(({ id }) => id === outsider._id || id === anotherTeam._id)).toBe(
      false,
    )
  })

  test('reports a revoked membership as unknown rather than an empty list', async () => {
    await bergaRequests().deleteMany({ _id: { $regex: `^${BERGA}-` } })
    const empty = await preparePreviewTurn(turnArgs(BERGA, 'codex'), 'empty')

    expect(empty.freshSessionMessage(true)).not.toContain('could not be listed')
    expect((await overview()).structuredContent).toMatchObject({ requests: [] })

    await teams().updateOne({ _id: room }, { $set: { 'members.0.deletedAt': day } })
    try {
      const revoked = await preparePreviewTurn(turnArgs(BERGA, 'codex'), 'revoked')

      expect(revoked.freshSessionMessage(true)).toContain('could not be listed just now')
      expect((await overview()).isError).toBe(true)
    } finally {
      await teams().updateOne({ _id: room }, { $unset: { 'members.0.deletedAt': '' } })
    }
  })

  test('overview reports the state confirmed after selection even outside the recent 50', async () => {
    await bergaRequests().deleteMany({ _id: { $regex: `^${BERGA}-` } })
    await bergaRequests().insertMany([active, ...completed])
    const find = Object.getOwnPropertyDescriptor(Collection.prototype, 'find')
      ?.value as typeof Collection.prototype.find
    let changed = false
    const probe = spyOn(Collection.prototype, 'find').mockImplementation(function (
      this: Collection,
      filter: Parameters<typeof find>[0] = {},
      options?: Parameters<typeof find>[1],
    ) {
      const cursor = find.call(this, filter, options)
      const read = cursor.toArray.bind(cursor)

      if (
        this.collectionName === bergaRequests().collectionName &&
        filter?.status === 'running' &&
        filter.$or
      ) {
        cursor.toArray = async () => {
          const selected = await read()

          changed = selected.some(({ _id }) => _id === active._id)
          await bergaRequests().updateOne({ _id: active._id }, { $set: { status: 'done' } })

          return selected
        }
      }

      return cursor
    })

    try {
      const result = await overview()

      expect(changed).toBe(true)
      expect(result.isError).toBeFalsy()
      expect(result.structuredContent).toMatchObject({
        requests: expect.arrayContaining([
          expect.objectContaining({ id: active._id, status: 'done', canStop: false }),
        ]),
      })
    } finally {
      probe.mockRestore()
    }
  })

  test('indicates more work without using the extra row or exposing step input', async () => {
    await bergaRequests().deleteMany({ _id: { $regex: `^${BERGA}-` } })
    const activeRows = Array.from({ length: 13 }, (_, index) =>
      make(`open-${String(index).padStart(2, '0')}`, {
        steps: [
          {
            botId: 'synthetic',
            title: 'A step',
            prompt: 'fixture-private-step-input',
            dependsOn: [],
            index: 0,
            key: 'fixture-private-step-key',
            sessionId: 'synthetic-child',
            status: 'pending',
          },
        ],
      }),
    )

    await bergaRequests().insertMany([...activeRows, ...completed])

    const turn = await preparePreviewTurn(turnArgs(BERGA, 'codex'), 'overflow')
    const text = turn.freshSessionMessage(true)

    expect(text).toContain('There are more requests.')
    for (const request of activeRows.slice(3)) expect(text).toContain(`(request ${request._id})`)
    for (const request of activeRows.slice(0, 3)) expect(text).not.toContain(request._id)
    expect(text).not.toContain('fixture-private-step-')
    const result = await overview()

    expect(result.structuredContent).toMatchObject({ more: true })
    expect(JSON.stringify(result.structuredContent)).not.toContain('fixture-private-step-')
  })
})
