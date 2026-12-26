import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { setConversationAvatar } from '@/lib/agent/db/maintenance'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { AppError } from '@/lib/errors'
import { options } from '@/lib/test/credential-options-fixture'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLocalRuntimeCatalog } from '@/lib/test/doubles/local-runtime-catalog'
import { useSlackAgentBot } from '@/lib/test/doubles/slack-agent-bot'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { agent } from '@/routes/agent/router'
import { registerAgentRuntimeRoutes } from '@/routes/teams/agent-runtimes'
import { readTeamDefaultModel } from '@/mexerica/default-model/store'

import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'
import { bot } from './test-installations'

import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { TeamAuthVariables } from '@/middleware/auth'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const userId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const deviceId = 'device'
const instanceId = 'engine-61e90c5b-1c7d-4ed1-946a-8818dd75278a'
const id = localRuntimeId({ userId, deviceId, provider: ENGINE, instanceId })
const selected = {
  teamId,
  runtimeId: id,
  agentRuntime: ENGINE,
  runtimeLabel: 'Forged label',
} as const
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
const stored = { ...bot('saved'), ...selected, userId, claudeCodePreview: undefined }
let memory = portabilityDb()
let online = true
let visible: string[] | undefined
const shells: unknown[] = []

useIdentity({
  authenticateToken: async (token: string) => ({
    user: { id: userId },
    sessionId: 'fixture',
    agentRun: token === 'run-token',
  }),
  getTeamMembership: async () => ({ role: 'EDITOR' }),
})
useSlackAgentBot({ getSlackAgentThreadBySessionId: () => Promise.resolve(null) })
useAgentDb({
  syncConversationTranscript: (data) => {
    shells.push(data)

    return Promise.resolve({ isNew: true })
  },
  upsertConversationShell: async (data) => {
    shells.push(data)

    return { isNew: true }
  },
})
useLocalRuntimeCatalog({
  resolveLocalRuntimeEndpoint: (_team, runtimeId) =>
    Promise.resolve({ runtimeId, provider: ENGINE }),
  listOwnLocalRuntimes: async () => [
    {
      ...sample,
      local: {
        ...sample.local,
        online,
        engine: { ...sample.local.engine!, ...(visible && { models: visible }) },
      },
    },
    {
      ...sample,
      id: 'previous',
      provider: 'pi',
      label: 'External',
      local: { ...sample.local, engine: undefined },
    },
  ],
})
useDb({ db: () => memory })
useCredentialOptions({ getAgentCredentialOptions: async () => options })
const app = new Hono().route('/agent', agent)
const teams = new Hono<{ Variables: TeamAuthVariables }>()

teams.use('*', async (c, next) => {
  c.set('teamId', teamId)
  c.set('userId', userId)
  await next()
})
registerAgentRuntimeRoutes(teams)
teams.onError((error, c) =>
  c.json({ error: error.message }, error instanceof AppError ? error.status : 500),
)
app.onError((error, c) =>
  c.json({ error: error.message }, error instanceof AppError ? error.status : 500),
)
const request = (body: unknown, token = 'app-token', url = '/agent/bots', method = 'POST') =>
  app.request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

useEnabledEngine()
beforeEach(() => {
  memory = portabilityDb()
  online = true
  visible = undefined
  shells.length = 0
})

test('a new Bot starts on a visible model, and an empty list never chooses a hidden model', async () => {
  visible = ['alternate']
  expect((await request(selected)).status).toBe(201)
  expect(shells.at(-1)).toMatchObject({ runtimeId: id, initialModel: 'alternate' })
  visible = []
  expect((await request(selected)).status).toBe(409)
  expect(shells).toHaveLength(1)
})

test.each([
  { choice: selected, expectedModel: 'team-model' },
  { choice: { teamId, runtimeId: 'previous', agentRuntime: 'pi' }, expectedModel: undefined },
])(
  'the saved team model applies only to a new Bot on its connection ($choice.agentRuntime)',
  async ({ choice, expectedModel }) => {
    visible = ['sample', 'team-model']
    const preset = { runtimeId: id, model: 'team-model' }

    await agentConversations().insertOne({
      ...stored,
      initialSessionConfig: { model: 'explicit-model' },
    })
    await memory.collection('mexerica_team_default_models').insertOne({ _id: teamId, ...preset })
    expect(await readTeamDefaultModel(teamId)).toEqual(preset)
    expect(await readTeamDefaultModel('another-team')).toBeNull()

    expect((await request(choice)).status).toBe(201)
    expect(shells.at(-1)).toMatchObject({ runtimeId: choice.runtimeId })
    if (expectedModel) expect(shells.at(-1)).toMatchObject({ initialModel: expectedModel })
    else expect(shells.at(-1)).not.toHaveProperty('initialModel')
    expect(await agentConversations().findOne({ sessionId: 'saved' })).toMatchObject({
      initialSessionConfig: { model: 'explicit-model' },
    })
  },
)

test('disabled servers reject direct placement, switches and saved sessions without fallback', async () => {
  config.mexericaEngineEnabled = false
  const capabilities = await app.request('/agent/bots/capabilities', {
    headers: { authorization: 'Bearer app-token' },
  })
  const body = await capabilities.json()

  expect(body).toMatchObject({ roleAvatars: true })
  expect(body).not.toHaveProperty('mexericaEngine')
  expect(body).not.toHaveProperty('mexericaEnginePlatforms')
  expect(body).not.toHaveProperty('mexericaEngineProfileSwitch')
  const result = await teams.request('/agent-runtimes?mexericaEngine=1')
  const catalog = (await result.json()) as { runtimes: LocalRuntimeInstance[] }

  expect(catalog.runtimes.map((entry) => entry.id)).toEqual(['previous'])
  for (const route of ['models', 'status', 'metrics', 'files', 'files/content'])
    expect((await teams.request(`/agent-runtimes/${id}/${route}`)).status).toBe(404)
  expect((await request(selected)).status).toBe(409)
  expect((await request({ teamId, runtimeId: id })).status).toBe(409)
  const move = { teamId, runtimeId: id, fromRuntimeId: 'previous' }

  expect((await request(move, 'app-token', '/agent/bots/bot/engine')).status).toBe(409)
  await agentConversations().insertOne({ ...stored })
  for (const purpose of ['transport', 'control', 'steer'] as const)
    await expect(resolveConversationChatRuntime(teamId, stored, { purpose })).rejects.toThrow()
  const chat = await request({ messages, teamId, id: 'saved' }, 'app-token', '/agent/chat')

  expect(chat.status).toBe(409)
  expect(shells).toEqual([])
  expect(await agentConversations().findOne({ sessionId: 'saved' })).toMatchObject(selected)
})

test.each(['opencode', 'pi'])(
  'disabled servers still create %s Bots selected by an older client',
  async (agentRuntime) => {
    config.mexericaEngineEnabled = false
    const previous = { teamId, runtimeId: 'previous', agentRuntime }

    expect((await request(previous)).status).toBe(201)
    expect(shells.at(-1)).toMatchObject({ agentRuntime, runtimeId: 'previous' })
  },
)

test('an older client gets its original inventory and only the negotiated catalog adds the engine', async () => {
  const capabilities = await app.request('/agent/bots/capabilities', {
    headers: { authorization: 'Bearer app-token' },
  })

  expect(await capabilities.json()).toMatchObject({
    mexericaEngine: 1,
    mexericaEngineProfileSwitch: 1,
  })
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
  expect((await request(selected)).status).toBe(409)
  online = true
  expect((await request(selected, 'run-token')).status).toBe(403)
  expect((await request({ ...selected, agentRuntime: 'pi' })).status).toBe(409)
  expect((await request({ ...selected, runtimeId: undefined })).status).toBe(409)
  expect(shells).toEqual([])
  expect((await request(selected)).status).toBe(201)
  expect(shells).toMatchObject([
    { agentRuntime: ENGINE, runtimeId: id, runtimeLabel: 'Trusted label' },
  ])
})
test('a switch is app-only and cannot accept a command or path', async () => {
  const move = { teamId, runtimeId: id, fromRuntimeId: 'previous' }
  const url = '/agent/bots/bot/engine'

  expect((await request(move, 'run-token', url)).status).toBe(403)
  expect((await request({ ...move, path: 'other' }, 'app-token', url)).status).toBe(400)
})

test('recovery accepts only an explicit confirmation from the owner app', async () => {
  const url = '/agent/bots/bot/engine'
  const move = { teamId, runtimeId: id, fromRuntimeId: 'previous', recover: true }

  expect((await request(move, 'run-token', url)).status).toBe(403)
  expect((await request(move, 'app-token', url)).status).toBe(404)
  expect((await request({ ...move, recover: 'true' }, 'app-token', url)).status).toBe(400)
})

const messages = [{ id: 'm', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }]
const workspace = { kind: 'folder' as const, path: '/project' }

test('a chat starts on a saved Bot and keeps its selected engine', async () => {
  const routed = await resolveConversationChatRuntime(teamId, stored)

  expect(routed).toMatchObject({ runtime: ENGINE, runtimeId: id, endpoint: { engineKind: 'card' } })
  for (const conversation of [
    null,
    { ...stored, avatar: undefined },
    { ...stored, kind: 'channel' as const },
    { ...stored, workspace: { ...workspace, runtimeId: id } },
    { ...stored, agentRuntime: undefined, runtimeId: undefined },
  ]) {
    await expect(
      resolveConversationChatRuntime(teamId, conversation, { runtimeId: id, userId }),
    ).rejects.toMatchObject({ status: 409 })
  }
})

test('a session control request can resolve the stored Bot without an avatar in the request', async () => {
  const address = {
    sessionId: stored.sessionId,
    userId,
    runtimeId: id,
    agentRuntime: ENGINE,
  } as const

  await expect(
    resolveConversationChatRuntime(teamId, address, { purpose: 'control' }),
  ).rejects.toMatchObject({ status: 409 })
  await agentConversations().insertOne({ ...stored })
  const routed = await resolveConversationChatRuntime(teamId, address, { purpose: 'control' })

  expect(routed).toMatchObject({ runtime: ENGINE, runtimeId: id })
})

test('the Task composer keeps folder selection separate from Bot placement', async () => {
  await agentConversations().insertOne({ ...stored })
  for (const fields of [
    { ...selected, id: 'new' },
    { runtimeId: id, id: 'new', workspace },
    { id: 'saved', workspace },
  ]) {
    const response = await request({ messages, teamId, ...fields }, 'app-token', '/agent/chat')

    expect(response.status).toBe(409)
  }
  expect(shells).toEqual([])
})

test('a Bot keeps its face until its owner chooses another runtime', async () => {
  await agentConversations().insertOne({ ...stored })
  const url = '/agent/conversations/saved/avatar'
  const response = await request({ teamId, avatar: null }, 'app-token', url, 'PATCH')

  expect(response.status).toBe(409)
  expect(await agentConversations().findOne({ sessionId: 'saved' })).toMatchObject({
    avatar: stored.avatar,
  })
})

test('a change of runtime before the avatar update takes effect keeps the Bot intact', async () => {
  await agentConversations().insertOne({ ...stored })
  expect(await setConversationAvatar('saved', null, userId)).toBe(false)
  expect(await setConversationAvatar('saved', 'base', userId)).toBe(true)
})

test('transcript imports use Task runtimes, including on subsequent chunks', async () => {
  await agentConversations().insertOne({ ...stored })
  for (const [session, target] of [
    ['new', { runtimeId: id }],
    ['new', { agentRuntime: ENGINE }],
    ['saved', { baseIndex: stored.messageCount }],
  ] as const) {
    const response = await request(
      { messages, teamId, import: true, ...target },
      'app-token',
      `/agent/conversations/${session}/transcript`,
      'PUT',
    )

    expect(response.status).toBe(409)
  }
  expect(shells).toEqual([])
})

test('ordinary client snapshots keep the server copy of the Bot conversation', async () => {
  await agentConversations().insertOne({ ...stored })
  const response = await request(
    { ...selected, messages },
    'app-token',
    '/agent/conversations/saved/transcript',
    'PUT',
  )

  expect(await response.json()).toMatchObject({ ok: true, skipped: 'server_authoritative' })
  expect(shells).toEqual([])
})
