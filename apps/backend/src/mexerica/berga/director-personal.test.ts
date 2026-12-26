import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test'

import * as local from '@/lib/claude-code-preview/local-runtime-catalog'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import * as catalog from '@/lib/claude-code-preview/runtime-catalog'

import * as defaults from '../default-model/store'
import { ENGINE } from '../engine/report'
import { useEnabledEngine } from '../engine/test-enabled'
import { bot, embedded, external, owner, teamId } from '../engine/test-installations'

import * as gateway from './autopilot-gateway'
import { classifyWithChain, modelDeps } from './director-model'
import { personalModels } from './director-personal'
import * as identity from './identity'

import type { ToollessClient } from '../own-ai-answer'

const scope = { teamId, userId: owner }
const model = 'deepseek/deepseek-v4.1-flash-1214'
const selected = { engine: ENGINE, runtimeId: embedded.id, model } as const
const candidate = {
  sessionId: 'task',
  taskTitle: 'Check local files',
  lastHumanMessageId: 'user-message',
  idleMinutes: 15,
  interrupted: false,
  excerpt: [],
}
const result = JSON.stringify({
  verdict: 'nudge',
  reasonCode: 'awaiting_confirmation',
  summary: 'The requested local check is ready.',
  suggestedReply: 'Run the requested checks.',
  confidence: 'high',
})

function connection() {
  const target = structuredClone(embedded)

  if (!target.local.engine) throw new Error('No local profile')
  target.local.engine.models = ['google/gemini-decision-2', model, 'sample', 'typesafe/jev-1.16']

  return target
}

const spies: { mockRestore: () => void }[] = []

function fixture() {
  const available = spyOn(catalog, 'listRuntimeInstances').mockResolvedValue([connection()])
  const endpoint = spyOn(local, 'resolveLocalRuntimeEndpoint').mockResolvedValue({
    runtimeId: embedded.id,
    url: 'ws://test.invalid/acp',
    authKey: 'fixture',
    provider: ENGINE,
  })
  const preset = spyOn(defaults, 'readTeamDefaultModel').mockResolvedValue(null)
  const berga = spyOn(identity, 'findBerga').mockResolvedValue(null)
  const cloud = spyOn(gateway, 'completeViaMexericaAi').mockResolvedValue(result)
  const prompt: ToollessClient['prompt'] = (_id, _text, delta) => {
    delta(result)

    return Promise.resolve({ stopReason: 'end_turn' })
  }
  const client = {
    initialize: mock(() =>
      Promise.resolve({
        agentCapabilities: {
          _meta: {
            'dev.openab/permissionRelay': true,
            'dev.openab/sessionAuthority': 2,
            'dev.openab/credentialRefresh': true,
            'ai.mexerica/toollessTurn': 1,
          },
        },
      } as Record<string, unknown>),
    ),
    createSession: mock(() => Promise.resolve({ sessionId: 'isolated' })),
    prompt: mock(prompt),
    closeSession: mock(() => Promise.resolve({})),
    cancel: mock(),
    close: mock(),
  }

  const connect = spyOn(OpenAbAcpClient, 'connect').mockResolvedValue(
    client as unknown as OpenAbAcpClient,
  )

  spies.push(available, endpoint, preset, berga, cloud, connect)

  return { available, endpoint, preset, berga, cloud, client }
}

describe('Director uses the existing personal connections', () => {
  useEnabledEngine()
  afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore()
  })

  test('lists just the signed-in owner’s live chat model choices', async () => {
    const { available, endpoint } = fixture()
    const missing = connection()
    const managed = connection()

    if (!managed.local.engine || !missing.local.engine) throw new Error('No local profile')
    managed.local.engine.kind = 'managed'
    missing.local.engine.profileMissing = true
    const localRows = [
      { ownerUserId: 'someone-else' },
      { online: false },
      { signedIn: false },
      { shared: { level: 'full' as const } },
      { probeError: 'unavailable' },
    ].map((fields) => ({ ...embedded, local: { ...embedded.local, ...fields } }))

    available.mockResolvedValue([...localRows, external, missing, managed, connection()])
    expect(await personalModels(scope)).toEqual([
      { runtimeId: embedded.id, label: embedded.label, models: ['sample', model] },
    ])
    expect(available).toHaveBeenCalledWith(teamId, owner, true)
    expect(endpoint).not.toHaveBeenCalled()
  })

  test('both passes open isolated sessions on the explicitly selected profile', async () => {
    const { client, endpoint, cloud, preset } = fixture()
    const classify = classifyWithChain([selected], 'Read only')

    expect((await classify(scope, candidate, 'en', { singlePass: false })).confidence).toBe('high')
    expect(endpoint).toHaveBeenCalledWith(teamId, embedded.id, owner, 'transport')
    expect(endpoint).toHaveBeenCalledTimes(2)
    expect(client.createSession).toHaveBeenCalledWith('/workspace', [], expect.any(String), {
      provider: ENGINE,
      env: { MEXERICA_TOOLLESS_TURN: '1', NUPHOS_TEAM_ID: teamId, NUPHOS_SESSION_ID: 'task' },
      defaults: { model },
    })
    expect(client.closeSession).toHaveBeenCalledTimes(2)
    expect(preset).not.toHaveBeenCalled()
    expect(cloud).not.toHaveBeenCalled()
  })

  test('an unavailable explicit model never picks another connection or leaks the prompt', async () => {
    const { client, endpoint, cloud } = fixture()

    for (const pick of [
      { ...selected, model: 'gone' },
      { ...selected, runtimeId: 'unknown' },
      { ...selected, model: 'typesafe/jev-1.16' },
    ]) {
      await expect(classifyWithChain([pick], '')(scope, candidate, 'en')).rejects.toThrow()
    }
    expect(modelDeps({ engine: ENGINE })).toBeNull()
    expect(endpoint).not.toHaveBeenCalled()
    expect(client.prompt).not.toHaveBeenCalled()
    expect(cloud).not.toHaveBeenCalled()
  })

  test('a removed model cannot receive the second pass', async () => {
    const { available, client, cloud } = fixture()

    available.mockResolvedValueOnce([connection()]).mockResolvedValue([])
    const classify = classifyWithChain([selected], 'Read only')

    await expect(classify(scope, candidate, 'en', { singlePass: false })).rejects.toThrow()
    expect(client.prompt).toHaveBeenCalledTimes(1)
    expect(cloud).not.toHaveBeenCalled()
  })

  test('an older engine with no tool isolation gets no text or replacement call', async () => {
    const { client, cloud } = fixture()

    client.initialize.mockResolvedValue({})
    const classify = classifyWithChain([selected, { engine: 'mexerica-ai' }], '')

    await expect(classify(scope, candidate, 'en')).rejects.toThrow()
    expect(client.createSession).not.toHaveBeenCalled()
    expect(client.prompt).not.toHaveBeenCalled()
    expect(cloud).not.toHaveBeenCalled()
  })

  test('an OpenCode default reuses only its own paired embedded profile', async () => {
    const { available, preset, client, cloud } = fixture()

    preset.mockResolvedValue({ runtimeId: external.id, model: 'nuphos-custom/sample' })
    available.mockResolvedValue([external, connection()])
    const classify = classifyWithChain([{ engine: 'berga' }], '')

    await classify(scope, candidate, 'en')
    expect(client.createSession).toHaveBeenCalledWith(
      '/workspace',
      [],
      expect.any(String),
      expect.objectContaining({ provider: ENGINE, defaults: { model: 'sample' } }),
    )
    expect(cloud).not.toHaveBeenCalled()
    const unrelated = connection()

    if (!unrelated.local.engine) throw new Error('No local profile')
    unrelated.local.engine.sourceInstanceId = 'another'
    available.mockResolvedValue([external, unrelated])
    await classify(scope, candidate, 'en')
    expect(cloud).toHaveBeenCalledTimes(1)
    expect(client.prompt).toHaveBeenCalledTimes(1)
  })

  test('no selection uses the team default, then Berga, then the previous gateway', async () => {
    const { preset, berga, client, cloud } = fixture()

    berga.mockResolvedValue({
      ...bot('berga'),
      agentRuntime: ENGINE,
      runtimeId: embedded.id,
      claudeCodePreview: undefined,
      initialSessionConfig: { model: 'sample' },
    })
    preset.mockResolvedValueOnce({ runtimeId: embedded.id, model })
    const classify = classifyWithChain([{ engine: 'berga' }], '')

    for (const expected of [model, 'sample']) {
      await classify(scope, candidate, 'en')
      expect(client.createSession).toHaveBeenLastCalledWith(
        '/workspace',
        [],
        expect.any(String),
        expect.objectContaining({ defaults: { model: expected } }),
      )
    }
    expect(cloud).not.toHaveBeenCalled()
    berga.mockResolvedValue(null)
    await classify(scope, candidate, 'en')
    expect(cloud).toHaveBeenCalledTimes(1)
    expect(client.prompt).toHaveBeenCalledTimes(2)
  })
})
