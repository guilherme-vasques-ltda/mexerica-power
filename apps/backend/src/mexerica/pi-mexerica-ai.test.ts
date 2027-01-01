import { describe, expect, test } from 'bun:test'

import { defaultConversationRuntimeId } from '@/lib/claude-code-preview/runtime-routing'

import { hiddenRoutes, withMexericaAiModels } from './pi-mexerica-ai'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

describe('Pi through IA do Mexerica', () => {
  test('offers its routes beside its own models, and says no reason to be empty', () => {
    expect(withMexericaAiModels({ models: [], reason: 'signed-out' }, ['mexerica'])).toEqual({
      models: [{ id: 'mexerica-ai/mexerica', name: 'mexerica' }],
    })
    expect(
      withMexericaAiModels({ models: [{ id: 'openrouter/a', name: 'A' }] }, ['mexerica']).models,
    ).toHaveLength(2)
  })

  test('leaves out what the person hid from Mexerica AI, and nothing of a key', () => {
    const profiles = [
      { kind: 'managed', hiddenModels: ['slow'] },
      { kind: 'card', hiddenModels: ['mexerica'] },
      { kind: 'managed' },
    ]
    const status = { mexericaEngine: { profiles } } as unknown as LocalRuntimeStatus

    expect(hiddenRoutes(status)).toEqual(['slow'])
    expect(hiddenRoutes(undefined)).toEqual([])
  })

  const at = (provider: string, box: boolean, mexericaAi = false, where: object = {}) =>
    ({
      id: provider,
      provider,
      status: 'active',
      kind: 'local',
      local: {
        online: true,
        signedIn: true,
        ownerUserId: 'owner',
        ...(box ? { box: { provider: 'instabox' } } : {}),
        ...(mexericaAi ? { mexericaAi } : {}),
        ...where,
      },
    }) as unknown as RuntimeInstance

  for (const box of [true, false])
    test(`a new Agent starts on it instead of OpenCode (${box ? 'cloud' : 'own'} computer)`, () => {
      const both = [at('opencode', box), at('pi', box, true)]

      expect(defaultConversationRuntimeId(both, 'owner')).toBe('pi')
      expect(defaultConversationRuntimeId(both, 'owner', { recentIds: ['opencode'] })).toBe(
        'opencode',
      )
      expect(defaultConversationRuntimeId([at('opencode', box)], 'owner')).toBe('opencode')
      expect(
        defaultConversationRuntimeId([at('claude-code', box), at('pi', box, true)], 'owner'),
      ).toBe('claude-code')
    })

  test.each([
    ['a laptop of the same person', false, { deviceId: 'laptop' }],
    ["a teammate's cloud computer", true, { ownerUserId: 'teammate' }],
  ])('a new Agent stays on its computer when Pi is on %s', (_where, box, where) => {
    const apart = [at('opencode', box), at('pi', box, true, where)]

    expect(defaultConversationRuntimeId(apart, 'owner')).toBe('opencode')
  })
})
