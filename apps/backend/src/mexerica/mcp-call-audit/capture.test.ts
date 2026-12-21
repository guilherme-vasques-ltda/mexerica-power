import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { externalCall, failureClass } from './capture'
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
  test('success writes one row with a duration and no content, args or sizes', async () => {
    const { saved, deps } = harness()
    const audited = externalCall(call(), ...target, deps)!

    const out = await audited.around(signal, async () =>
      json({ jsonrpc: '2.0', id: 7, result: { content: [{ type: 'text', text: SECRET }] } }),
    )

    await drain(out)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ status: 'ok', toolName: 'external', durationMs: 50 })
    for (const field of ['argCount', 'argBytes', 'resultCount', 'resultBytes'])
      expect(saved[0]).not.toHaveProperty(field)
    expect(JSON.stringify(saved)).not.toContain(SECRET)
    expect(JSON.stringify(saved)).not.toContain('api_key')
  })

  test('the reply is handed back as the very same object, never read', async () => {
    const { deps } = harness()
    const audited = externalCall(call(), ...target, deps)!
    const reply = json({ jsonrpc: '2.0', id: 7, result: {} })
    const out = await audited.around(signal, async () => reply)

    expect(out).toBe(reply)
    expect(reply.bodyUsed).toBe(false)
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
    expect(saved[0]).not.toHaveProperty('durationMs')
    expect(JSON.stringify(saved)).not.toContain(SECRET)
  })

  test('approval wait is left out of the duration', async () => {
    const { saved, deps } = harness([0, 10, 110, 130])
    const audited = externalCall(call(), ...target, deps)!
    const hooks = audited.elicitation({ pauseTurn: () => () => undefined })

    await audited.around(signal, async () => {
      const release = hooks.pauseTurn!({} as never)

      release()

      return json({})
    })
    await flush()
    expect(saved[0]!.durationMs).toBe(30)
  })

  test('no audit work runs before the forward; it all follows the reply', async () => {
    const { saved, deps } = harness()
    const decodeOriginal = Reflect.get(TextDecoder.prototype, 'decode') as TextDecoder['decode']
    const parse = JSON.parse
    const stringify = JSON.stringify
    const work = { decode: 0, parse: 0, stringify: 0 }
    const during = { ...work, saved: -1 }
    const reply = json({})
    const body = new Uint8Array(call())

    TextDecoder.prototype.decode = function (...args: Parameters<typeof decodeOriginal>) {
      work.decode++

      return decodeOriginal.apply(this, args)
    }
    JSON.parse = ((...args: Parameters<typeof parse>) => {
      work.parse++

      return parse(...args)
    }) as typeof JSON.parse
    JSON.stringify = ((...args: Parameters<typeof stringify>) => {
      work.stringify++

      return stringify(...args)
    }) as typeof JSON.stringify
    try {
      const audited = externalCall(body, ...target, deps)!

      await audited.around(signal, async () => {
        Object.assign(during, work, { saved: saved.length })

        return reply
      })
      expect(work).toEqual({ decode: 0, parse: 0, stringify: 0 })
      await flush()
      expect(saved).toHaveLength(1)
      expect(work.decode).toBeGreaterThan(0)
    } finally {
      TextDecoder.prototype.decode = decodeOriginal
      JSON.parse = parse
      JSON.stringify = stringify
    }
    expect(during).toEqual({ decode: 0, parse: 0, stringify: 0, saved: 0 })
  })

  test('a clock or a recorder that throws changes nothing about the reply', async () => {
    const audited = externalCall(call(), ...target, {
      enabled: true,
      record: () => {
        throw new Error('SECRET-RECORDER')
      },
      now: () => {
        throw new Error('SECRET-CLOCK')
      },
    })!
    const reply = json({ jsonrpc: '2.0', id: 7, result: { content: [] } })
    const out = await audited.around(signal, async () => reply)

    expect(out).toBe(reply)
    expect(await out.text()).toBe('{"jsonrpc":"2.0","id":7,"result":{"content":[]}}')
    await flush()
  })

  test('off: no effect at all, the body is not read', () => {
    const body = {
      get length(): number {
        throw new Error('read')
      },
    } as unknown as Uint8Array

    expect(externalCall(body, ...target, { enabled: false })).toBeUndefined()
  })

  test('a request that is not a single tools/call writes nothing', async () => {
    const { saved, deps } = harness()
    const list = new TextEncoder().encode('{"jsonrpc":"2.0","id":1,"method":"tools/list"}')

    await externalCall(list, ...target, deps)!.around(signal, async () => json({}))
    await externalCall(undefined, ...target, deps)!.around(signal, async () => json({}))
    await flush()
    expect(saved).toHaveLength(0)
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
    expect(saved[0]).toMatchObject({ status: 'ok', toolName: 'fine' })
    expect(saved[0]).not.toHaveProperty('argCount')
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
