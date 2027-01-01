import { afterEach, beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { withMexericaAiModels } from '@/mexerica/pi-mexerica-ai'
import { serializeConversationForViewer } from '@/routes/agent/conversation-view'

import { choosePi, piMove } from './pi-move'
import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'
import { bot, deviceId, embedded, external, installation, owner } from './test-installations'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { NuphosUser } from '@/lib/identity'

useEnabledEngine()
beforeEach(() => {
  config.mexericaEnginePiMove = true
})
afterEach(() => {
  config.mexericaEnginePiMove = false
})

const engine = installation(ENGINE)

engine.local.engine = {
  origin: 'embedded',
  version: '1.8.0',
  kind: 'managed',
  model: 'first',
  models: ['first', 'second'],
}
const pi: LocalRuntimeInstance = {
  ...external,
  id: localRuntimeId({ userId: owner, deviceId, provider: 'pi' }),
  provider: 'pi',
  label: 'Pi',
  local: { ...external.local, instanceId: undefined, engine: undefined, mexericaAi: true },
}
const models = async () => withMexericaAiModels({ models: [] }, ['first', 'second'])
const onEngine = (model?: string): AgentConversation => ({
  ...bot('first'),
  agentRuntime: ENGINE,
  runtimeId: engine.id,
  claudeCodePreview: undefined,
  ...(model ? { initialSessionConfig: { model } } : {}),
})
const onPi = (extra: Partial<AgentConversation> = {}): AgentConversation => ({
  ...bot('first'),
  agentRuntime: 'pi',
  runtimeId: pi.id,
  claudeCodePreview: undefined,
  mexericaPiMove: { runtimeId: engine.id, config: { model: 'second' } },
  ...extra,
})

test('only the engine and Pi are this pair', () => {
  expect(piMove(engine.id, pi.id)).toBe('to-pi')
  expect(piMove(pi.id, engine.id)).toBe('to-engine')
  expect(piMove(external.id, engine.id)).toBeUndefined()
  expect(piMove(external.id, pi.id)).toBeUndefined()
})

test('the switch turned off refuses the way there and still allows the way back', async () => {
  config.mexericaEnginePiMove = false
  await expect(choosePi(onEngine('second'), engine, pi, models)).rejects.toMatchObject({
    code: 'engine_unavailable',
  })
  expect((await choosePi(onPi(), pi, engine, models)).config).toEqual({ model: 'second' })
})

test('the Agent keeps the model it had, picked or not, and is refused where Pi lacks it', async () => {
  expect((await choosePi(onEngine('second'), engine, pi, models)).config).toEqual({
    model: 'mexerica-ai/second',
  })
  expect((await choosePi(onEngine(), engine, pi, models)).config).toEqual({
    model: 'mexerica-ai/first',
  })
  await expect(
    choosePi(onEngine('second'), engine, pi, async () =>
      withMexericaAiModels({ models: [] }, ['first']),
    ),
  ).rejects.toMatchObject({ code: 'model_not_offered' })
})

test('a connection with a key of its own never moves to another credential', async () => {
  await expect(
    choosePi({ ...onEngine('sample'), runtimeId: embedded.id }, embedded, pi, models),
  ).rejects.toMatchObject({ code: 'engine_key_not_in_pi' })
})

test('the way back takes the model in use, or the one it had when only Pi has the current one', async () => {
  const back = (model: string) =>
    choosePi(onPi({ initialSessionConfig: { model } }), pi, engine, models)

  expect((await back('mexerica-ai/first')).config).toEqual({ model: 'first' })
  expect((await back('anthropic/other')).config).toEqual({ model: 'second' })
  const without = structuredClone(engine)

  without.local.engine!.models = ['third']
  await expect(choosePi(onPi(), pi, without, models)).rejects.toMatchObject({
    code: 'model_not_offered',
  })
  await expect(
    choosePi(onPi({ mexericaPiMove: undefined }), pi, engine, models),
  ).rejects.toMatchObject({ code: 'engine_unavailable' })
})

test('Pi has to be ready with Mexerica AI, on the same computer and of the same owner', async () => {
  const elsewhere = localRuntimeId({ userId: owner, deviceId: 'other', provider: 'pi' })

  for (const target of [
    { ...pi, local: { ...pi.local, mexericaAi: undefined } },
    { ...pi, local: { ...pi.local, online: false } },
    { ...pi, local: { ...pi.local, signedIn: false } },
    { ...pi, local: { ...pi.local, ownerUserId: 'other' } },
    { ...pi, id: elsewhere, local: { ...pi.local, deviceId: 'other' } },
  ])
    await expect(choosePi(onEngine('first'), engine, target, models)).rejects.toMatchObject({
      code: 'engine_unavailable',
    })
})

test('what the way back keeps is never sent to an app', () => {
  const user = { id: owner } as NuphosUser

  expect(serializeConversationForViewer(onPi(), user, new Map(), null, 'owner')).not.toHaveProperty(
    'mexericaPiMove',
  )
})
