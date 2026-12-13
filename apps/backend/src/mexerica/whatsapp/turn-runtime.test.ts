import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { memoryNumberStore } from './numbers'
import { botTurnRuntime, goneAsNull, noteTurnRefusal } from './turn-runtime'

import type { TurnRefusal, TurnRuntimeDeps } from './turn-runtime'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

const bot = { botId: 'bot', teamId: 'team', ownerId: 'owner' }
const instance: RuntimeInstance = {
  id: 'r1',
  provider: 'claude-code',
  label: 'Runtime',
  status: 'active',
  kind: 'development',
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
  device: async () => {
    throw new Error('not a computer')
  },
  ...patch,
})
const computer = 'nuphos-device://runtime/owner/mac?team=team'
const onComputer = (patch: Partial<TurnRuntimeDeps> = {}) =>
  deps({
    instance: async () => ({ ...instance, kind: 'local' }),
    device: async () => ({ url: computer, authKey: 'transport' }),
    ...patch,
  })
const fails = (status: 404 | 409, code: string) => async () => {
  throw new AppError(status, code, code)
}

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

describe('bot turn runtime on a computer', () => {
  test('runs through the tunnel of the owner’s computer, checked for the owner', async () => {
    const asked: unknown[] = []

    expect(
      await botTurnRuntime(
        bot,
        onComputer({
          device: async (who, id) => {
            asked.push([who.teamId, who.ownerId, id])

            return { url: computer, authKey: 'transport' }
          },
        }),
      ),
    ).toEqual({ url: computer, authKey: 'transport', runtimeId: 'r1' })
    expect(asked).toEqual([['team', 'owner', 'r1']])
  })

  test('refuses a computer that cannot take the turn now, with the reason', async () => {
    const cases: [Partial<TurnRuntimeDeps>, TurnRefusal][] = [
      [{ device: fails(409, 'runtime_offline') }, 'runtime_unavailable'],
      [{ device: fails(404, 'runtime_not_found') }, 'runtime_unavailable'],
      [{ device: fails(409, 'runtime_not_installed') }, 'runtime_unavailable'],
      [{ device: fails(409, 'runtime_login_required') }, 'runtime_signed_out'],
      [{ device: async () => ({ url: 'ws://r.example/acp', authKey: 'k' }) }, 'runtime_transport'],
      [{ signInRefused: async () => new Set(['r1']) }, 'runtime_signed_out'],
      [
        { instance: async () => ({ ...instance, kind: 'local', provider: 'codex' }) },
        'runtime_not_claude',
      ],
    ]

    for (const [patch, reason] of cases)
      expect(await botTurnRuntime(bot, onComputer(patch))).toEqual({ refused: reason })
  })

  test('a failure that is not the computer’s stays a failure', async () => {
    const down = onComputer({
      device: async () => {
        throw new Error('database down')
      },
    })

    await expect(botTurnRuntime(bot, down)).rejects.toThrow('database down')
  })
})

describe('turn refusal record', () => {
  test('only a removed or no longer shared runtime reads as missing', () => {
    expect(goneAsNull(new AppError(404, 'runtime_not_found', 'gone'))).toBeNull()
    expect(() => goneAsNull(new Error('database down'))).toThrow('database down')
  })

  test('a wake from an earlier pairing never writes on the new number', async () => {
    const numbers = memoryNumberStore()
    const note = noteTurnRefusal(numbers)

    await numbers.ensure(bot)
    await numbers.update('bot', { state: 'connected', generation: 5 })
    await note({ botId: 'bot', generation: 4 }, 'runtime_outdated')
    expect((await numbers.get('bot'))?.turnRefusal ?? null).toBeNull()
    await note({ botId: 'bot', generation: 5 }, 'runtime_outdated')
    expect((await numbers.get('bot'))?.turnRefusal?.reason).toBe('runtime_outdated')
    await note({ botId: 'bot', generation: 5 }, null)
    expect((await numbers.get('bot'))?.turnRefusal).toBeNull()
  })
})
