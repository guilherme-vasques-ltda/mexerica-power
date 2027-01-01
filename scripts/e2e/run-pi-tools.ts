// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-tools.ts`. The server's own tools on
// Pi: memory, another conversation, a Task and its result, a question answered late, a team connector.
import { createServer } from 'node:http'

import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import { until } from './processes.ts'
import {
  agentOn,
  grantMexericaAi,
  pass,
  piReady,
  prove,
  requests,
  startPi,
  turnRequests,
} from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'
import type { AddressInfo } from 'node:net'

const tool = (name: string) => `mcp__nuphos_tools__${name}`
const ANSWER_AFTER_MS = 75_000

const lastSaid = (request: Json) =>
  JSON.stringify((request.messages as Json[]).findLast((m) => m.role === 'user'))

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

  const call = [{ tool: 'mcp__orders__find_order', args: { number: '42' } }]
  const more = { credentialAccess: { mcpServerIds: [String((added.body as Json).mcpServer.id)] } }
  const refused = await agent.turn('Find the order', call, { decision: 'reject', more })

  console.log(
    'connector tools',
    JSON.stringify(
      refused.last.tools
        .map((t: Json) => t.function.name)
        .filter((n: string) => !n.includes('nuphos')),
    ),
  )

  must(refused.cards.length === 1, `one card for the connector, got ${refused.cards.length}`)
  must(orders.calls.length === 0, 'the refused call not to reach the connector')
  const allowed = await agent.turn('Find the order again', call, { more })

  must(allowed.cards.length === 1, `one card for the connector, got ${allowed.cards.length}`)
  must(orders.calls.length === 1, `one call, got ${JSON.stringify(orders.calls)}`)
  must(JSON.stringify(allowed.last.messages.at(-1)).includes('ORDER-SHIPPED'), 'its answer')
  pass('a team connector waits for approval: refused never leaves, approved runs once')

  // Memory: saved by one turn, in the database, and read back by another Agent's.
  const saved = await agent.turn('Save this', [
    {
      tool: tool('save_memory'),
      args: {
        label: 'Save',
        scope: 'personal',
        title: 'Favourite fruit',
        text: 'The favourite fruit is PI-TANGERINE',
        keywords: ['fruit'],
      },
    },
  ])

  console.log('save_memory answered', JSON.stringify(saved.last.messages.at(-1)).slice(0, 300))
  const other = await agentOn(stack, runtime.id, { title: 'Second Pi Agent' })
  const found = await other.turn('Look it up', [
    { tool: tool('memory_get'), args: { label: 'Look', query: 'favourite fruit' } },
  ])

  must(
    JSON.stringify(found.last.messages.at(-1)).includes('PI-TANGERINE'),
    `the saved memory, got ${JSON.stringify(found.last.messages.at(-1))}`,
  )
  pass(
    `a memory saved by one Agent is found by another (cards: ${saved.cards.length}, ${found.cards.length})`,
  )

  const read = await other.turn('Read the other chat', [
    { tool: tool('read_conversation'), args: { label: 'Read', session_id: agent.sessionId } },
  ])

  must(
    JSON.stringify(read.last.messages.at(-1)).includes(saved.marker),
    `the other conversation, got ${JSON.stringify(read.last.messages.at(-1))}`,
  )
  pass(`another conversation is read (cards: ${read.cards.length})`)

  // A Task: made by a tool, done by a Pi of its own, its report back in this conversation.
  const task = await agent.turn('Delegate', [
    {
      tool: tool('create_thread'),
      args: {
        label: 'Delegate',
        title: 'Pi Task',
        prompt: steps('PI-TASK-WORK', [
          {
            tool: tool('report_task'),
            args: { label: 'Report', report_id: 'r1', status: 'done', summary: 'PI-TASK-RESULT' },
          },
          { text: 'reported' },
        ]),
      },
    },
  ])

  console.log('create_thread answered', JSON.stringify(task.last.messages.at(-1)).slice(0, 400))
  await until(
    'the Task’s result to reach the Agent that asked',
    async () =>
      requests().some((r) => {
        const last = lastSaid(r)

        // The turn that asked for the Task also carries its text, inside the steps.
        return last.includes('PI-TASK-RESULT') && !last.includes('E2E_STEPS')
      }),
    2 * 60_000,
  )
  must(turnRequests('PI-TASK-WORK').length > 0, 'the Task to have run on Pi')
  await agent.idle()
  pass(`a Task runs on Pi and its result comes back (cards: ${task.cards.length})`)

  // A question with options, answered after Pi's own 60 s limit for a tool.
  await agent.send(
    steps('Ask me', [
      {
        tool: tool('request_user_decision'),
        args: {
          label: 'Ask',
          category: 'preference',
          question: 'Which color?',
          body: 'Pick one.',
          options: ['PI-BLUE', 'PI-GREEN'],
        },
      },
      { text: 'PI-ASKED' },
    ]),
  )
  const asked = async () => ((await agent.read()).inputRequests as Json[] | undefined)?.at(0)

  await until('the question', async () => {
    if (await agent.waiting()) await agent.decide('allow')

    return asked()
  })
  const question = (await asked())!

  await new Promise((done) => setTimeout(done, ANSWER_AFTER_MS))
  const before = requests().length
  const answer = await as(
    'POST',
    `/agent/conversations/${agent.sessionId}/decisions/${String(question.id)}/answer?${agent.team}`,
    { choices: ['PI-GREEN'] },
  )

  must(answer.status < 300, `the answer to be taken, got ${answer.text}`)
  await until('the answer to reach the model', async () => requests().length > before, 60_000)
  await agent.idle()
  const heard = lastSaid(requests().at(-1)!)

  must(heard.includes('PI-GREEN'), `the chosen option to reach the model, got ${heard}`)
  pass('a question with options answered after 75 s reaches the model')
})
