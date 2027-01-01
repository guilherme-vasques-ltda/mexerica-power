import { afterEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { defaultConversationRuntimeId } from '@/lib/claude-code-preview/runtime-routing'
import { mexericaBotCapabilities } from '@/mexerica/default-model/apply'
import { createMessageQueueRoutes } from '@/mexerica/message-queue-routes'

import { choosePi } from './pi-move'
import { piOn, piOnFor, startsUnasked } from './pi-switch'
import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'
import { bot, deviceId, external, installation, owner } from './test-installations'

import type { AgentConversation } from '@/lib/agent/db'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

useEnabledEngine()
const saved = config.mexericaEngineRemoval

afterEach(() => {
  config.mexericaEngineRemoval = saved
})

const own = (id: string, provider: string, local: object = {}) =>
  ({
    id,
    provider,
    status: 'active',
    kind: 'local',
    local: { online: true, signedIn: true, ownerUserId: 'me', ...local },
  }) as unknown as RuntimeInstance
/** The route an app reads the switch from. */
const announced = async () => {
  const routes = createMessageQueueRoutes(
    () => ({ queueFirst: false, reorder: false }),
    () => false,
    () => false,
  )

  return (await (await routes.request('/mexerica-queue/capabilities')).json()) as object
}
const openCode = own('oc', 'opencode')
const pi = own('pi', 'pi')
const boxOpenCode = own('box-oc', 'opencode', { box: {}, deviceId: 'box' })
const pick = (rows: RuntimeInstance[], options = {}) =>
  defaultConversationRuntimeId(rows, 'me', options)

describe('the switch is off by default', () => {
  test('nothing new is announced and no move is offered by it', async () => {
    expect(config.mexericaEngineRemoval).toBe(false)
    expect(await announced()).not.toHaveProperty('mexericaEngineRemoval')
    expect([config.mexericaPi, piOn(), await piOnFor('me')]).toEqual(['off', false, false])
  })

  test('each position of the switch for Pi, and a word it does not know', () => {
    const at = (position: string) => {
      config.mexericaPi = position

      return [piOn('pilot'), piOn('other'), piOn()]
    }

    config.mexericaPiTeams = ['pilot']
    try {
      expect(at('off')).toEqual([false, false, false])
      expect(at('teams')).toEqual([true, false, false])
      expect(at('everyone')).toEqual([true, true, true])
      expect(at('sim')).toEqual([false, false, false])
    } finally {
      config.mexericaPi = 'off'
      config.mexericaPiTeams = []
    }
  })

  test('a new Agent starts unasked on a Pi the person installed, not on the app’s', () => {
    const allowed = [pi, own('pi', 'pi', { modelOff: true }), own('pi', 'pi', { mexericaAi: true })]

    expect(allowed.map(startsUnasked('team'))).toEqual([true, false, false])
    config.mexericaPi = 'everyone'
    try {
      expect(allowed.map(startsUnasked('team'))).toEqual([true, true, true])
    } finally {
      config.mexericaPi = 'off'
    }
  })

  test('OpenCode is still picked as before', () => {
    expect(pick([openCode, pi])).toBe('oc')
    expect(pick([boxOpenCode, pi])).toBe('box-oc')
    expect(pick([openCode, pi], { openCodeLast: false })).toBe('oc')
  })
})

describe('the switch on', () => {
  test('an older app still finds the engine it knows, beside the new key', async () => {
    config.mexericaEngineRemoval = true

    expect(await announced()).toMatchObject({ mexericaEngineRemoval: 1 })
    expect(mexericaBotCapabilities()).toMatchObject({ mexericaEngine: 1 })
  })

  test('an OpenCode nobody used gives way to another agent of its computer', () => {
    const on = { openCodeLast: true }

    expect(pick([openCode, pi], on)).toBe('pi')
    expect(pick([boxOpenCode, own('box-pi', 'pi', { box: {}, deviceId: 'box' })], on)).toBe(
      'box-pi',
    )
  })

  test('and never sends the work to another computer', () => {
    const on = { openCodeLast: true }
    const mine = own('oc', 'opencode', { deviceId: 'mine' })
    const theirs = own('codex', 'codex', {
      ownerUserId: 'teammate',
      deviceId: 'theirs',
      addedBy: { userId: 'me' },
    })

    expect(pick([boxOpenCode, own('pi', 'pi', { deviceId: 'mine' })], on)).toBe('box-oc')
    expect(pick([boxOpenCode, theirs], on)).toBe('box-oc')
    expect(pick([mine, theirs], on)).toBe('oc')
    expect(pick([mine, theirs, own('pi', 'pi', { deviceId: 'mine' })], on)).toBe('pi')
  })

  test('OpenCode stays for whoever used or asked for it, or has nothing else', () => {
    expect(pick([openCode, pi], { openCodeLast: true, recentIds: ['oc'] })).toBe('oc')
    expect(pick([openCode, pi], { openCodeLast: true, provider: 'opencode' })).toBe('oc')
    expect(pick([openCode], { openCodeLast: true })).toBe('oc')
    expect(pick([boxOpenCode], { openCodeLast: true })).toBe('box-oc')
  })

  test('the way to Pi opens without its own switch', async () => {
    config.mexericaEngineRemoval = true
    const engine = installation(ENGINE)

    engine.local.engine = { origin: 'embedded', version: '1.8.0', kind: 'managed', model: 'first' }
    const target: LocalRuntimeInstance = {
      ...external,
      id: localRuntimeId({ userId: owner, deviceId, provider: 'pi' }),
      provider: 'pi',
      local: { ...external.local, instanceId: undefined, engine: undefined, mexericaAi: true },
    }
    const onEngine: AgentConversation = {
      ...bot('first'),
      agentRuntime: ENGINE,
      runtimeId: engine.id,
      claudeCodePreview: undefined,
    }

    expect(config.mexericaPi).toBe('off')
    expect(piOn()).toBe(true)
    const moved = await choosePi(onEngine, engine, target, () =>
      Promise.resolve({ models: [{ id: 'mexerica-ai/first', name: 'first' }] }),
    )

    expect(moved.config).toEqual({ model: 'mexerica-ai/first' })
  })
})
