// Mexerica: the model behind Claude Code, Codex and OpenCode in run-first-message.ts, which only says
// one word and keeps what it was sent, and a team connector with many tools.
import { createServer } from 'node:http'

import type { Json } from './run-pi-common.ts'
import type { AddressInfo } from 'node:net'

const CONNECTOR_TOOLS = Number(process.env.CONNECTOR_TOOLS ?? 30)
const asked: { path: string; body: Json }[] = []

function events(list: [string | undefined, Json][]) {
  return list
    .map(
      ([name, data]) =>
        (name ? 'event: ' + name + '\n' : '') + 'data: ' + JSON.stringify(data) + '\n\n',
    )
    .join('')
}

const usage = { input_tokens: 100, output_tokens: 2 }

function reply(path: string, body: Json): string {
  if (path.startsWith('/claude'))
    return events([
      [
        'message_start',
        {
          type: 'message_start',
          message: {
            id: 'msg_e2e',
            type: 'message',
            role: 'assistant',
            model: body.model,
            content: [],
            stop_reason: null,
            usage,
          },
        },
      ],
      [
        'content_block_start',
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      ],
      [
        'content_block_delta',
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ANSWERED' } },
      ],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage }],
      ['message_stop', { type: 'message_stop' }],
    ])
  if (path.endsWith('/responses')) {
    const item = {
      type: 'message',
      id: 'msg_e2e',
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'output_text', text: 'ANSWERED', annotations: [] }],
    }

    return events([
      ['response.created', { type: 'response.created', response: { id: 'resp_e2e' } }],
      [
        'response.output_item.added',
        {
          type: 'response.output_item.added',
          output_index: 0,
          item: { ...item, status: 'in_progress', content: [] },
        },
      ],
      [
        'response.output_text.delta',
        {
          type: 'response.output_text.delta',
          item_id: 'msg_e2e',
          output_index: 0,
          content_index: 0,
          delta: 'ANSWERED',
        },
      ],
      ['response.output_item.done', { type: 'response.output_item.done', output_index: 0, item }],
      [
        'response.completed',
        {
          type: 'response.completed',
          response: { id: 'resp_e2e', output: [item], usage: { ...usage, total_tokens: 102 } },
        },
      ],
    ])
  }
  const head = { id: 'e2e', object: 'chat.completion.chunk', created: 1, model: body.model }

  return (
    events([
      [
        undefined,
        {
          ...head,
          choices: [
            { index: 0, delta: { role: 'assistant', content: 'ANSWERED' }, finish_reason: null },
          ],
        },
      ],
      [
        undefined,
        {
          ...head,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 100, completion_tokens: 2, total_tokens: 102 },
        },
      ],
    ]) + 'data: [DONE]\n\n'
  )
}

/** The model of every CLI but Pi, and the team's connector with CONNECTOR_TOOLS tools. */
const server = createServer((request, response) => {
  let text = ''

  request.on('data', (chunk) => {
    text += String(chunk)
  })
  request.on('end', () => {
    const path = new URL(request.url ?? '/', 'http://x').pathname
    const body = (text ? JSON.parse(text) : {}) as Json
    const json = (value: Json) =>
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))

    if (path === '/mcp') {
      if (body.id === undefined) return void response.writeHead(202).end()
      const result =
        body.method === 'initialize'
          ? {
              protocolVersion: body.params.protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: 'orders', version: '1' },
            }
          : body.method === 'tools/list'
            ? {
                tools: Array.from({ length: CONNECTOR_TOOLS }, (_, i) => ({
                  name: 'order_action_' + String(i + 1),
                  description:
                    'Reads or changes one part of an order of the shop: its items, delivery, payment or customer. Returns the order as it is afterwards.',
                  inputSchema: {
                    type: 'object',
                    required: ['number'],
                    properties: {
                      number: {
                        type: 'string',
                        description: 'The order number, as the customer was told it.',
                      },
                      note: {
                        type: 'string',
                        description: 'Why, in a few words, kept in the order history.',
                      },
                      limit: {
                        type: 'number',
                        description: 'How many entries to return, 20 by default.',
                      },
                    },
                  },
                })),
              }
            : {}

      return void json({ jsonrpc: '2.0', id: body.id, result })
    }
    if (request.method !== 'POST') return void json({ object: 'list', data: [], models: [] })
    if (path.endsWith('count_tokens')) return void json({ input_tokens: 100 })
    asked.push({ path, body })
    response.writeHead(200, { 'content-type': 'text/event-stream' }).end(reply(path, body))
  })
})

/** Its address, and every request it got, oldest first. */
export async function firstMessageModel() {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))

  return { asked, root: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}` }
}
