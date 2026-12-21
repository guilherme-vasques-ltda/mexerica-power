import { OFFICIAL_MCP_PROVIDERS } from './providers'

const effects = [
  'tracking_add',
  'tracking_remove',
  'tracking_set_webhook',
  'tracking_get_notifications',
]

export function fakeKeepaProtocol() {
  const names = [...OFFICIAL_MCP_PROVIDERS.keepa.readTools, ...effects]
  const calls: string[] = []
  let limit = Infinity
  const server = Bun.serve({
    hostname: 'localhost',
    port: 0,
    async fetch(request) {
      if (!/^Bearer at-\d+$/u.test(request.headers.get('authorization') ?? '')) {
        return new Response(null, { status: 401 })
      }
      const message = (await request.json()) as {
        id?: number
        method: string
        params?: { name?: string }
      }

      if (message.method === 'notifications/initialized') return new Response(null, { status: 202 })
      let result: unknown

      if (message.method === 'initialize') {
        result = {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'fake-keepa', version: '1.0.0' },
        }
      } else if (message.method === 'tools/list') {
        result = { tools: names.map((name) => ({ name, inputSchema: { type: 'object' } })) }
      } else if (message.method === 'tools/call' && names.includes(message.params?.name ?? '')) {
        if (calls.length >= limit) return new Response(null, { status: 429 })
        calls.push(message.params!.name!)
        result = { content: [{ type: 'text', text: 'Resultado fictício.' }] }
      } else {
        return Response.json({
          jsonrpc: '2.0',
          id: message.id ?? null,
          error: { code: -32601, message: 'Method not found' },
        })
      }

      return Response.json({ jsonrpc: '2.0', id: message.id, result })
    },
  })

  return {
    calls,
    names,
    url: server.url.toString(),
    setLimit(value: number) {
      limit = value
    },
    stop() {
      void server.stop(true)
    },
  }
}
