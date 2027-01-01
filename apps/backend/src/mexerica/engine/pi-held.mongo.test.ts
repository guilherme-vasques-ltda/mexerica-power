// A team that no longer has Pi, and a conversation on a model only Pi has: its message waits until
// somebody who may move it chooses another model, and then goes once.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { takePendingUserMessages } from '@/lib/agent/pending-queue'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { teamRuntimeFallbacks } from '@/models'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

await import('@/routes/agent')
const { startQueuedTurn } = await import('@/lib/agent/queued-turn')
const { buildPendingUserMessage, clearPendingUserMessages, removePendingUserMessage } =
  await import('@/lib/agent/pending-messages')
const { listPendingUserMessages } = await import('@/lib/agent/pending-queue')
const { moveConversationRuntime } =
  await import('@/lib/claude-code-preview/conversation-runtime-move')
const { conversationExecutionState } =
  await import('@/lib/claude-code-preview/session-execution-state')
const { fallBackBeforeTurn } = await import('@/lib/claude-code-preview/runtime-fallback')
const { resolveChatConversation } = await import('@/routes/agent/chat-conversation')
const { claimAgentRunOrEnqueue } = await import('@/routes/agent/claim-or-enqueue')
const { claimAgentRunForSession, hasActiveAgentRunForSession } =
  await import('@/routes/agent/run-registry')
const { admitQueueableChat } = await import('@/routes/agent/session-queue-turn')
const { keepsModel } = await import('./pi-move')
const { returnFromPi } = await import('./pi-return')
const { assertPiOn, heldOnPi } = await import('./pi-switch')
const { ENGINE } = await import('./report')
const { engineStore, switchEngine } = await import('./switch')
const { useEnabledEngine } = await import('./test-enabled')

useEnabledEngine()

const { nodeEnv } = config
const owner = new ObjectId().toHexString()
const guest = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const deviceId = `desk-${randomUUID()}`
const piId = localRuntimeId({ userId: owner, deviceId, provider: 'pi' })
const ONLY_PI = 'anthropic/claude-opus'

const local = { deviceId, deviceLabel: 'Desk', ownerUserId: owner, signedIn: true, online: true }
const base = { status: 'active' as const, kind: 'local' as const, createdAt: '' }
/** A connection of the built-in engine; `key` is the same key's name in Pi, when Pi has it. */
const engine = (name: string, key?: string) => {
  const instanceId = `engine-${randomUUID()}`

  return {
    ...base,
    id: localRuntimeId({ userId: owner, deviceId, provider: ENGINE, instanceId }),
    provider: ENGINE,
    label: name,
    local: {
      ...local,
      instanceId,
      engine: {
        instanceId,
        label: name,
        kind: key ? 'card' : 'managed',
        model: 'first',
        models: ['first', 'second'],
        origin: 'embedded',
        version: '1.8.0',
        ...(key ? { piConnection: key } : {}),
      },
    },
  } as unknown as RuntimeInstance
}
const pi = { ...base, id: piId, provider: 'pi', label: 'pi', local } as RuntimeInstance
const managed = engine('managed')
let listed = [pi, managed]
const deps = { ...engineStore, catalog: async () => listed }

const status = (bundled?: boolean) =>
  ({
    agents: { pi: { cli: { installed: true, loggedIn: true, ...(bundled && { bundled }) } } },
    mexericaEngine: { profiles: [{}] },
  }) as never
let conn = ''
const connect = async (bundled = true) => {
  conn = randomUUID()
  await runtimePresenceStore().claim(owner, deviceId, conn, {
    conn,
    seenAt: Date.now(),
    status: status(bundled),
  })
}

const sent: { id: string; runtimeId?: string }[] = []

async function add(model: string, extra: Partial<AgentConversation> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId,
    title: 'Notes',
    avatar: 'codaba',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    agentRuntime: 'pi',
    runtimeId: piId,
    initialSessionConfig: { model },
    participantIds: [guest],
    generalAccess: 'none',
    ...extra,
  })

  return sessionId
}
const row = async (sessionId: string) => (await agentConversations().findOne({ sessionId }))!
const waiting = async (sessionId: string) =>
  (await listPendingUserMessages(owner, sessionId)).map(({ id }) => id)
const send = async (sessionId: string, id: string, userId = owner) =>
  admitQueueableChat({
    body: { id: sessionId } as never,
    conversation: await row(sessionId),
    runOwnerUserId: owner,
    userId,
    streamId: `stream-${id}`,
    readOnlyResume: false,
    clientView: [{ id, role: 'user', parts: [{ type: 'text', text: 'hello' }] }],
    snapshot: undefined,
    context: { locale: 'en', localTools: false, signedIn: true } as never,
    credentialAccess: undefined,
  })
const choose = (sessionId: string, userId = owner) =>
  switchEngine(
    { userId, teamId, sessionId, fromRuntimeId: piId, runtimeId: managed.id, model: 'first' },
    deps,
  )
const goBack = () =>
  returnFromPi(owner, deviceId, status(true), {
    catalog: deps.catalog,
    move: (request) => switchEngine(request, deps),
    retryMs: 5,
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a model only Pi has, once Pi is off', () => {
  beforeAll(async () => {
    await connectDb()
    const date = new Date()

    for (const id of [owner, guest])
      await users().insertOne({
        _id: new ObjectId(id),
        name: 'Example',
        username: id,
        email: `${id}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: date,
        updatedAt: date,
      })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: date,
      updatedAt: date,
      members: [owner, guest].map((id) => ({
        userId: new ObjectId(id),
        role: 'ADMINISTRATOR' as const,
        joinedAt: date,
      })),
    })
    await agentDevices().insertOne({
      deviceId,
      userId: owner,
      label: 'Desk',
      platform: 'linux',
      allowLocalExec: false,
      createdAt: date,
      updatedAt: date,
    })
  })
  beforeEach(async () => {
    config.mexericaPi = 'off'
    config.nodeEnv = 'development'
    listed = [pi, managed]
    sent.length = 0
    await connect()
    installQueuedTurnStarter(startQueuedTurn)
    installTurnRunner({
      claimAgentRunForSession,
      hasActiveAgentRunForSession,
      launchQueuedChatTurn: async (conversation, item, release) => {
        const { userId, sessionId, runtimeId } = conversation

        if ((await takePendingUserMessages(userId, sessionId, [item])).length)
          sent.push({ id: item.id, runtimeId })
        release()
      },
    })
  })
  afterEach(async () => {
    for (const { sessionId } of await agentConversations().find({ teamId }).toArray())
      await clearPendingUserMessages(owner, sessionId)
    config.nodeEnv = nodeEnv
    installQueuedTurnStarter(null)
    resetTurnRunner()
    await agentConversations().deleteMany({ teamId })
    await agentDevices().updateOne({ deviceId }, { $unset: { carriedPi: '' } })
    await runtimePresenceStore().clear(owner, deviceId, conn)
  })
  afterAll(async () => {
    await agentDevices().deleteMany({ userId: owner })
    await users().deleteMany({ _id: { $in: [owner, guest].map((id) => new ObjectId(id)) } })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  test('the same AI is the same connection: another key or a doubtful one waits', async () => {
    const mine = engine('mine', 'key-a')
    const same = await add('key-a/second')
    const other = await add('key-b/second')
    // Pi may list its models without saying which one it is on: the one it started on counts.
    const unsaid = await add('key-a/second', {
      claudeCodePreview: {
        openabSessionId: 'sess',
        runtimeUrl: 'ws://pi.invalid',
        runtimeDefaults: { model: 'key-a/second' },
        sessionConfig: [
          { id: 'model', name: 'Model', kind: 'model', currentValue: '', options: [] },
        ],
      },
    })

    listed = [pi, managed, mine]
    await goBack()
    expect(await row(same)).toMatchObject({
      runtimeId: mine.id,
      initialSessionConfig: { model: 'second' },
    })
    expect((await row(other)).runtimeId).toBe(piId)
    expect(keepsModel(await row(unsaid), mine)).toBe(true)
    const doubtful = await add('key-a/second')

    listed = [pi, mine, engine('twin', 'key-a')]
    await goBack()
    expect((await row(doubtful)).runtimeId).toBe(piId)
  })

  test('nothing chooses for the person while it waits, not even with the computer away', async () => {
    const bot = await add(ONLY_PI, {
      mexericaPiMove: { runtimeId: managed.id, config: { model: 'first' } },
    })

    expect(await send(bot, 'm1')).toEqual({ mode: 'queued' })
    await goBack()
    await startQueuedTurn(owner, bot, true)
    await agentDevices().updateOne({ deviceId }, { $set: { carriedPi: true } })
    await runtimePresenceStore().clear(owner, deviceId, conn)
    await startQueuedTurn(owner, bot, true)
    expect(await waiting(bot)).toEqual(['m1'])
    expect(await row(bot)).toMatchObject({
      runtimeId: piId,
      initialSessionConfig: { model: ONLY_PI },
    })
    expect(sent).toEqual([])
  })

  test('the fallback list neither takes it elsewhere nor brings another one to it', async () => {
    const spare = `desk-${randomUUID()}`
    const other = localRuntimeId({ userId: owner, deviceId: spare, provider: 'opencode' })
    const online = randomUUID()
    const fallback = async (runtimeId: string, fallbackRuntimeId: string) => {
      await teamRuntimeFallbacks().deleteMany({ teamId: new ObjectId(teamId) })
      await teamRuntimeFallbacks().insertOne({
        teamId: new ObjectId(teamId),
        runtimeId,
        fallbackRuntimeId,
        updatedAt: new Date(),
        updatedBy: owner,
      } as never)
    }

    await agentDevices().insertOne({
      deviceId: spare,
      userId: owner,
      label: 'Spare',
      platform: 'linux',
      allowLocalExec: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    await runtimePresenceStore().claim(owner, spare, online, {
      conn: online,
      seenAt: Date.now(),
      status: { agents: { opencode: { cli: { installed: true, loggedIn: true } } } } as never,
    })
    try {
      const arriving = await add('any', { agentRuntime: 'opencode', runtimeId: other })

      await fallback(piId, other)
      const bot = await add(ONLY_PI)

      await agentDevices().updateOne({ deviceId }, { $set: { carriedPi: true } })
      await runtimePresenceStore().clear(owner, deviceId, conn)
      // What the person sends and what another Agent asks look for a fallback before the queue.
      expect((await resolveChatConversation({ id: bot }, owner, teamId))?.runtimeId).toBe(piId)
      expect((await fallBackBeforeTurn(await row(bot), owner)).runtimeId).toBe(piId)
      expect(await row(bot)).toMatchObject({
        runtimeId: piId,
        initialSessionConfig: { model: ONLY_PI },
      })
      await connect()
      await fallback(other, piId)
      await runtimePresenceStore().clear(owner, spare, online)
      expect((await fallBackBeforeTurn(await row(arriving), owner)).runtimeId).toBe(other)
    } finally {
      await teamRuntimeFallbacks().deleteMany({ teamId: new ObjectId(teamId) })
      await runtimePresenceStore().clear(owner, spare, online)
    }
  })

  test('a teammate sees why and cannot choose; their message waits too', async () => {
    const bot = await add(ONLY_PI)

    expect(await send(bot, 'm1', guest)).toEqual({ mode: 'queued' })
    expect((await conversationExecutionState(await row(bot))).modelOff).toBe(true)
    await expect(choose(bot, guest)).rejects.toMatchObject({ code: 'not_found' })
    await expect(moveConversationRuntime(await row(bot), managed.id, guest)).rejects.toMatchObject({
      code: 'conversation_read_only',
    })
    expect((await row(bot)).runtimeId).toBe(piId)
    expect(await waiting(bot)).toEqual(['m1'])
  })

  test('two clicks send it once, on the model chosen', async () => {
    const bot = await add(ONLY_PI)

    await send(bot, 'm1')
    await Promise.allSettled([choose(bot), choose(bot)])
    await Promise.all([startQueuedTurn(owner, bot, true), startQueuedTurn(owner, bot, true)])
    await Bun.sleep(100)
    expect(sent).toEqual([{ id: 'm1', runtimeId: managed.id }])
    expect((await row(bot)).initialSessionConfig?.model).toBe('first')
    expect(await waiting(bot)).toEqual([])
  })

  test('switched on again, it goes once on the model it was written for', async () => {
    const bot = await add(ONLY_PI)

    await send(bot, 'm1')
    config.mexericaPi = 'everyone'
    // What a server that has just started does with a queue it finds.
    await Promise.all([startQueuedTurn(owner, bot), startQueuedTurn(owner, bot)])
    await Bun.sleep(100)
    expect(sent).toEqual([{ id: 'm1', runtimeId: piId }])
  })

  test('a turn with nobody in front waits, without trying again and again', async () => {
    const bot = await add(ONLY_PI)
    const message = buildPendingUserMessage({
      renderedText: 'Run the routine',
      source: 'agent.resource',
      actorUserId: owner,
    })
    const asked = await claimAgentRunOrEnqueue({ userId: owner, sessionId: bot, message })

    expect(asked.mode).toBe('queued')
    for (let at = 0; at < 3; at++) await startQueuedTurn(owner, bot, true)
    const [kept] = await listPendingUserMessages(owner, bot)

    expect(kept).toMatchObject({ id: message.id })
    expect(kept?.attempts ?? 0).toBe(0)
  })

  test('only the Pi the app carries is held; a silent app counts as the person’s own', async () => {
    const at = { teamId, runtimeId: piId }

    expect(await heldOnPi(at)).toBe(true)
    await expect(assertPiOn(teamId, piId)).rejects.toMatchObject({ code: 'model_unavailable' })
    await connect(false)
    expect(await heldOnPi(at)).toBe(false)
    const own = await add('mexerica-ai/second')

    await returnFromPi(owner, deviceId, status(false), {
      catalog: deps.catalog,
      move: (request) => switchEngine(request, deps),
      retryMs: 5,
    })
    expect((await row(own)).runtimeId).toBe(piId)
  })

  test('deleted while it waits, it never goes', async () => {
    const bot = await add(ONLY_PI)

    await send(bot, 'm1')
    await send(bot, 'm2')
    await removePendingUserMessage(owner, bot, 'm1')
    await choose(bot)
    await Bun.sleep(100)
    expect(sent.map(({ id }) => id)).toEqual(['m2'])
  })
})
