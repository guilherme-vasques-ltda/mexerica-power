import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { options } from '@/lib/test/credential-options-fixture'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLocalRuntimeCatalog } from '@/lib/test/doubles/local-runtime-catalog'
import { useRuntimeRegistry } from '@/lib/test/doubles/runtime-registry'
import { agent } from '@/routes/agent/router'
import { registerAgentRuntimeRoutes } from '@/routes/teams/agent-runtimes'

import { ENGINE } from './report'

import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { TeamAuthVariables } from '@/middleware/auth'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const userId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const deviceId = 'device'
const instanceId = 'engine-61e90c5b-1c7d-4ed1-946a-8818dd75278a'
const id = localRuntimeId({ userId, deviceId, provider: ENGINE, instanceId })
const selected = { teamId, runtimeId: id, agentRuntime: ENGINE, runtimeLabel: 'Forged label' }
const sample: LocalRuntimeInstance = {
  provider: ENGINE,
  id,
  kind: 'local',
  status: 'active',
  label: 'Trusted label',
  createdAt: '',
  local: {
    ownerUserId: userId,
    deviceId,
    deviceLabel: 'Mac',
    instanceId,
    online: true,
    signedIn: true,
    engine: { origin: 'embedded', version: '1.8.0', model: 'sample', kind: 'card' },
  },
}
let online = true
const shells: unknown[] = []

useIdentity({
  authenticateToken: async (token: string) => ({
    user: { id: userId },
    sessionId: 'fixture',
    agentRun: token === 'run-token',
  }),
  getTeamMembership: async () => ({ role: 'EDITOR' }),
})
useAgentDb({
  upsertConversationShell: async (data) => {
    shells.push(data)

    return { isNew: true }
  },
})
useRuntimeRegistry({
  listTeamRuntimes: async () => [],
  resolveTeamRuntimeEndpoints: async () => [],
})
useLocalRuntimeCatalog({
  listOwnLocalRuntimes: async () => [
    { ...sample, local: { ...sample.local, online } },
    {
      ...sample,
      id: 'previous',
      provider: 'pi',
      label: 'External',
      local: { ...sample.local, engine: undefined },
    },
  ],
})
useDb({
  db: () => ({
    collection: () => ({ findOne: async () => null, updateOne: async () => ({ matchedCount: 1 }) }),
  }),
})
useCredentialOptions({ getAgentCredentialOptions: async () => options })
const app = new Hono().route('/agent', agent)
const teams = new Hono<{ Variables: TeamAuthVariables }>()

teams.use('*', async (c, next) => {
  c.set('teamId', teamId)
  c.set('userId', userId)
  await next()
})
registerAgentRuntimeRoutes(teams)
app.onError((error, c) =>
  c.json({ error: error.message }, error instanceof AppError ? error.status : 500),
)
const post = (body: unknown, token = 'app-token', url = '/agent/bots') =>
  app.request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  online = true
  shells.length = 0
})

test('an older client gets its original inventory and only the negotiated catalog adds the engine', async () => {
  for (const [suffix, included] of [
    ['', false],
    ['?mexericaEngine=2', false],
    ['?mexericaEngine=1', true],
  ] as const) {
    const response = await teams.request('/agent-runtimes' + suffix)

    expect(response.status).toBe(200)
    const result = (await response.json()) as { runtimes: LocalRuntimeInstance[] }

    expect(result.runtimes.some((entry) => entry.id === 'previous')).toBe(true)
    expect(result.runtimes.some((entry) => entry.id === id)).toBe(included)
  }
})
test('new Bots require an app session and an online engine on their own computer', async () => {
  online = false
  expect((await post(selected)).status).toBe(409)
  online = true
  expect((await post(selected, 'run-token')).status).toBe(403)
  expect((await post({ ...selected, agentRuntime: 'pi' })).status).toBe(409)
  expect((await post({ ...selected, runtimeId: undefined })).status).toBe(409)
  expect(shells).toEqual([])
  expect((await post(selected)).status).toBe(201)
  expect(shells).toMatchObject([
    { agentRuntime: ENGINE, runtimeId: id, runtimeLabel: 'Trusted label' },
  ])
})
test('a switch is app-only and cannot accept a command or path', async () => {
  const move = { teamId, runtimeId: id, fromRuntimeId: 'previous' }
  const url = '/agent/bots/bot/engine'

  expect((await post(move, 'run-token', url)).status).toBe(403)
  expect((await post({ ...move, path: 'other' }, 'app-token', url)).status).toBe(400)
})

test('recovery accepts only an explicit confirmation from the owner app', async () => {
  const url = '/agent/bots/bot/engine'
  const move = { teamId, runtimeId: id, fromRuntimeId: 'previous', recover: true }

  expect((await post(move, 'run-token', url)).status).toBe(403)
  expect((await post(move, 'app-token', url)).status).toBe(404)
  expect((await post({ ...move, recover: 'true' }, 'app-token', url)).status).toBe(400)
})
