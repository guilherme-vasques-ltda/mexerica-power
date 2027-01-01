// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-grant.ts`. A connector given to an
// Agent that is already running on Pi: its next message has it.
import { createServer } from 'node:http'

import { must } from './binding-access-scenarios.ts'
import { agentOn, grantMexericaAi, pass, piReady, prove, startPi } from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'
import type { AddressInfo } from 'node:net'

/** A connector of the team: one tool over HTTP, and what it was called with. */
async function connector() {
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

  return { calls, url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/mcp` }
}

await prove(async () => {
  const { stack, computer, as } = await startPi({ redis: true })

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const orders = await connector()
  const added = await as('POST', `/teams/${stack.teamId}/mcp-servers`, {
    name: 'orders',
    url: orders.url,
  })

  must(added.status === 201, `the connector to be added, got ${added.text}`)
  const agent = await agentOn(stack, runtime.id)

  await agent.turn('Hello', [])
  await new Promise((done) => setTimeout(done, 3000))
  const granted = await as('PATCH', `/agent/conversations/${agent.sessionId}/credentials`, {
    teamId: stack.teamId,
    credentialAccess: { mcpServerIds: [String((added.body as Json).mcpServer.id)] },
  })

  must(granted.status === 200, `the connector to be granted, got ${granted.text}`)
  const found = await agent.turn('Find the order', [
    { tool: 'mcp__orders__find_order', args: { number: '42' } },
  ])

  must(
    orders.calls.length === 1,
    `the connector to be called once, got ${JSON.stringify(found.last.messages.at(-1)).slice(0, 300)}`,
  )
  must(JSON.stringify(found.last.messages.at(-1)).includes('ORDER-SHIPPED'), 'its answer')
  pass('a connector given to an Agent already running is there for its next message')
})
