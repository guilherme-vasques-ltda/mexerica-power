import '@/routes/agent'

import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLocalRuntimeCatalog } from '@/lib/test/doubles/local-runtime-catalog'
import { useModels } from '@/lib/test/doubles/models'
import { useRedis } from '@/lib/test/doubles/redis'
import { createFakeInstructionsCollection } from '@/lib/test/fake-instructions-collection'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { agent } from '@/routes/agent/router'
import { createAgentRun } from '@/routes/agent/run-registry'

import { useEnabledEngine } from './test-enabled'
import { ENGINE } from './report'
import { bot, embedded } from './test-installations'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

useEnabledEngine()

const userId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const teamId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const guest = 'cccccccccccccccccccccccc'
const sessionId = 'test-bot'
const { instanceId, deviceId } = embedded.local
const runtimeId = localRuntimeId({ provider: ENGINE, userId, deviceId, instanceId })
const folder = 'ce70af35-0880-43df-bf7f-49fa8aa411ff'
const body = { teamId, runtimeId, folder, version: 1 as const }
const row = { ...bot(sessionId), userId, teamId, runtimeId, agentRuntime: ENGINE }
const device: AgentDevice = {
  userId,
  deviceId,
  label: 'Desktop',
  allowLocalExec: false,
  platform: 'linux',
  createdAt: new Date(),
  updatedAt: new Date(),
}
const local: LocalRuntimeInstance = {
  ...embedded,
  id: runtimeId,
  local: { ...embedded.local, ownerUserId: userId },
}
const flag = config.agent.engineWorkspaceTest
let memory = portabilityDb()

useDb({ db: () => memory })
useModels({ agentInstructions: () => createFakeInstructionsCollection() })
useRedis({ redisEnabled: () => false, withRedis: async () => null })
useIdentity({
  authenticateToken: async (token: string) => ({
    user: { id: token === 'guest' ? guest : userId },
    sessionId: 'fixture',
    agentRun: token === 'agent',
  }),
  getTeamMembership: async (_, candidate) => (candidate === teamId ? { role: 'EDITOR' } : null),
})
const devices = useAgentDeviceStore({ getAgentDevice: async () => device })
const catalog = useLocalRuntimeCatalog({ listOwnLocalRuntimes: async () => [local] })
const app = new Hono().route('/agent', agent)

app.onError((error, c) =>
  c.json({ error: error.message }, error instanceof AppError ? error.status : 500),
)
const select = (input: unknown = body, token = 'owner') =>
  app.request(`/agent/bots/${sessionId}/engine/workspace`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
const capabilities = async () =>
  (
    await app.request('/agent/bots/capabilities', {
      headers: { authorization: 'Bearer owner' },
    })
  ).json()
const stored = () => memory.rows('agent_conversations')[0]

beforeEach(() => {
  config.agent.engineWorkspaceTest = true
  memory = portabilityDb()
  memory.rows('agent_conversations').push(structuredClone(row))
})
afterEach(() => {
  config.agent.engineWorkspaceTest = flag
})

test('the legacy capabilities and chat grant omit workspace while disabled, even for a saved selection', async () => {
  expect((await select()).status).toBe(200)
  config.agent.engineWorkspaceTest = false
  expect(await capabilities()).toHaveProperty('mexericaEngine', 1)
  expect(await capabilities()).not.toHaveProperty('mexericaEngineWorkspace')
  expect((await select()).status).toBe(404)
  expect(await prepare()).not.toHaveProperty('workspace')
  expect(stored()?.mexericaEngineWorkspace).toHaveProperty('folder', folder)
})

test('the app selects a UUID, negotiates v1/v2 and revokes a saved selection while offline', async () => {
  expect(await capabilities()).toHaveProperty('mexericaEngineWorkspace', 2)
  expect(await prepare()).not.toHaveProperty('workspace')
  for (const version of [1, 2] as const) {
    const response = await select({ ...body, version })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ folder, version })
    expect(stored()?.mexericaEngineWorkspace).toEqual({
      runtimeId,
      folder,
      version,
      revision: expect.any(String),
    })
    expect((await prepare())?.workspace).toEqual({
      version,
      folder,
      turn: 'turn',
      tools:
        version === 1
          ? ['read', 'ls', 'find', 'grep']
          : ['read', 'ls', 'find', 'grep', 'edit', 'write'],
      hash: expect.stringMatching(/^[a-f0-9]{64}$/u),
    })
  }
  catalog({ listOwnLocalRuntimes: async () => [] })
  expect(await (await select({ ...body, folder: null, version: 2 })).json()).toEqual({
    folder: null,
    version: 2,
  })
  expect(stored()).not.toHaveProperty('mexericaEngineWorkspace')
  expect(await prepare()).not.toHaveProperty('workspace')
})

test('terminal requires its own test flag and cannot be inferred from file access', async () => {
  const saved = config.agent.engineTerminalTest

  try {
    config.agent.engineTerminalTest = true
    expect(await capabilities()).toHaveProperty('mexericaEngineWorkspace', 3)
    expect((await select({ ...body, version: 2 })).status).toBe(200)
    expect((await prepare())?.workspace?.tools).toEqual([
      'read',
      'ls',
      'find',
      'grep',
      'edit',
      'write',
    ])
    expect((await select({ ...body, version: 3 })).status).toBe(200)
    expect((await prepare())?.workspace?.tools).toEqual([
      'read',
      'ls',
      'find',
      'grep',
      'edit',
      'write',
      'bash',
    ])
    config.agent.engineTerminalTest = false
    expect(await prepare()).not.toHaveProperty('workspace')
    expect((await select({ ...body, folder: null, version: 3 })).status).toBe(200)
  } finally {
    config.agent.engineTerminalTest = saved
  }
})

test('resources require explicit selection and do not upgrade the terminal capability of older clients', async () => {
  const { engineResourcesTest, engineTerminalTest } = config.agent
  const selection = { ...body, version: 4 }

  try {
    config.agent.engineResourcesTest = false
    config.agent.engineTerminalTest = true
    expect(await capabilities()).not.toHaveProperty('mexericaEngineResources')
    expect((await select(selection)).status).toBe(400)
    config.agent.engineResourcesTest = true
    expect(await capabilities()).toMatchObject({
      mexericaEngineWorkspace: 3,
      mexericaEngineResources: 1,
    })
    expect((await select(selection, 'agent')).status).toBe(403)
    expect((await select(selection, 'guest')).status).toBe(404)
    expect((await select(selection)).status).toBe(200)
    expect(stored()?.mexericaEngineWorkspace).toHaveProperty(
      'connectorDigest',
      expect.stringMatching(/^[a-f0-9]{64}$/u),
    )
    expect((await prepare())?.workspace?.tools).toEqual([
      'list_resources',
      'call_connector',
      'read_skill',
      'run_skill_script',
    ])
    expect(await prepare({ origin: 'trigger' })).not.toHaveProperty('workspace')
    expect(await prepare({ signedIn: false })).not.toHaveProperty('workspace')
    config.agent.engineResourcesTest = false
    expect(await prepare()).not.toHaveProperty('workspace')
    expect((await select({ ...selection, folder: null })).status).toBe(200)
  } finally {
    Object.assign(config.agent, { engineResourcesTest, engineTerminalTest })
  }
})

test('the route refuses other accounts, agent tokens, invalid teams, paths and unexpected fields', async () => {
  expect((await select(body, 'guest')).status).toBe(404)
  expect((await select(body, 'agent')).status).toBe(403)
  expect((await select({ ...body, teamId: guest })).status).toBe(403)
  expect((await select({ ...body, runtimeId: runtimeId.replace(userId, guest) })).status).toBe(404)
  for (const input of [
    { ...body, folder: '/home/project' },
    { ...body, path: '/home/project' },
    { ...body, folder: undefined },
    { ...body, version: '2' },
    { ...body, version: 3 },
    { ...body, version: undefined },
    { ...body, mode: 'full' },
  ])
    expect((await select(input)).status).toBe(400)
  expect(stored()).not.toHaveProperty('mexericaEngineWorkspace')
})

test('a screen offer is isolated from files and requires a live eligible Mac for the whole turn', async () => {
  const { engineScreenTest, engineMacWorkspaceTest } = config.agent
  const input = { ...body, version: 5 }

  try {
    config.agent.engineScreenTest = false
    config.agent.engineMacWorkspaceTest = true
    expect(await capabilities()).not.toHaveProperty('mexericaEngineScreen')
    expect((await select(input)).status).toBe(400)
    config.agent.engineScreenTest = true
    expect((await select(input)).status).toBe(409)
    devices({ getAgentDevice: async () => ({ ...device, platform: 'darwin' }) })
    expect(await capabilities()).toHaveProperty('mexericaEngineScreen', 1)
    expect((await select(input, 'agent')).status).toBe(403)
    expect((await select(input)).status).toBe(200)
    expect((await prepare())?.workspace?.tools).toEqual(['local_cua'])
    expect(await prepare({ origin: 'trigger' })).not.toHaveProperty('workspace')
    expect(await prepare({ actorUserId: guest })).not.toHaveProperty('workspace')
    devices()
    expect(await prepare()).not.toHaveProperty('workspace')
    config.agent.engineScreenTest = false
    expect((await select({ ...input, folder: null })).status).toBe(200)
  } finally {
    Object.assign(config.agent, { engineScreenTest, engineMacWorkspaceTest })
    devices()
  }
})

test('a local Mac requires its own test permission and immediately loses access when it is removed', async () => {
  const original = config.agent.engineMacWorkspaceTest

  try {
    devices({ getAgentDevice: async () => ({ ...device, platform: 'darwin' }) })
    config.agent.engineMacWorkspaceTest = false
    expect((await select()).status).toBe(409)
    config.agent.engineMacWorkspaceTest = true
    expect((await select({ ...body, version: 2 })).status).toBe(200)
    expect((await prepare())?.workspace?.version).toBe(2)
    config.agent.engineMacWorkspaceTest = false
    expect(await prepare()).not.toHaveProperty('workspace')
  } finally {
    config.agent.engineMacWorkspaceTest = original
    devices()
  }
})

test('only a live Linux Desktop runtime owned by the account is eligible, in Automatic mode', async () => {
  for (const change of [
    { online: false },
    { signedIn: false },
    { shared: { level: 'full' as const } },
    { box: { provider: 'instabox' as const } },
    { engine: { ...local.local.engine!, vps: true as const } },
    { engine: { ...local.local.engine!, origin: 'external' as const } },
  ]) {
    catalog({
      listOwnLocalRuntimes: async () => [{ ...local, local: { ...local.local, ...change } }],
    })
    expect((await select()).status).toBe(409)
  }
  catalog()
  for (const change of [
    { platform: 'darwin' },
    { platform: 'win32' },
    { credentialHash: 'fixture' },
  ]) {
    devices({ getAgentDevice: async () => ({ ...device, ...change }) })
    expect((await select()).status).toBe(409)
  }
  devices()
  await setSessionBypass(sessionId, userId, true)
  expect((await select()).status).toBe(409)
  await setSessionBypass(sessionId, userId, false)
  expect((await select()).status).toBe(200)
  await expect(setSessionBypass(sessionId, userId, true)).rejects.toThrow('Automatic mode')
})

const post = (senderId = userId, type = 'user'): PreviewChatTurnArgs['messages'] => [
  {
    id: 'owner-message',
    role: 'user',
    parts: [{ type: 'text', text: 'Please check the project.' }],
    metadata: {
      version: 1,
      source: 'nuphos',
      sender: { type, id: senderId, displayName: 'Sender' },
      sentAt: new Date().toISOString(),
    },
  },
]

async function prepare(change: Partial<PreviewChatTurnArgs> = {}) {
  const run = createAgentRun(userId, sessionId, 'stream')
  const prepared = await preparePreviewTurn(
    {
      userId,
      teamId,
      sessionId,
      run,
      actorUserId: userId,
      origin: 'user',
      humanTurn: true,
      signedIn: true,
      privateAppTurn: true,
      locale: 'pt-BR',
      endpoint: { url: 'test', authKey: 'test', runtimeId, provider: ENGINE },
      messages: post(),
      firstMessage: 'Please check the project.',
      ...change,
    },
    'turn',
  )

  return prepared.accessOptions.engine
}

test('only the owner’s fresh private app send gets an offer; actor fallback is never enough', async () => {
  expect((await select()).status).toBe(200)
  const first = await prepare()

  expect(first).toHaveProperty('workspace.folder', folder)
  expect((await prepare())?.workspaceStamp).not.toBe(first?.workspaceStamp)
  for (const change of [
    { actorUserId: guest, messages: post(guest) },
    { actorUserId: undefined },
    { signedIn: false },
    { humanTurn: false },
    { origin: 'trigger' as const },
    { scheduledTriggerId: 'schedule' },
    { privateAppTurn: false },
    { messages: post(userId, 'agent') },
    { messages: post(guest) },
    { resume: {} },
  ])
    expect(await prepare(change)).not.toHaveProperty('workspace')
})
