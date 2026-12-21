import { describe, expect, test } from 'bun:test'

import { externalCall } from './capture'
import {
  forgetKnownTools,
  knownToolName,
  learnFrom,
  learnTools,
  parseToolsList,
  UNKNOWN_TOOL,
} from './known-tools'

const enc = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

describe('known tool names', () => {
  test('a name the server listed is kept; any other becomes the fixed marker', () => {
    forgetKnownTools()
    learnTools('srv', ['list_invoices'])
    expect(knownToolName('srv', 'list_invoices')).toBe('list_invoices')
    expect(knownToolName('srv', 'api_key=sk-SECRET')).toBe(UNKNOWN_TOOL)
    expect(knownToolName('other', 'list_invoices')).toBe(UNKNOWN_TOOL)
  })

  test('learns from a tools/list reply, JSON or stream, and ignores malformed names', async () => {
    forgetKnownTools()
    const id = parseToolsList(enc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }))

    expect(id).toBe(3)
    await learnFrom(
      'srv',
      3,
      new Response(
        `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 3, result: { tools: [{ name: 'a_tool' }, { name: 'bad name{' }] } })}\n\n`,
        { headers: { 'Content-Type': 'text/event-stream' } },
      ),
    )
    expect(knownToolName('srv', 'a_tool')).toBe('a_tool')
    expect(knownToolName('srv', 'bad name{')).toBe(UNKNOWN_TOOL)
  })

  test('a call with an arbitrary tool name is stored under the marker only', async () => {
    forgetKnownTools()
    const saved: Record<string, unknown>[] = []
    const call = externalCall(
      enc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'token-sk-live-ABC', arguments: {} },
      }),
      'team1',
      'sess1',
      { _id: { toHexString: () => 'srv' } },
      {
        enabled: true,
        record: async (input) => {
          saved.push(input as Record<string, unknown>)
        },
      },
    )

    const reply = await call!.around(new AbortController().signal, async () =>
      Response.json({ jsonrpc: '2.0', id: 1, result: { content: [] } }),
    )

    await reply.text()
    await Bun.sleep(5)
    expect(saved[0]).toMatchObject({ toolName: UNKNOWN_TOOL, serverId: 'srv' })
    expect(saved[0]).not.toHaveProperty('serverLabel')
    expect(JSON.stringify(saved)).not.toContain('sk-live')
  })
})
