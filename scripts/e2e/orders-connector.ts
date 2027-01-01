// Mexerica: a team connector for the rehearsals of Pi, on this computer only.
import { createServer } from 'node:http'

import type { Json } from './run-pi-common.ts'
import type { AddressInfo } from 'node:net'

/** A connector of the team: one tool over HTTP, and what it was called with. */
export async function ordersConnector() {
  const calls: Json[] = []
  const server = createServer((request, response) => {
    let body = ''

    request.on('data', (chunk) => {
      body += String(chunk)
    })
    request.on('end', () => {
      const message = (body ? JSON.parse(body) : {}) as Json
      const results: Record<string, () => Json> = {
        initialize: () => ({
          protocolVersion: message.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'e2e-orders', version: '1' },
        }),
        'tools/list': () => ({
          tools: [
            {
              name: 'find_order',
              description: 'Finds an order',
              inputSchema: { type: 'object', properties: { number: { type: 'string' } } },
            },
          ],
        }),
        'tools/call': () => {
          calls.push(message.params as Json)

          return { content: [{ type: 'text', text: 'ORDER-SHIPPED' }] }
        },
      }

      if (message.id === undefined) return void response.writeHead(202).end()
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result: results[message.method as string]?.() ?? {},
        }),
      )
    })
  })

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  server.unref()

  return { calls, url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/mcp` }
}
