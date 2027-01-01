// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-grant.ts`. A connector given to an
// Agent that is already running on Pi: its next message has it.
import { must } from './binding-access-scenarios.ts'
import { ordersConnector } from './orders-connector.ts'
import { agentOn, grantMexericaAi, pass, piReady, prove, startPi } from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'

await prove(async () => {
  const { stack, computer, as } = await startPi({ redis: true })

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const orders = await ordersConnector()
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
