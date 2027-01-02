// BERGA's identity and protections against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import {
  getSessionBypass,
  initializeSessionBypass,
  setSessionBypass,
} from '@/lib/agent/auto-mode/store'
import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { idleConversationFilter } from '@/lib/agent/conversation-auto-archive'
import { setConversationArchived } from '@/lib/agent/db/archive'
import { getReadableConversation } from '@/lib/agent/db/conversations'
import { getConversations } from '@/lib/agent/db/conversations-list'
import { claimBotAvatar, setConversationParent } from '@/lib/agent/db/maintenance'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { createSessionTools } from '@/lib/agent/tools-sessions'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { instructionsUpdate, loadInstructionsBlock } from '@/lib/instructions/prompt'
import { toolResult } from '@/lib/mcp/protocol'

import { grantOwnerConnections, settleBergaConnections } from './connections'
import { withBergaFullAccess } from './full-access-test-support'
import { bergaRouteGuard, withoutBergaSessions } from './guard'
import {
  findBerga,
  openBerga,
  RENAME_FILTER,
  RENAME_HINT,
  renameStoredTitles,
  resetBergaIdentityIndexCheck,
  setupBergaIdentity,
} from './identity'
import { BERGA_SOURCE } from './marker'

import type { OpenBergaDeps } from './identity'

const runtime: OpenBergaDeps = {
  resolveRuntime: () =>
    Promise.resolve({ agentRuntime: 'claude-code', runtimeId: 'rt-1', runtimeLabel: 'Team agent' }),
}
const scope = () => ({ teamId: new ObjectId().toHexString(), userId: new ObjectId().toHexString() })
const expectProtected = async (work: Promise<unknown>, action: string) => {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  )

  expect(error).toBeInstanceOf(AppError)
  expect((error as AppError).code).toBe('berga_protected')
  expect((error as AppError).details).toEqual({ action })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA identity on a real database', () => {
  const seededTeams: string[] = []

  async function seedMembership(
    { teamId, userId }: ReturnType<typeof scope>,
    ...members: string[]
  ) {
    await seedActiveTeam(teamId, userId, ...members)
    seededTeams.push(teamId)
  }

  beforeAll(async () => {
    await connectDb()
    await setupBergaIdentity()
  })
  afterAll(async () => {
    await Promise.all(seededTeams.map(removeTestTeam))
    await closeDb()
  })

  test('simultaneous first opens keep one private, faceless conversation with no credentials', async () => {
    const member = scope()
    const opened = await withBergaFullAccess(false, () =>
      Promise.all(Array.from({ length: 12 }, () => openBerga(member, 'pt-BR', runtime))),
    )
    const ids = new Set(opened.map((one) => one.sessionId))

    expect(ids.size).toBe(1)
    const rows = await agentConversations()
      .find({ teamId: member.teamId, userId: member.userId })
      .toArray()

    expect(rows).toHaveLength(1)
    const [berga] = rows

    expect(berga?.metadata).toEqual({ locale: 'pt-BR', source: BERGA_SOURCE })
    expect(berga?.avatar).toBeUndefined()
    expect(berga?.parentSessionId).toBeUndefined()
    expect(berga?.generalAccess).toBe('none')
    expect(berga?.participantIds).toBeUndefined()
    expect(berga?.watcherIds).toEqual([member.userId])
    expect(berga?.title).toBe('Berga')
    expect(berga?.titleManuallySet).toBe(true)
    expect(berga?.runtimeId).toBe('rt-1')
    expect(berga?.credentialAccess?.allCredentials).toBe(false)
    expect(berga?.credentialAccess?.allDevices).toBe(false)
    const lists = Object.entries(berga?.credentialAccess ?? {}).filter(([, value]) =>
      Array.isArray(value),
    )

    expect(lists.length).toBeGreaterThan(20)
    expect(lists.every(([, value]) => (value as unknown[]).length === 0)).toBe(true)
    expect(await getSessionBypass(berga?.sessionId ?? '', member.userId)).toBe(false)
  })

  test('each member and team has its own BERGA, and nobody else can read it', async () => {
    const owner = scope()
    const teammate = { teamId: owner.teamId, userId: new ObjectId().toHexString() }
    const elsewhere = { teamId: new ObjectId().toHexString(), userId: owner.userId }

    await seedMembership(owner, teammate.userId)
    await seedMembership(elsewhere)
    const [mine, theirs, otherTeam] = await Promise.all([
      openBerga(owner, 'en-US', runtime),
      openBerga(teammate, 'en-US', runtime),
      openBerga(elsewhere, 'en-US', runtime),
    ])

    expect(new Set([mine.sessionId, theirs.sessionId, otherTeam.sessionId]).size).toBe(3)
    expect(await getReadableConversation(mine.sessionId, owner.userId, owner.teamId)).not.toBeNull()
    expect(await getReadableConversation(mine.sessionId, teammate.userId, owner.teamId)).toBeNull()
    const team = await getConversations(teammate.userId, { teamId: owner.teamId, scope: 'team' })

    expect(team.conversations.map((row) => row.sessionId)).not.toContain(mine.sessionId)
  })

  test('another conversation called BERGA stays what it is', async () => {
    const member = scope()
    const lookalike = randomUUID()

    await agentConversations().insertOne({
      sessionId: lookalike,
      userId: member.userId,
      teamId: member.teamId,
      title: 'BERGA',
      firstMessage: 'BERGA',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      metadata: { source: 'app' },
    })
    const { sessionId } = await openBerga(member, 'en-US', runtime)

    expect(sessionId).not.toBe(lookalike)
    expect((await findBerga(member))?.sessionId).toBe(sessionId)
    expect(await claimBotAvatar(lookalike, '05-rembrandt', member.userId)).toBe(true)
  })

  test('a chat stored under the capitalized name takes the current one; a lookalike keeps its title', async () => {
    const member = scope()
    const { sessionId } = await openBerga(member, 'en-US', runtime)
    const lookalike = randomUUID()

    await agentConversations().updateOne({ sessionId }, { $set: { title: 'BERGA' } })
    await agentConversations().insertOne({
      sessionId: lookalike,
      userId: member.userId,
      teamId: member.teamId,
      title: 'BERGA',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      metadata: { source: 'app' },
    })
    await renameStoredTitles()

    expect((await findBerga(member))?.title).toBe('Berga')
    expect((await agentConversations().findOne({ sessionId: lookalike }))?.title).toBe('BERGA')
  })

  test('the title rename reads through the identity index instead of scanning every chat', async () => {
    const plan = await db().command({
      explain: {
        update: agentConversations().collectionName,
        updates: [
          { q: RENAME_FILTER, u: { $set: { title: 'Berga' } }, multi: true, hint: RENAME_HINT },
        ],
      },
      verbosity: 'queryPlanner',
    })
    const text = JSON.stringify(plan.queryPlanner?.winningPlan)

    expect(text).toContain('IXSCAN')
    expect(text).toContain(RENAME_HINT)
    expect(text).not.toContain('COLLSCAN')
  })

  test('reopening keeps the history, and brings back one archived before it was protected', async () => {
    const member = scope()
    const { sessionId } = await openBerga(member, 'en-US', runtime)

    await agentMessages().insertMany([0, 1].map((index) => message(sessionId, member, index)))
    await agentConversations().updateOne(
      { sessionId },
      { $set: { archivedAt: new Date(), messageCount: 2 } },
    )

    expect(await openBerga(member, 'en-US', runtime)).toEqual({ sessionId })
    const reopened = await agentConversations().findOne({ sessionId })

    expect(reopened?.archivedAt).toBeUndefined()
    expect(await agentMessages().countDocuments({ sessionId })).toBe(2)
  })

  test('without an agent in the team it answers berga_runtime_required and stores nothing', async () => {
    const member = scope()
    const error = await openBerga(member, 'en-US', {
      resolveRuntime: () =>
        Promise.reject(new AppError(409, 'claude_code_setup_required', 'not set up')),
    }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(AppError)
    expect((error as AppError).status).toBe(409)
    expect((error as AppError).code).toBe('berga_runtime_required')
    expect(await findBerga(member)).toBeNull()
  })

  test('without its unique index it refuses instead of risking a second BERGA', async () => {
    const member = scope()

    await agentConversations().dropIndex('berga_identity_unique')
    await agentConversations().createIndex(
      { teamId: 1, userId: 1 },
      { name: 'berga_identity_unique', partialFilterExpression: { 'metadata.source': 'x' } },
    )
    resetBergaIdentityIndexCheck()
    try {
      const error = await openBerga(member, 'en-US', runtime).catch((caught: unknown) => caught)

      expect((error as AppError).code).toBe('berga_unavailable')
      expect(await findBerga(member)).toBeNull()
    } finally {
      await agentConversations().dropIndex('berga_identity_unique')
      resetBergaIdentityIndexCheck()
    }
    // Missing altogether, the first open builds it again and goes on.
    expect((await openBerga(member, 'en-US', runtime)).sessionId).toBeString()
  })

  test('its fixed role cannot be archived, converted, nested or put in Full Access', async () => {
    const member = scope()
    const { sessionId } = await openBerga(member, 'en-US', runtime)
    const task = randomUUID()

    await agentConversations().insertOne({
      sessionId: task,
      userId: member.userId,
      teamId: member.teamId,
      title: 'Task',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(0),
    })

    await expectProtected(
      setConversationArchived(sessionId, true, { source: 'user', userId: member.userId }),
      'archive',
    )
    await expectProtected(
      setConversationParent(sessionId, member.userId, member.teamId, task),
      'reparent',
    )
    await expectProtected(
      setConversationParent(task, member.userId, member.teamId, sessionId),
      'reparent',
    )
    expect(await claimBotAvatar(sessionId, '05-rembrandt', member.userId)).toBe(false)
    await expectProtected(setSessionBypass(sessionId, member.userId, true), 'full_access')
    await setSessionBypass(sessionId, member.userId, false)
    await initializeSessionBypass(sessionId, member.userId, true)
    expect(await getSessionBypass(sessionId, member.userId)).toBe(false)
    // A switch stored before the protection never turns it on.
    await db()
      .collection('auto_mode_authorizations')
      .updateOne({ conversationId: sessionId }, { $set: { bypass: true } })
    expect(await getSessionBypass(sessionId, member.userId)).toBe(false)

    const berga = await agentConversations().findOne({ sessionId })

    expect(berga?.archivedAt).toBeUndefined()
    expect(berga?.avatar).toBeUndefined()
    expect(berga?.parentSessionId).toBeUndefined()
    // The idle sweep passes it by, and an ordinary Task still archives.
    const idle = idleConversationFilter(new Date(Date.now() + 365 * 86_400_000), 7)
    const swept = await agentConversations()
      .find({ ...idle, teamId: member.teamId })
      .toArray()

    expect(swept.map((row) => row.sessionId)).toEqual([task])
    await setConversationArchived(task, true, { source: 'user', userId: member.userId })
  })

  test('the common listing hides it; its open question still reaches the Inbox', async () => {
    const member = scope()
    const { sessionId } = await openBerga(member, 'en-US', runtime)
    const listed = await getConversations(member.userId, { teamId: member.teamId })

    expect(listed.conversations.map((row) => row.sessionId)).not.toContain(sessionId)
    await agentConversations().updateOne({ sessionId }, {
      $set: {
        inputRequests: [
          {
            id: `q-${randomUUID()}`,
            category: 'approval',
            question: 'Send it?',
            askedAt: new Date(),
            status: 'open',
          },
        ],
      },
    } as never)
    const inbox = await getConversations(member.userId, {
      teamId: member.teamId,
      pendingDecision: true,
    })

    expect(inbox.conversations.map((row) => row.sessionId)).toContain(sessionId)
  })

  test('another agent cannot read it with read_conversation; BERGA reads itself', async () => {
    const member = scope()

    await seedMembership(member)
    const { sessionId } = await openBerga(member, 'en-US', runtime)
    const read = (from: string) =>
      createSessionTools(member.userId, from, member.teamId).read_conversation?.execute?.(
        { label: 'Read', session_id: sessionId },
        { toolCallId: 'read', messages: [] },
      ) as Promise<Record<string, unknown>>

    expect((await read(randomUUID())).error).toBeString()
    expect((await read(sessionId)).session_id).toBe(sessionId)
  })

  test('routes: the person keeps chatting and opening it; protected changes and agents are refused', () =>
    withBergaFullAccess(false, async () => {
      const member = scope()
      const { sessionId } = await openBerga(member, 'en-US', runtime)
      const app = new Hono()

      app.use('*', async (c, next) => {
        c.set('userId' as never, member.userId)
        if (c.req.header('x-agent') === 'run') c.set('agentRun' as never, true as never)
        await next()
      })
      app.use('*', bergaRouteGuard() as never)
      app.onError((error, c) =>
        c.json({ code: (error as AppError).code }, (error as AppError).status),
      )
      app.all('*', (c) => c.json({ reached: true }))
      const call = (method: string, path: string, agent = false, body?: unknown) =>
        app.request(`/agent${path}`, {
          method,
          headers: { 'content-type': 'application/json', ...(agent ? { 'x-agent': 'run' } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
        })
      const base = `/conversations/${sessionId}`

      expect((await call('PATCH', '/conversations/%ZZ/title')).status).toBe(200)

      for (const [method, path] of [
        ['GET', base],
        ['GET', `${base}/messages`],
        ['POST', `${base}/runtime`],
        ['PATCH', `${base}/model-config`],
        ['POST', `${base}/decisions/x/answer`],
      ] as const)
        expect((await call(method, path)).status).toBe(200)
      expect(await (await call('POST', '/chat', false, { id: sessionId })).json()).toEqual({
        reached: true,
      })
      for (const path of [
        'archive',
        'avatar',
        'bot',
        'instructions',
        'visibility',
        'access',
        'participants',
        'parent',
        'title',
        'credentials',
      ]) {
        const method = path === 'bot' || path === 'participants' ? 'POST' : 'PATCH'
        const response = await call(method, `${base}/${path}`)

        expect([path, response.status]).toEqual([path, 403])
      }
      expect(await (await call('PUT', `${base}/transcript`)).json()).toEqual({
        ok: true,
        skipped: 'server_authoritative',
      })
      expect((await call('GET', base, true)).status).toBe(403)
      expect((await call('POST', '/chat', true, { id: sessionId })).status).toBe(403)
      // Nothing changes for any other conversation.
      expect((await call('PATCH', `/conversations/${randomUUID()}/archive`, true)).status).toBe(200)
      expect((await call('POST', '/chat', true, { id: randomUUID() })).status).toBe(200)
    }))

  test('MCP tools refuse a BERGA session_id', async () => {
    const member = scope()
    const { sessionId } = await openBerga(member, 'en-US', runtime)
    const tools = withoutBergaSessions({ any: () => Promise.resolve(toolResult({ ran: true })) })

    expect((await tools.any?.({ session_id: sessionId }))?.isError).toBe(true)
    expect((await tools.any?.({ session_id: randomUUID() }))?.isError).toBeFalsy()
  })

  test('its role is in the system prompt and leads every turn, from code', async () => {
    const member = scope()
    const { sessionId } = await openBerga(member, 'en-US', runtime)

    expect(await loadInstructionsBlock(member.teamId, member.userId, sessionId)).toContain(
      '<nuphos_berga_role>',
    )
    const first = await instructionsUpdate(member.teamId, member.userId, sessionId, true)

    expect(first.text).toContain('<nuphos_berga_turn>')
    await first.given()
    const next = await instructionsUpdate(member.teamId, member.userId, sessionId, false)

    expect(next.text).toContain('<nuphos_berga_turn>')
    expect(next.text).not.toContain('<nuphos_instructions_update>')
  })

  test('with full access, a new Berga has its owner’s connections and keeps them once chosen', async () => {
    const member = scope()
    const { sessionId } = await withBergaFullAccess(true, () => openBerga(member, 'en-US', runtime))
    const stored = await findBerga(member)

    expect(stored?.sessionId).toBe(sessionId)
    expect(stored?.credentialAccess).toMatchObject({ allCredentials: true, allDevices: true })
    expect(stored?.credentialAccess?.mcpServerIds).toEqual([])
  })

  test('with full access, an unsettled Berga without connections takes its owner’s, once; one with a choice keeps it', async () => {
    const untouched = scope()
    const chosen = scope()

    await withBergaFullAccess(false, async () => {
      await openBerga(untouched, 'en-US', runtime)
      await openBerga(chosen, 'en-US', runtime)
    })
    await agentConversations().updateOne(
      { teamId: chosen.teamId, userId: chosen.userId, 'metadata.source': BERGA_SOURCE },
      { $set: { 'credentialAccess.linearWorkspaceIds': ['ws'] } },
    )
    // Off, nothing changes.
    await withBergaFullAccess(false, grantOwnerConnections)
    expect((await findBerga(untouched))?.credentialAccess?.allCredentials).toBe(false)
    await withBergaFullAccess(true, grantOwnerConnections)
    const granted = await findBerga(untouched)
    const kept = await findBerga(chosen)

    expect(granted?.credentialAccess).toMatchObject({ allCredentials: true, allDevices: true })
    expect(kept?.credentialAccess).toMatchObject({
      allCredentials: false,
      linearWorkspaceIds: ['ws'],
    })
    for (const berga of [granted, kept])
      expect((berga?.metadata as Record<string, unknown>).bergaConnectionsSettled).toBe(true)
    // Running again changes nothing.
    await withBergaFullAccess(true, grantOwnerConnections)
    expect((await findBerga(untouched))?.credentialAccess?.updatedAt).toEqual(
      granted?.credentialAccess?.updatedAt,
    )
  })

  test('an owner’s choice of no connections in the first minute survives every restart', async () => {
    const older = scope()
    const fresh = scope()

    await withBergaFullAccess(false, () => openBerga(older, 'en-US', runtime))
    await withBergaFullAccess(true, () => openBerga(fresh, 'en-US', runtime))
    expect(
      ((await findBerga(fresh))?.metadata as Record<string, unknown>).bergaConnectionsSettled,
    ).toBe(true)
    for (const member of [older, fresh]) {
      const berga = await findBerga(member)

      // The route settles a Berga before the owner's edit is written (guard.ts).
      await withBergaFullAccess(true, () => settleBergaConnections(berga!.sessionId))
      await agentConversations().updateOne(
        { sessionId: berga!.sessionId },
        { $set: { credentialAccess: noConversationCredentials(member.userId) } },
      )
      await withBergaFullAccess(true, grantOwnerConnections)
      await withBergaFullAccess(true, grantOwnerConnections)
      expect((await findBerga(member))?.credentialAccess).toMatchObject({
        allCredentials: false,
        allDevices: false,
      })
    }
  })

  test('with full access, the person may choose its connections; its fixed role and Full Access stay refused', async () => {
    const member = scope()
    const { sessionId } = await openBerga(member, 'en-US', runtime)
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('userId' as never, member.userId)
      if (c.req.header('x-agent') === 'run') c.set('agentRun' as never, true as never)
      await next()
    })
    app.use('*', bergaRouteGuard() as never)
    app.onError((error, c) =>
      c.json({ code: (error as AppError).code }, (error as AppError).status),
    )
    app.all('*', (c) => c.json({ reached: true }))
    const call = (method: string, path: string, agent = false) =>
      app.request(`/agent/conversations/${sessionId}/${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(agent ? { 'x-agent': 'run' } : {}) },
      })

    await withBergaFullAccess(true, async () => {
      expect((await call('PATCH', 'credentials')).status).toBe(200)
      // Another agent still never changes it.
      expect((await call('PATCH', 'credentials', true)).status).toBe(403)
      for (const path of ['archive', 'instructions', 'visibility', 'access', 'parent', 'title'])
        expect([path, (await call('PATCH', path)).status]).toEqual([path, 403])
      for (const path of ['bot', 'participants', 'agents'])
        expect([path, (await call('POST', path)).status]).toEqual([path, 403])
      await expectProtected(setSessionBypass(sessionId, member.userId, true), 'full_access')
      expect(await getSessionBypass(sessionId, member.userId)).toBe(false)
    })
  })

  test('with full access, its system prompt is the Bots’ base with its own full role once', async () => {
    const member = scope()
    const { sessionId } = await withBergaFullAccess(true, () => openBerga(member, 'en-US', runtime))
    const { buildPreviewSystemPrompt } = await import('@/lib/claude-code-preview/preview-prompt')
    const prompt = (coordinationOnly?: boolean) =>
      buildPreviewSystemPrompt({
        ...member,
        sessionId,
        locale: 'en',
        ...(coordinationOnly ? { coordinationOnly } : {}),
      })
    const full = await withBergaFullAccess(true, () => prompt())
    const coordinator = await withBergaFullAccess(false, () => prompt(true))

    expect(full).toContain('Nuphos participant identity')
    expect(full.match(/^<nuphos_berga_role>$/gmu)).toHaveLength(1)
    expect(full).toContain('Long work you delegate with `berga_delegate` right away')
    expect(coordinator).not.toContain('Nuphos participant identity')
    expect(coordinator.match(/^<nuphos_berga_role>$/gmu)).toHaveLength(1)
    expect(coordinator).toContain('You do not do technical work yourself')
    const reminder = await withBergaFullAccess(true, () =>
      instructionsUpdate(member.teamId, member.userId, sessionId, true),
    )

    expect(reminder.text).toContain('Do quick work yourself')
  })
})

function message(sessionId: string, member: { userId: string }, index: number) {
  return {
    sessionId,
    userId: member.userId,
    messageId: randomUUID(),
    index,
    role: index % 2 ? ('assistant' as const) : ('user' as const),
    parts: [{ type: 'text', text: `m${String(index)}` }],
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}
