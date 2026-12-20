import { randomUUID } from 'node:crypto'

import { expect } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations, resourceLinks, setConversationPreviewContext } from '@/lib/agent/db'
import { mintPreviewMcpToken, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { runtimeCallerScope } from '@/mexerica/device-apps/runtime-caller'

import { setAccountBot } from './grants'
import { taskResourceKey } from './task-delivery'
import { previewLinearTask } from './task-service'
import { linkedTaskToolModule } from './task-tool'

import type { taskFixture } from './task.fixture'

export async function verifyTaskTool(
  f: Awaited<ReturnType<typeof taskFixture>>,
  sessionId: string,
) {
  const { userId, teamId } = f.owner
  const ids = { userId, teamId, sessionId }
  const path = `/agent-sessions/${sessionId}/teams/${teamId}/mcp-tools`
  const turn = (activeTurnKey: string) =>
    setConversationPreviewContext(sessionId, teamId, {
      activeTurnKey,
      activeTurnOrigin: 'user',
      activeTurnHuman: true,
    })
  const mint = (turnKey: string, humanTurn = true) =>
    mintPreviewMcpToken({
      ...ids,
      apiOrigin: 'https://api.example.invalid',
      humanTurn,
      turnKey,
      turnOrigin: 'user',
    })

  await turn('current')
  const ctx = await resolvePreviewToolContext(ids)
  const module = await linkedTaskToolModule(ctx, f)
  const app = new Hono()

  expect(module?.definitions).toEqual([expect.objectContaining({ name: 'linear_get_issue' })])
  expect((await linkedTaskToolModule({ ...ctx, turnOrigin: 'trigger' }, f))?.definitions).toEqual(
    [],
  )
  app.use('*', runtimeCallerScope)
  app.post(path, async (c) => {
    const token = c.req.header('authorization')?.slice(7)
    const claims = token ? verifyPreviewMcpToken(token) : null
    const callCtx = await resolvePreviewToolContext({
      ...ids,
      tokenTurnKey: claims?.tky,
      tokenTurnOrigin: claims?.tor,
    })
    const result = await module?.handlers(callCtx).linear_get_issue?.(await c.req.json())

    return c.json(result ?? {})
  })
  const call = async (reference: string, token?: string, accountId?: string) => {
    const resp = await app.request(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ issue: reference, accountId }),
    })

    return resp.json()
  }
  const token = await mint('current')
  const reads = () => f.queries.filter(({ variables }) => variables.details === true)

  expect(await call(f.issue.identifier)).toMatchObject({ isError: true })
  expect(await call(f.issue.identifier, await mint('stale'))).toMatchObject({ isError: true })
  expect(await call(f.issue.identifier, await mint('current', false))).toMatchObject({
    isError: true,
  })
  expect(await call('OTHER-1', token)).toMatchObject({ isError: true })
  expect(await call(f.issue.identifier, token, f.oauthAccountId)).toMatchObject({ isError: true })
  expect(reads()).toEqual([])
  const allowed = await call(f.issue.identifier, token)

  expect(allowed).not.toMatchObject({ isError: true })
  expect(JSON.stringify(allowed)).toContain(f.issue.description)
  expect(reads()).toEqual([
    { name: 'LinearTaskIssue', variables: { id: f.issue.id, details: true } },
  ])
  await turn('next')
  expect(await call(f.issue.identifier, token)).toMatchObject({ isError: true })
  await setAccountBot(f.owner, f.source.accountId, f.botId, [])
  expect(await call(f.issue.identifier, await mint('next'))).toMatchObject({ isError: true })
  expect(reads()).toHaveLength(1)
}

export async function verifyExistingTaskLinks(f: Awaited<ReturnType<typeof taskFixture>>) {
  const tasks = agentConversations()
  const now = new Date()
  const task = {
    title: 'Existing',
    teamId: f.owner.teamId,
    userId: f.owner.userId,
    parentSessionId: f.botId,
    generalAccess: 'none' as const,
    createdAt: now,
    lastActiveAt: now,
    firstMessage: '',
    messageCount: 0,
  }
  const entry = (integrationId: string) => ({
    provider: 'linear' as const,
    id: randomUUID(),
    key: taskResourceKey(integrationId, f.issue.id),
    integrationId,
    resourceId: f.issue.id,
    title: f.issue.identifier,
    url: f.issue.url,
    state: f.issue.state.name,
    linkedAt: now.toISOString(),
  })

  await tasks.insertMany(
    [
      { userId: f.peer.toHexString() },
      { teamId: new ObjectId().toHexString() },
      { generalAccess: 'view' as const, mexericaProjectId: f.hiddenProject },
      { archivedAt: now },
    ].map((changes) => ({
      ...task,
      ...changes,
      sessionId: randomUUID(),
      linkedResources: [entry(f.orgId)],
    })),
  )
  expect(await previewLinearTask(f.owner, f.source, f)).toMatchObject({ kind: 'draft' })
  const sessionId = randomUUID()
  const row = await tasks.insertOne({ ...task, sessionId, resourceLinkRevision: 1 })

  await resourceLinks().insertOne({
    conversationId: row.insertedId,
    sessionId,
    teamId: f.owner.teamId,
    resource: entry(f.source.bindingId),
  })
  expect(await previewLinearTask(f.owner, f.source, f)).toEqual({ kind: 'existing', sessionId })
}
