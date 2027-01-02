// MEP-1353: conversation file carrying contract on the move routes.
import { createHash } from 'node:crypto'

import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import type * as dbActual from '@/lib/db'
import type { ConversationFileManifest } from '@/mexerica/conversation-move/files-manifest'
import type { AuthVariables } from '@/middleware/auth'

import { config } from '@/config'
import { controlRegistry } from '@/lib/claude-code-preview/agent-chat-registry'
import * as runtimeFile from '@/lib/claude-code-preview/runtime-file'
import { AppError, errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLocalRuntimePresence } from '@/lib/test/doubles/local-runtime-presence'
import { usePendingQueue } from '@/lib/test/doubles/pending-queue'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRunCancel } from '@/lib/test/doubles/run-cancel'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { useRuntimeModels } from '@/lib/test/doubles/runtime-models'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import * as carryFiles from '@/mexerica/conversation-move/carry-files'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const PARTICIPANT = new ObjectId().toHexString()
const OUTSIDER = new ObjectId().toHexString()
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

type JsonBody = {
  files?: unknown
  filesDestination?: unknown
  runtimeId?: string
  error?: { code?: string }
  [key: string]: unknown
}

type ManifestFn = (
  teamId: string,
  userId: string,
  runtimeId: string,
  sessionId: string,
) => Promise<ConversationFileManifest>

let memory = portabilityDb()
let viewer = OWNER
let agentRun = false
let runtimeJobs = ['panel']
let localPresence = new Map<string, { status?: Record<string, boolean> }>()
let manifestImpl: ManifestFn = async (_teamId, _userId, _runtimeId, _sessionId) => ({
  files: [],
  count: 0,
  bytes: 0,
  skipped: 0,
})
let restore: (() => void)[] = []

useDb({
  db: () => memory,
  withTransaction: async (body) => body({} as never),
})
useTokenRevocation({ revokeSessionTokens: async () => {} })
useIdentity({
  authenticateToken: async (token: string) =>
    token.startsWith('token-')
      ? {
          user: { id: token.slice('token-'.length) },
          sessionId: 'login',
          ...(agentRun ? { agentRun: true } : {}),
        }
      : null,
  getTeamMembership: async (userId: string, teamId: string) =>
    teamId === TEAM && [OWNER, PARTICIPANT].includes(userId) ? { role: 'MEMBER' } : null,
})
useRedis({ redisEnabled: () => true })
let historyBusy = false
let unavailableRuntime: string | undefined

useAgentRunStore({
  getActiveAgentRunForSession: async () => (historyBusy ? { runId: 'busy' } : null),
  reserveActiveAgentRunForSession: async () => async () => {},
})
usePendingQueue({ hasQueuedTranscriptMessage: async () => false })
useRunCancel({ stopConversationTurn: async () => 'requested' })
useConversationChatRoute({ resolveConversationChatRuntime: async () => ({}) })
useRuntimeModels({
  runtimeModelCatalog: async () => ({
    models: [],
    controls: { effort: [], fast: [], modelId: 'default' },
  }),
})
useLocalRuntimePresence({
  runtimePresenceStore: () => ({
    get: async (_userId: string, deviceId: string) => localPresence.get(deviceId),
  }),
})
useRuntimeCatalog({
  requireRuntimeInstance: async (_teamId: string, runtimeId: string) => {
    if (runtimeId === unavailableRuntime) throw new AppError(403, 'denied', 'Unavailable')

    return {
      id: runtimeId,
      provider: 'claude-code',
      label: runtimeId,
      status: 'active',
      kind: runtimeId.startsWith('local_') ? 'local' : 'development',
      createdAt: '',
    }
  },
  developmentRuntimeEndpoint: () => ({
    runtimeId: 'new',
    url: 'wss://agent.test/acp',
    authKey: 'fixture',
    provider: 'claude-code',
  }),
})
useAgentDb({
  getReadableConversation: async (sessionId: string, viewerUserId: string, teamId?: string) => {
    const row = memory
      .rows('agent_conversations')
      .find((entry) => entry.sessionId === sessionId && entry.teamId === teamId)

    if (!row) return null
    if (row.userId !== viewerUserId && !(row.participantIds ?? []).includes(viewerUserId))
      return null

    return row
  },
})

const { agent } = await import('./router')

await import('./routes-conversation-move')
await import('./routes-history')

const app = new Hono<{ Variables: AuthVariables }>()

app.route('/agent', agent)
app.onError(errorHandler)

function seedConversation(overrides: Record<string, unknown> = {}) {
  const now = new Date()
  const row: Record<string, unknown> = {
    sessionId: 's1',
    userId: OWNER,
    teamId: TEAM,
    title: 'Task',
    firstMessage: '',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    agentRuntime: 'claude-code',
    runtimeId: 'old',
    runtimeLabel: 'Old',
    ...overrides,
  }

  memory.rows('agent_conversations').push(row)

  return row
}

function seedFileMove(overrides: Record<string, unknown> = {}) {
  const now = new Date()
  const row = {
    _id: 'move-1',
    teamId: TEAM,
    userId: OWNER,
    sessionId: 's1',
    fromRuntimeId: 'old',
    toRuntimeId: 'new',
    sourceHomeEpoch: 0,
    files: [
      {
        area: 'home',
        path: 'a.txt',
        size: 5,
        sha256: sha256('hello'),
        groupId: 'g-home',
        state: 'delivered',
      },
      {
        area: 'imported',
        path: 'b.txt',
        size: 3,
        sha256: sha256('bin'),
        groupId: 'g-import',
        state: 'failed',
      },
    ],
    status: 'importing',
    createdAt: now,
    expiresAt: new Date(now.getTime() + 60_000),
    retryAfter: new Date(now.getTime() + 60_000),
    ...overrides,
  }

  memory.rows('mexerica_conversation_file_moves').push(row)

  return row
}

const request = (path: string, init?: RequestInit) => {
  const headers = new Headers(init?.headers)

  headers.set('authorization', `Bearer token-${viewer}`)
  if (init?.body) headers.set('content-type', 'application/json')

  return app.request(`/agent${path}${path.includes('?') ? '&' : '?'}teamId=${TEAM}`, {
    ...init,
    headers,
  })
}

const json = async (response: Response) => (await response.json()) as JsonBody

const lineOf = (entry: unknown) => JSON.parse(entry as string) as string

function assertNoAbsolutePaths(value: unknown) {
  const serialized = JSON.stringify(value)

  expect(serialized).not.toMatch(/\/(?:Users|home|workspace|var|tmp|etc|root)\//)
  for (const entry of serialized.match(/"[^"]*"/g) ?? [])
    expect(lineOf(entry).startsWith('/')).toBe(false)
}

beforeEach(() => {
  memory = portabilityDb()
  viewer = OWNER
  agentRun = false
  unavailableRuntime = undefined
  historyBusy = false
  runtimeJobs = ['panel']
  localPresence = new Map()
  manifestImpl = async (_teamId, _userId, _runtimeId, _sessionId) => ({
    files: [],
    count: 0,
    bytes: 0,
    skipped: 0,
  })
  restore = []
  const acquire = spyOn(controlRegistry, 'acquire').mockResolvedValue({} as never)
  const jobs = spyOn(controlRegistry, 'runtimeJobs').mockImplementation(() => runtimeJobs)
  const manifest = spyOn(runtimeFile, 'conversationFileManifest').mockImplementation(
    (teamId, userId, runtimeId, sessionId) => manifestImpl(teamId, userId, runtimeId, sessionId),
  )

  restore.push(
    () => acquire.mockRestore(),
    () => jobs.mockRestore(),
    () => manifest.mockRestore(),
  )
})

afterEach(() => {
  for (const undo of restore.toReversed()) undo()
})

test('preview has no files field for a project conversation', async () => {
  seedConversation({ mexericaProjectId: 'project-1' })
  const response = await request('/conversations/s1/runtime-move?runtimeId=new')
  const body = await json(response)

  expect(response.status).toBe(200)
  expect(body).not.toHaveProperty('files')
  expect(body).not.toHaveProperty('filesDestination')
  expect(runtimeFile.conversationFileManifest).not.toHaveBeenCalled()
  assertNoAbsolutePaths(body)
})

test('preview has no files field for a source that cannot carry conversation files', async () => {
  seedConversation({ runtimeId: 'local_owner_device' })
  localPresence.set('device', { status: { fileImport: true } })
  const response = await request('/conversations/s1/runtime-move?runtimeId=new')
  const body = await json(response)

  expect(response.status).toBe(200)
  expect(body).not.toHaveProperty('files')
  expect(body).not.toHaveProperty('filesDestination')
  expect(runtimeFile.conversationFileManifest).not.toHaveBeenCalled()
})

test('preview advertises a projectless source manifest and the destination capability', async () => {
  seedConversation({ runtimeId: 'local_owner_device' })
  localPresence.set('device', { status: { conversationFiles: true } })
  manifestImpl = async () => ({
    files: [
      { area: 'home', path: '/Users/secret/a.txt', size: 5, sha256: sha256('hello') },
      { area: 'imported', path: 'b.txt', size: 3, sha256: sha256('bin') },
    ],
    count: 2,
    bytes: 8,
    skipped: 0,
  })
  const response = await request('/conversations/s1/runtime-move?runtimeId=new')
  const body = await json(response)

  expect(response.status).toBe(200)
  expect(body.files).toEqual({ count: 2, bytes: 8 })
  expect(body.filesDestination).toBe('ok')
  expect(JSON.stringify(body)).not.toContain('/Users/secret')
  assertNoAbsolutePaths(body)
})

test('preview maps an over-limit manifest and manifest errors without failing', async () => {
  seedConversation({ runtimeId: 'local_owner_device' })
  localPresence.set('device', { status: { conversationFiles: true } })
  manifestImpl = async () => ({
    files: [],
    count: 3,
    bytes: 9,
    skipped: 0,
    overLimit: 'total',
  })
  let response = await request('/conversations/s1/runtime-move?runtimeId=new')
  let body = await json(response)

  expect(body.files).toEqual({ count: 3, bytes: 9, overLimit: 'total' })
  manifestImpl = async () => {
    throw new AppError(503, 'runtime_file_unavailable', 'offline')
  }
  response = await request('/conversations/s1/runtime-move?runtimeId=new')
  body = await json(response)

  expect(response.status).toBe(200)
  expect(body.files).toEqual({ unavailable: 'offline' })
  manifestImpl = async () => {
    throw new AppError(409, 'conversation_files_unsupported', 'old desktop')
  }
  response = await request('/conversations/s1/runtime-move?runtimeId=new')
  body = await json(response)

  expect(response.status).toBe(200)
  expect(body.files).toEqual({ unavailable: 'unsupported' })
})

test('preview reports an unsupported destination', async () => {
  seedConversation({ runtimeId: 'local_owner_device' })
  localPresence.set('device', { status: { conversationFiles: true } })
  runtimeJobs = []
  const response = await request('/conversations/s1/runtime-move?runtimeId=new')
  const body = await json(response)

  expect(response.status).toBe(200)
  expect(body.files).toEqual({ count: 0, bytes: 0 })
  expect(body.filesDestination).toBe('unsupported')
})

test('POST with carryFiles stages before the commit and returns the file summary', async () => {
  const row = seedConversation({ sessionHomeEpoch: 2 })
  const events: string[] = []
  let stageInput: unknown
  const stage = spyOn(carryFiles, 'stageConversationMoveFiles').mockImplementation(
    async (input) => {
      const current = memory.rows('agent_conversations').find((entry) => entry.sessionId === 's1')

      expect(current?.runtimeId).toBe('old')
      expect(current?.runtimeOperation).toBeDefined()
      stageInput = input
      events.push('stage')

      return { moveId: 'move-1', count: 2, bytes: 8, status: 'staging' }
    },
  )
  const begin = spyOn(carryFiles, 'beginConversationFileImport').mockImplementation(
    async (moveId) => {
      const current = memory.rows('agent_conversations').find((entry) => entry.sessionId === 's1')

      expect(current?.runtimeId).toBe('new')
      events.push(`begin:${moveId}`)

      return { moveId, count: 2, bytes: 8, status: 'importing' }
    },
  )

  restore.push(
    () => stage.mockRestore(),
    () => begin.mockRestore(),
  )
  const response = await request('/conversations/s1/runtime', {
    method: 'POST',
    body: JSON.stringify({ runtimeId: 'new', carryFiles: true }),
  })
  const body = await json(response)

  expect(response.status).toBe(200)
  expect(events).toEqual(['stage', 'begin:move-1'])
  expect(stageInput).toEqual({
    teamId: TEAM,
    userId: OWNER,
    sessionId: 's1',
    fromRuntimeId: 'old',
    toRuntimeId: 'new',
    sourceHomeEpoch: 2,
  })
  expect(row.runtimeId).toBe('new')
  expect(body.files).toEqual({
    moveId: 'move-1',
    count: 2,
    bytes: 8,
    status: 'importing',
  })
  expect(body.runtimeId).toBe('new')
  assertNoAbsolutePaths(body)
})

test.each([undefined, false])(
  'POST without carryFiles (or with false) keeps the old move contract (%s)',
  async (carryFilesFlag) => {
    const row = seedConversation()
    const stage = spyOn(carryFiles, 'stageConversationMoveFiles')
    const begin = spyOn(carryFiles, 'beginConversationFileImport')

    restore.push(
      () => stage.mockRestore(),
      () => begin.mockRestore(),
    )
    const body =
      carryFilesFlag === undefined
        ? { runtimeId: 'new' }
        : { runtimeId: 'new', carryFiles: carryFilesFlag }
    const response = await request('/conversations/s1/runtime', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const result = await json(response)

    expect(response.status).toBe(200)
    expect(stage).not.toHaveBeenCalled()
    expect(begin).not.toHaveBeenCalled()
    expect(result).not.toHaveProperty('files')
    expect(row.runtimeId).toBe('new')
    assertNoAbsolutePaths(result)
  },
)

test('POST carryFiles on a project conversation is ignored', async () => {
  const row = seedConversation({ mexericaProjectId: 'project-1' })
  const stage = spyOn(carryFiles, 'stageConversationMoveFiles')
  const begin = spyOn(carryFiles, 'beginConversationFileImport')

  restore.push(
    () => stage.mockRestore(),
    () => begin.mockRestore(),
  )
  const response = await request('/conversations/s1/runtime', {
    method: 'POST',
    body: JSON.stringify({ runtimeId: 'new', carryFiles: true }),
  })
  const result = await json(response)

  expect(response.status).toBe(200)
  expect(stage).not.toHaveBeenCalled()
  expect(begin).not.toHaveBeenCalled()
  expect(result).not.toHaveProperty('files')
  expect(row.runtimeId).toBe('new')
})

test('an over-limit manifest refuses the move and leaves the conversation where it was', async () => {
  const row = seedConversation()
  const stage = spyOn(carryFiles, 'stageConversationMoveFiles').mockRejectedValue(
    new AppError(409, 'conversation_files_over_limit', 'Too large.'),
  )
  const begin = spyOn(carryFiles, 'beginConversationFileImport')

  restore.push(
    () => stage.mockRestore(),
    () => begin.mockRestore(),
  )
  const response = await request('/conversations/s1/runtime', {
    method: 'POST',
    body: JSON.stringify({ runtimeId: 'new', carryFiles: true }),
  })
  const result = await json(response)

  expect(response.status).toBe(409)
  expect(result.error?.code).toBe('conversation_files_over_limit')
  expect(row.runtimeId).toBe('old')
  expect(row.runtimeOperation).toBeUndefined()
  expect(begin).not.toHaveBeenCalled()
})

test('non-owners get 403 or 404 on the files status and retry routes', async () => {
  seedConversation({ participantIds: [PARTICIPANT] })
  seedFileMove()
  viewer = PARTICIPANT
  let response = await request('/conversations/s1/runtime-move/files')

  expect(response.status).toBe(403)
  response = await request('/conversations/s1/runtime-move/files/retry', { method: 'POST' })
  expect(response.status).toBe(403)
  viewer = OUTSIDER
  response = await request('/conversations/s1/runtime-move/files')
  expect(response.status).toBe(404)
  response = await request('/conversations/s1/runtime-move/files/retry', { method: 'POST' })
  expect(response.status).toBe(404)
})

test('the owner reads the latest status and retry clears retryAfter and starts the worker', async () => {
  seedConversation()
  const row = seedFileMove()
  const kick = spyOn(carryFiles, 'kickConversationFileImport').mockImplementation(() => {})

  restore.push(() => kick.mockRestore())
  let response = await request('/conversations/s1/runtime-move/files')
  let body = await json(response)

  expect(response.status).toBe(200)
  expect(body).toEqual({
    moveId: 'move-1',
    status: 'importing',
    count: 2,
    delivered: 1,
    failed: 1,
    bytes: 8,
  })
  assertNoAbsolutePaths(body)
  expect(row.retryAfter).toBeDefined()
  response = await request('/conversations/s1/runtime-move/files/retry', { method: 'POST' })
  body = await json(response)

  expect(response.status).toBe(200)
  expect(kick).toHaveBeenCalledWith('move-1')
  expect(row.retryAfter).toBeUndefined()
  expect(body).toEqual({
    moveId: 'move-1',
    status: 'importing',
    count: 2,
    delivered: 1,
    failed: 1,
    bytes: 8,
  })
  assertNoAbsolutePaths(body)
})

test('preview says the move can wait and, for another computer, what was not sent', async () => {
  seedConversation({
    runtimeId: `local_${OWNER}_origem`,
    workspace: { kind: 'folder', path: '/Users/dev/p', runtimeId: `local_${OWNER}_origem` },
  })
  const away = `/conversations/s1/runtime-move?runtimeId=local_${OWNER}_destino`
  let body = await json(await request(away))

  expect(body.waitsForTurn).toBe(true)
  expect(body.unsent).toEqual({ state: 'unknown', reason: 'offline' })
  localPresence.set('origem', { status: {} })
  body = await json(await request(away))
  expect(body.unsent).toEqual({ state: 'unknown', reason: 'unsupported' })
  body = await json(await request(`/conversations/s1/runtime-move?runtimeId=local_${OWNER}_origem`))
  expect(body.waitsForTurn).toBe(true)
  expect(body).not.toHaveProperty('unsent')
})

test('the services of the destination are read only for a pilot team and for its owner alone', async () => {
  const pilot = config.mexericaMoveServices.teams
  const target = `local_${OWNER}_destino`
  const path = `/conversations/s1/runtime-move?runtimeId=${target}`

  seedConversation({ participantIds: [PARTICIPANT] })
  try {
    config.mexericaMoveServices.teams = []
    expect(((await (await request(path)).json()) as JsonBody).services).toBeUndefined()
    config.mexericaMoveServices.teams = [TEAM]
    localPresence.delete('destino')
    const { services } = (await (await request(path)).json()) as {
      services: { items: { kind: string; state: string; reason?: string }[] }
    }

    expect(services.items.filter(({ kind }) => kind === 'computer')).toEqual([
      expect.objectContaining({ state: 'unverified', reason: 'offline' }),
      expect.objectContaining({ state: 'unverified', reason: 'offline' }),
      expect.objectContaining({ state: 'unverified', reason: 'offline' }),
    ])
    agentRun = true
    const unattended = await request(path)

    expect(unattended.status).toBe(200)
    expect(((await unattended.json()) as JsonBody).services).toBeUndefined()
    agentRun = false
    viewer = PARTICIPANT
    expect((await request(path)).status).toBe(403)
    viewer = OUTSIDER
    expect((await request(path)).status).toBe(404)
  } finally {
    config.mexericaMoveServices.teams = pilot
  }
})

test('only the signed-in owner can review the current computer and confirm while idle', async () => {
  const runtimeId = `local_${OWNER}_computer`
  const row = seedConversation({ runtimeId })
  const read = spyOn(runtimeFile, 'readLocalFile').mockImplementation(
    async (_team, _actor, _runtime, raw) => {
      const payload = JSON.parse(raw)

      expect(payload.userId).toBe(OWNER)
      expect(payload.teamId).toBe(TEAM)
      expect(payload.sessionId).toBe('s1')
      if (payload.action === 'historyCopy')
        return JSON.stringify({ ok: true, archive: 'Mexerica-' + crypto.randomUUID() + '.zip' })

      return JSON.stringify(
        payload.action === 'historyPreview'
          ? { restorable: [], turns: [], skipped: [] }
          : { ok: true, restored: [], skipped: [], stopped: false },
      )
    },
  )

  restore.push(() => read.mockRestore())
  const call = (extra: Record<string, unknown> = {}) =>
    request('/conversations/s1/file-history', {
      method: 'POST',
      body: JSON.stringify({ action: 'historyPreview', runtimeId, teamId: TEAM, ...extra }),
    })

  expect((await call()).status).toBe(200)
  agentRun = true
  expect((await call()).status).toBe(403)
  agentRun = false
  expect((await call({ runtimeId: `${runtimeId}2` })).status).toBe(403)
  row.runtimeId = 'local_another_computer'
  expect((await call({ runtimeId: row.runtimeId })).status).toBe(403)
  row.runtimeId = runtimeId
  const confirm = { action: 'historyRestore', ticket: crypto.randomUUID(), rels: ['notes.txt'] }

  unavailableRuntime = runtimeId
  expect((await call()).status).toBe(403)
  expect((await call(confirm)).status).toBe(403)
  unavailableRuntime = undefined
  row.mexericaProjectId = 'project'
  expect((await call()).status).toBe(403)
  const project = {
    _id: 'project',
    teamId: TEAM,
    createdBy: PARTICIPANT,
    visibility: 'members',
    memberIds: [OWNER],
  }

  memory.rows('mexerica_projects').push(project)
  expect((await call()).status).toBe(200)
  project.memberIds = []
  expect((await call()).status).toBe(403)
  expect((await call(confirm)).status).toBe(403)
  project.memberIds = [OWNER]
  const copy = { ...confirm, action: 'historyCopy' }

  historyBusy = true
  expect((await call(copy)).status).toBe(409)
  expect((await call(confirm)).status).toBe(409)
  historyBusy = false
  expect(read).toHaveBeenCalledTimes(2)
  expect((await call(confirm)).status).toBe(200)
  expect(read).toHaveBeenCalledTimes(3)
  expect((await call(copy)).status).toBe(200)
  project.memberIds = []
  expect((await call(copy)).status).toBe(403)
  expect(read).toHaveBeenCalledTimes(4)
})

test('only a signed-in owner can carry selected project changes and a missing project stops the move', async () => {
  const body = {
    runtimeId: 'dest',
    teamId: TEAM,
    projectChanges: [{ path: 'a', status: 'deleted', size: 0 }],
  }
  const row = seedConversation({ mexericaProjectId: 'store' })
  const submit = () =>
    request('/conversations/s1/runtime', { method: 'POST', body: JSON.stringify(body) })

  agentRun = true
  expect((await submit()).status).toBe(403)
  agentRun = false
  delete row.mexericaProjectId
  expect((await submit()).status).toBe(409)
  expect(row.runtimeId).toBe('old')
})
