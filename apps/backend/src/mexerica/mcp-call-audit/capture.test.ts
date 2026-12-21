import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { externalCall, failureClass, readOutcome } from './capture'
import { auditNativeTools } from './native'
import { recordMcpCall } from './store'

const subject = {
  teamId: 'team1',
  sessionId: 'sess1',
  serverKind: 'external' as const,
  serverId: 'srv1',
}

const signal = new AbortController().signal
const target = ['team1', 'sess1', { _id: { toHexString: () => 'srv1' } }] as const
const SECRET = 'sk-live-SECRET-VALUE'
const call = (args: unknown = { api_key: SECRET, q: 'hello' }) =>
  new TextEncoder().encode(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'list_invoices', arguments: args },
    }),
  )
const json = (body: unknown, status = 200, type = 'application/json') =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': type },
  })

function harness(clock = [0, 50]) {
  const saved: Record<string, unknown>[] = []
  let tick = 0
  const deps = {
    enabled: true,
    record: async (input: unknown) => {
      saved.push(input as Record<string, unknown>)
    },
    now: () => clock[Math.min(tick++, clock.length - 1)]!,
  }

  return { saved, deps }
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 5))
const drain = async (response: Response) => {
  await response.text()
  await flush()
}

describe('external calls', () => {
  test('success writes one row with measured sizes and no content', async () => {
    const { saved, deps } = harness()
    const audited = externalCall(call(), ...target, deps)!

    const out = await audited.around(signal, async () =>
      json({ jsonrpc: '2.0', id: 7, result: { content: [{ type: 'text', text: SECRET }] } }),
    )

    await drain(out)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      status: 'ok',
      toolName: 'external',
      argCount: 2,
      resultCount: 1,
    })
    expect(saved[0]!.durationMs).toBe(50)
    expect(JSON.stringify(saved)).not.toContain(SECRET)
    expect(JSON.stringify(saved)).not.toContain('api_key')
  })

  test('a JSON-RPC error is a tool-error with a class, not its text', async () => {
    const { saved, deps } = harness()
    const audited = externalCall(call(), ...target, deps)!

    await drain(
      await audited.around(signal, async () =>
        json({ jsonrpc: '2.0', id: 7, error: { code: -32602, message: SECRET } }),
      ),
    )
    expect(saved[0]).toMatchObject({ status: 'tool-error', errorClass: 'rpc-params' })
    expect(JSON.stringify(saved)).not.toContain(SECRET)
  })

  test('an event stream reply is read too', async () => {
    const { saved, deps } = harness()
    const audited = externalCall(call(), ...target, deps)!

    await drain(
      await audited.around(signal, async () =>
        json(
          `data: {"jsonrpc":"2.0","id":7,"result":{"isError":true,"content":[]}}\n\n`,
          200,
          'text/event-stream',
        ),
      ),
    )
    expect(saved[0]).toMatchObject({ status: 'tool-error', errorClass: 'tool-reported' })
  })

  test('an HTTP failure is failed with its class', async () => {
    const { saved, deps } = harness()
    const audited = externalCall(call(), ...target, deps)!

    await audited.around(signal, async () => json(SECRET, 503))
    await flush()
    expect(saved[0]).toMatchObject({ status: 'failed', errorClass: 'http-server' })
    expect(JSON.stringify(saved)).not.toContain(SECRET)
  })

  test('an upstream failure is classified without the error text or its cause', async () => {
    const { saved, deps } = harness()
    const audited = externalCall(call(), ...target, deps)!
    const cause = Object.assign(new Error(SECRET), { name: 'TimeoutError' })

    await expect(
      audited.around(signal, async () => {
        throw new AppError(502, 'mcp_upstream_error', SECRET, undefined, { cause })
      }),
    ).rejects.toThrow()
    await flush()
    expect(saved[0]).toMatchObject({ status: 'failed', errorClass: 'unreachable' })
    expect(JSON.stringify(saved)).not.toContain(SECRET)
  })

  test('duration is absent when the forward never started', async () => {
    const { saved, deps } = harness()
    const audited = externalCall(call(), ...target, deps)!

    audited.fail(new AppError(403, 'connection_policy_denied', 'x'))
    await flush()
    expect(saved[0]).toMatchObject({ status: 'failed', errorClass: 'policy' })
    expect(saved[0]).not.toHaveProperty('durationMs')
  })

  test('approval wait is left out of the duration', async () => {
    const { saved, deps } = harness([0, 10, 110, 130])
    const audited = externalCall(call(), ...target, deps)!
    const hooks = audited.elicitation({ pauseTurn: () => () => undefined })

    await expect(
      audited.around(signal, async () => {
        const release = hooks.pauseTurn!({} as never)

        release()
        throw new Error('x')
      }),
    ).rejects.toThrow()
    await flush()
    expect(saved[0]!.durationMs).toBe(30)
  })

  test('a measurement that throws changes neither the bytes nor how the stream closes', async () => {
    const { saved } = harness()
    const audited = externalCall(call(), ...target, {
      enabled: true,
      record: async () => {},
      now: () => {
        throw new Error('SECRET-CLOCK')
      },
    })!
    const response = await audited.around(signal, async () =>
      json({ jsonrpc: '2.0', id: 7, result: { content: [] } }),
    )

    expect(await response.text()).toBe('{"jsonrpc":"2.0","id":7,"result":{"content":[]}}')
    await flush()
    expect(saved).toHaveLength(0)
  })

  test('off: nothing is re-serialized and the reply is returned as it came', () => {
    const stringify = JSON.stringify
    const body = call()
    let calls = 0

    JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
      calls++

      return stringify(...args)
    }) as typeof JSON.stringify
    try {
      expect(externalCall(body, ...target, { enabled: false })).toBeUndefined()
    } finally {
      JSON.stringify = stringify
    }
    expect(calls).toBe(0)
  })

  test('other requests and a disabled audit are not observed', () => {
    const { deps } = harness()
    const list = new TextEncoder().encode('{"jsonrpc":"2.0","id":1,"method":"tools/list"}')

    expect(externalCall(list, ...target, deps)).toBeUndefined()
    expect(externalCall(undefined, ...target, deps)).toBeUndefined()
    expect(externalCall(call(), ...target, { ...deps, enabled: false })).toBeUndefined()
  })

  test('only one row even if finished twice', async () => {
    const { saved, deps } = harness()
    const audited = externalCall(call(), ...target, deps)!

    audited.fail(new Error('a'))
    audited.fail(new Error('b'))
    await flush()
    expect(saved).toHaveLength(1)
  })

  test('argument sizes are absent when arguments are not an object', async () => {
    const body = call('str')
    const { saved, deps } = harness()

    externalCall(body, ...target, deps)!.fail(new Error('x'))
    await flush()
    expect(saved[0]!.argCount).toBeUndefined()
  })
})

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
    expect(saved[0]).toMatchObject({ status: 'ok', toolName: 'fine', argCount: 1, resultCount: 1 })
    expect(saved[1]).toMatchObject({ status: 'failed', errorClass: 'internal' })
    expect(saved.every((row) => !('durationMs' in row))).toBe(true)
    expect(JSON.stringify(saved)).not.toContain(SECRET)
  })
})

describe('helpers', () => {
  test('failureClass', () => {
    expect(failureClass(new Error('x'), true)).toBe('cancelled')
    expect(failureClass(new AppError(400, 'outbound_blocked', 'x'))).toBe('blocked')
    expect(failureClass(new AppError(502, 'upstream_redirect_blocked', 'x'))).toBe('redirect')
    expect(failureClass(new AppError(502, 'mcp_upstream_error', 'x'))).toBe('unreachable')
    expect(readOutcome('not json', 1, false)).toBeUndefined()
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

test('an external tool name is never stored, whatever the server calls it', async () => {
  const { deps, saved } = harness()
  const body = new TextEncoder().encode(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'token-sk-live-ABC', arguments: {} },
    }),
  )
  const audited = externalCall(body, ...target, deps)
  const reply = await audited!.around(signal, async () =>
    json({ jsonrpc: '2.0', id: 1, result: { content: [] } }),
  )

  await reply.text()
  await Bun.sleep(5)
  expect(saved[0]).toMatchObject({ toolName: 'external' })
  expect(JSON.stringify(saved)).not.toContain('sk-live')
})
