import { expect, test } from 'bun:test'

test('the ordinary MCP lane does not import the experimental assisted OAuth lane', async () => {
  const sources = [
    'ordinary-policy.ts',
    'ordinary-peer.ts',
    'ordinary-reply.ts',
    'ordinary-transport.ts',
    'owner-call-state.ts',
    'owner-dispatch.ts',
    'owner-turn.ts',
    'forward-scope.ts',
    '../../lib/mcp/proxy.ts',
  ]

  for (const source of sources) {
    expect(await Bun.file(new URL(source, import.meta.url)).text()).not.toMatch(/mcp-assist/u)
  }
})
