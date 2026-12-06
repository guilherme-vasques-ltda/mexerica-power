import { describe, expect, test } from 'bun:test'

import { botTurnRuntime } from './turn-runtime'

import type { TurnRefusal, TurnRuntimeDeps } from './turn-runtime'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

const bot = { botId: 'bot', teamId: 'team', ownerId: 'owner' }
const instance: RuntimeInstance = {
  id: 'r1',
  provider: 'claude-code',
  label: 'Runtime',
  status: 'active',
  kind: 'external',
  createdAt: '2026-12-06T00:00:00.000Z',
}
const deps = (patch: Partial<TurnRuntimeDeps> = {}): TurnRuntimeDeps => ({
  pinnedRuntime: async () => ({ live: true, runtimeId: 'r1' }),
  instance: async () => instance,
  endpoints: async () => [
    { url: 'wss://other.example/acp', authKey: 'other', runtimeId: 'r0' },
    { url: 'wss://runtime.example/acp', authKey: 'key', runtimeId: 'r1' },
  ],
  signInRefused: async () => new Set(),
  ...patch,
})

describe('bot turn runtime', () => {
  test('is the runtime the bot is pinned to, with that runtime’s own key', async () => {
    const asked: unknown[] = []

    expect(
      await botTurnRuntime(
        bot,
        deps({
          instance: async (who, id) => {
            asked.push([who.ownerId, id])

            return instance
          },
        }),
      ),
    ).toEqual({ url: 'wss://runtime.example/acp', authKey: 'key', runtimeId: 'r1' })
    expect(asked).toEqual([['owner', 'r1']])
  })

  test('refuses, with the reason, everything else', async () => {
    const cases: [Partial<TurnRuntimeDeps>, TurnRefusal][] = [
      [{ pinnedRuntime: async () => ({ live: false, runtimeId: 'r1' }) }, 'bot_gone'],
      [{ pinnedRuntime: async () => ({ live: true }) }, 'runtime_unpinned'],
      [{ instance: async () => null }, 'runtime_unavailable'],
      [{ instance: async () => ({ ...instance, status: 'disabled' }) }, 'runtime_unavailable'],
      [{ instance: async () => ({ ...instance, kind: 'local' }) }, 'runtime_device'],
      [{ instance: async () => ({ ...instance, provider: 'codex' }) }, 'runtime_not_claude'],
      [{ instance: async () => ({ ...instance, provider: 'opencode' }) }, 'runtime_not_claude'],
      [{ endpoints: async () => [] }, 'runtime_unavailable'],
      [
        {
          endpoints: async () => [
            { url: 'ws://r.mexerica.svc/acp', authKey: 'k', runtimeId: 'r1' },
          ],
        },
        'runtime_transport',
      ],
      [
        { endpoints: async () => [{ url: 'nuphos-device:abc', authKey: 'k', runtimeId: 'r1' }] },
        'runtime_transport',
      ],
      [{ signInRefused: async () => new Set(['r1']) }, 'runtime_signed_out'],
    ]

    for (const [patch, reason] of cases)
      expect(await botTurnRuntime(bot, deps(patch))).toEqual({ refused: reason })
  })
})
