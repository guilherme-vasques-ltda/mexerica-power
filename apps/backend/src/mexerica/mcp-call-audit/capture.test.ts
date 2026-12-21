import { describe, expect, test } from 'bun:test'

import { failureClass } from './capture'
import { auditNativeTools } from './native'
import { recordMcpCall } from './store'

const subject = {
  teamId: 'team1',
  sessionId: 'sess1',
  serverKind: 'native' as const,
  serverId: 'native-tools',
}

const SECRET = 'sk-live-SECRET-VALUE'

function harness() {
  const saved: Record<string, unknown>[] = []
  const deps = {
    enabled: true,
    record: async (input: unknown) => {
      saved.push(input as Record<string, unknown>)
    },
  }

  return { saved, deps }
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 5))

describe('native tools', () => {
  test('success and thrown failure each write one row, without duration', async () => {
    const { saved, deps } = harness()
    const tools = auditNativeTools(
      {
        fine: async (_args: Record<string, unknown>) => ({
          content: [{ type: 'text', text: SECRET }],
        }),
        bad: async (_args: Record<string, unknown>) => {
          throw new Error(SECRET)
        },
      },
      { ...subject, serverKind: 'native', serverId: 'native-tools' },
      deps,
    )

    await tools.fine({ a: 1 })
    await expect(tools.bad({})).rejects.toThrow()
    await flush()
    await flush()
    expect(saved).toHaveLength(2)
    expect(saved[0]).toMatchObject({ status: 'ok', toolName: 'fine' })
    expect(saved[0]).not.toHaveProperty('argCount')
    expect(saved[1]).toMatchObject({ status: 'failed', errorClass: 'internal' })
    expect(saved.every((row) => !('durationMs' in row))).toBe(true)
    expect(JSON.stringify(saved)).not.toContain(SECRET)
  })
})

describe('helpers', () => {
  test('failureClass keeps only an enumerated class', () => {
    expect(failureClass(new Error('x'))).toBe('internal')
    expect(failureClass(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toBe('timeout')
  })
})

describe('recordMcpCall', () => {
  const row = { ...subject, toolName: 'x', startedAt: new Date(), status: 'ok' }

  test('writes with an expiry from the retention', async () => {
    const written: Record<string, unknown>[] = []
    const now = new Date('2026-01-01T00:00:00Z')
    const ok = await recordMcpCall(row, {
      enabled: true,
      retentionDays: 7,
      now: () => now,
      consume: async () => 'allowed',
      write: async (doc) => {
        written.push(doc as never)
      },
    })

    expect(ok).toBe(true)
    expect((written[0]!.expiresAt as Date).toISOString()).toBe('2026-01-08T00:00:00.000Z')
  })

  test('over the team write limit the row is dropped', async () => {
    let wrote = false
    const keys: string[] = []
    const ok = await recordMcpCall(row, {
      enabled: true,
      consume: async (window) => {
        keys.push(window.key)

        return 'limited'
      },
      write: async () => {
        wrote = true
      },
    })

    expect(ok).toBe(false)
    expect(wrote).toBe(false)
    expect(keys[0]).toContain('team1')
  })

  test('a failing write never throws', async () => {
    const ok = await recordMcpCall(row, {
      enabled: true,
      consume: async () => 'allowed',
      write: async () => {
        throw new Error('db down')
      },
    })

    expect(ok).toBe(false)
  })

  test('off by default and drops invalid input', async () => {
    expect(await recordMcpCall(row, { enabled: false })).toBe(false)
    expect(
      await recordMcpCall({ nope: 1 }, { enabled: true, consume: async () => 'allowed' }),
    ).toBe(false)
  })
})
