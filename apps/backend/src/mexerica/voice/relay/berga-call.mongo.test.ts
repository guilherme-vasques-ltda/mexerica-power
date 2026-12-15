// What a live call reaches in a Berga conversation today. A request said in a call starts a turn
// with the context the trigger runner gives it, which is not the app's signed-in send: the Berga
// reads its overview, and every tool that needs a request typed by the owner refuses. Against a
// real MongoDB; runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import * as admission from '@/lib/agent/run-admission'
import * as runStore from '@/lib/agent/run-store'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { listBergaRequests } from '@/mexerica/berga/dispatch'
import { listBergaProposals } from '@/mexerica/berga/proposals'
import { createBergaRoutes } from '@/mexerica/berga/routes'
import { setupBergaIndexes } from '@/mexerica/berga/setup'
import { BERGA_TEAM_DATA } from '@/mexerica/team-data/berga-data'
import { persistPreviewTurnContext } from '@/routes/agent/chat-preview-prepare'
import { HUMAN_SENDER_SOURCES } from '@/routes/agent/run-registry'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const team = new ObjectId()
const owner = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
const otherTeam = new ObjectId().toHexString()
const now = new Date()
/** The source a call's request runs under (relay/chat.ts). */
const VOICE_SOURCE = 'mexerica.voice'

const app = new Hono<{ Variables: TeamAuthVariables }>()
  .onError(errorHandler)
  .use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('userId', scope.userId)
    c.set('teamId', scope.teamId)
    await next()
  })
  .route('/berga', createBergaRoutes())

describe.skipIf(!process.env.TEST_MONGODB_URI)('a call with the Berga, as it is today', () => {
  useConversationChatRoute({
    resolveNewConversationRuntime: () =>
      Promise.resolve({ agentRuntime: 'codex', runtimeId: 'rt_test', runtimeLabel: 'Test' }),
  })
  const mike = randomUUID()
  let berga = ''
  const spies: { mockRestore: () => void }[] = []

  beforeAll(async () => {
    await connectDb()
    await setupBergaIndexes()
    await db()
      .collection('teams')
      .insertOne({
        _id: team,
        ownerID: owner,
        createdAt: now,
        name: 'Fictitious team',
        agentRuntime: 'codex',
        members: [{ userId: owner, role: 'ADMINISTRATOR' }],
      })
    await agentConversations().insertOne({
      ...scope,
      sessionId: mike,
      title: 'Mike',
      avatar: 'bot',
      createdAt: now,
      lastActiveAt: now,
      firstMessage: '',
      messageCount: 0,
    } as never)
    const made = await app.request('/berga/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: 'pt-BR' }),
    })

    berga = ((await made.json()) as { sessionId: string }).sessionId
    const run = { streamId: 'stream', actorUserId: scope.userId, startedAt: '', channelIds: [] }

    spies.push(
      spyOn(admission, 'activeRunForSession').mockResolvedValue(run),
      spyOn(runStore, 'knownRunChannels').mockResolvedValue(run.channelIds),
    )
  })

  afterAll(async () => {
    for (const spy of spies) spy.mockRestore()
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
    await db().collection('teams').deleteOne({ _id: team })
    await agentConversations().deleteMany({ teamId: scope.teamId })
    await agentMessages().deleteMany({ userId: scope.userId })
    await closeDb()
  })

  /** A turn as the trigger runner starts it for `source`, or as the app's signed-in send does. */
  const turn = async (messageId: string, from: 'call' | 'app') => {
    await persistPreviewTurnContext(
      {
        sessionId: berga,
        teamId: scope.teamId,
        userId: scope.userId,
        actorUserId: scope.userId,
        origin: 'user',
        humanTurn: from === 'app' || HUMAN_SENDER_SOURCES.has(VOICE_SOURCE),
        ...(from === 'app' ? { signedIn: true } : {}),
        messages: [{ role: 'user', id: messageId, parts: [{ type: 'text', text: 'Pedido' }] }],
        run: { streamId: 'stream' },
      } as unknown as PreviewChatTurnArgs,
      `turn-${messageId}`,
    )
    const context = await resolvePreviewToolContext({ ...scope, sessionId: berga })

    return { context, tools: (await nuphosToolsMcp(context)).tools }
  }
  const forward = {
    steps: [
      { botId: mike, title: 'Revisar o relatório', prompt: 'O prazo mudou. Revise o relatório.' },
    ],
  }

  test('a request said in a call is a turn of the person, in the conversation mode, without the owner stamp', async () => {
    const { context } = await turn('voice-1', 'call')

    expect(HUMAN_SENDER_SOURCES.has(VOICE_SOURCE)).toBe(false)
    expect(context).toMatchObject({
      bergaRole: 'leader',
      turnOrigin: 'user',
      turnKey: 'turn-voice-1',
    })
    expect(context.ownerRequestId).toBeUndefined()
  })

  test('"who is working and what is stopped?": the Berga reads its team, requests and recent work', async () => {
    const { tools } = await turn('voice-2', 'call')
    const overview = await tools.berga_overview!({})

    expect(overview.isError, JSON.stringify(overview.content)).not.toBe(true)
    expect(
      Object.keys(overview.structuredContent ?? {}).sort((a, b) => a.localeCompare(b)),
    ).toEqual(['bots', 'brief', 'more', 'queues', 'recent', 'requests'])
  })

  test('"tell Mike the deadline changed": forwarding, stopping and proposing a Bot all refuse, and nothing is created', async () => {
    const { tools } = await turn('voice-3', 'call')
    const refused = [
      await tools.berga_delegate!(forward),
      await tools.berga_stop!({ requestId: 'any-request' }),
      await tools.berga_propose_bot!({ name: 'Inbox', role: 'Sort mail' }),
    ]

    for (const result of refused) {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.content)).toContain('A new request from the owner is required')
    }
    expect(await listBergaRequests(scope)).toEqual([])
    expect(await listBergaProposals(scope)).toEqual([])
    expect(await agentMessages().countDocuments({ sessionId: mike })).toBe(0)
  })

  test('the same request typed in the app passes that check: the stamp is the only difference', async () => {
    const { context, tools } = await turn('typed-1', 'app')

    expect(context.ownerRequestId).toBe('typed-1')
    const proposed = await tools.berga_propose_bot!({ name: 'Inbox', role: 'Sort mail' })

    expect(proposed.isError, JSON.stringify(proposed.content)).not.toBe(true)
    expect((await listBergaProposals(scope)).map((proposal) => proposal.name)).toEqual(['Inbox'])
  })

  test('a typed request does not leave its stamp for the call turn that follows', async () => {
    await turn('typed-2', 'app')
    const { context, tools } = await turn('voice-4', 'call')

    expect(context.ownerRequestId).toBeUndefined()
    expect((await tools.berga_delegate!(forward)).isError).toBe(true)
  })

  test('another team, or a turn that is not the one running, reads nothing', async () => {
    const { context } = await turn('voice-5', 'call')
    const elsewhere = await nuphosToolsMcp({ ...context, teamId: otherTeam })
    const stale = await nuphosToolsMcp({ ...context, turnKey: 'turn-of-another-call' })

    expect((await elsewhere.tools.berga_overview!({})).isError).toBe(true)
    expect((await stale.tools.berga_overview!({})).isError).toBe(true)
  })
})
