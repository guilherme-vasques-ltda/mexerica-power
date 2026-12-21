import { describe, expect, test } from 'bun:test'

import { externalCall } from './capture'
import { auditNativeTools } from './native'
import { recordMcpCall } from './store'

const base = {
  teamId: 'team1',
  serverKind: 'external',
  serverId: 'srv1',
  toolName: 'external',
  sessionId: 'sess1',
  startedAt: new Date(),
  status: 'ok',
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 5))

describe('recording', () => {
  test('writes nothing when off or when there is no shared limit', async () => {
    const writes: unknown[] = []
    const write = async (doc: unknown) => {
      writes.push(doc)
    }

    expect(await recordMcpCall(base, { enabled: false, write })).toBe(false)
    expect(
      await recordMcpCall(base, { enabled: true, consume: async () => 'unavailable', write }),
    ).toBe(false)
    expect(
      await recordMcpCall(base, { enabled: true, consume: async () => 'limited', write }),
    ).toBe(false)
    expect(writes).toHaveLength(0)
    expect(
      await recordMcpCall(base, { enabled: true, consume: async () => 'allowed', write }),
    ).toBe(true)
    expect(writes).toHaveLength(1)
  })

  test('a failing write is swallowed without free text', async () => {
    expect(
      await recordMcpCall(base, {
        enabled: true,
        consume: async () => 'allowed',
        write: async () => {
          throw new Error('SECRET-DB-TEXT')
        },
      }),
    ).toBe(false)
  })
})

describe('the audit never touches the call', () => {
  test('off: the body is not read and the tools are the same object', () => {
    const body = {
      get length() {
        throw new Error('read')
      },
    } as unknown as Uint8Array

    expect(
      externalCall(body, 't', 's', { _id: { toHexString: () => 'x' } }, { enabled: false }),
    ).toBeUndefined()
    const tools = { a: async () => ({}) }

    expect(
      auditNativeTools(
        tools,
        { teamId: 't', sessionId: 's', serverKind: 'native', serverId: 'n' },
        { enabled: false },
      ),
    ).toBe(tools)
  })

  test('a recorder that throws, or arguments that cannot be measured, change nothing', async () => {
    const circular: Record<string, unknown> = {}

    circular.self = circular
    const tools = auditNativeTools(
      { fine: async (_args: Record<string, unknown>) => ({ content: [], isError: false }) },
      { teamId: 't', sessionId: 's', serverKind: 'native', serverId: 'n' },
      {
        enabled: true,
        record: () => {
          throw new Error('SECRET')
        },
      },
    )

    expect(await tools.fine(circular)).toEqual({ content: [], isError: false })
    await flush()
  })
})
