// The simulated AI behind the person's real Claude Code. For a project turn with a plan it asks for
// file changes as the plan says, then answers; it keeps what each tool answered.
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'

export const plans = new Map()
export const results = new Map()
export const offered = new Map()
const usage = { input_tokens: 100, output_tokens: 2 }
const events = (list) =>
  list
    .map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    .join('')
const sse = (model, blocks, stop) =>
  events([
    [
      'message_start',
      {
        message: {
          id: 'msg_' + Date.now(),
          type: 'message',
          role: 'assistant',
          model,
          content: [],
          stop_reason: null,
          usage,
        },
      },
    ],
    ...blocks.flatMap((block, index) =>
      block.type === 'text'
        ? [
            ['content_block_start', { index, content_block: { type: 'text', text: '' } }],
            ['content_block_delta', { index, delta: { type: 'text_delta', text: block.text } }],
            ['content_block_stop', { index }],
          ]
        : [
            ['content_block_start', { index, content_block: { ...block, input: {} } }],
            [
              'content_block_delta',
              {
                index,
                delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
              },
            ],
            ['content_block_stop', { index }],
          ],
    ),
    ['message_delta', { delta: { stop_reason: stop }, usage }],
    ['message_stop', {}],
  ])

const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join('\n')

export async function model({ log }) {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += String(c)))
    req.on('end', () => {
      const path = new URL(req.url ?? '/', 'http://x').pathname
      const json = (v) =>
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v))
      if (req.method !== 'POST')
        return void json({ object: 'list', data: [{ id: 'modelo-de-teste', object: 'model' }] })
      if (path.endsWith('count_tokens')) return void json({ input_tokens: 100 })
      const body = JSON.parse(raw)
      const system = textOf(body.system)
      const talk = system.includes('copy of the project')
      const users = (body.messages ?? []).filter((m) => m.role === 'user')
      const all = users.map((m) => textOf(m.content)).join('\n')
      const n = [...all.matchAll(/pergunta-(\w\d\d)/g)].at(-1)?.[1] ?? ''
      const last = users.at(-1)?.content
      const answers = Array.isArray(last) ? last.filter((p) => p.type === 'tool_result') : []
      const tools = (body.tools ?? []).map((t) => t.name)
      appendFileSync(log, JSON.stringify({ talk, n, tools, answers }) + '\n')
      let blocks = [{ type: 'text', text: 'ok' }]
      let stop = 'end_turn'
      if (talk && n) {
        offered.set(n, tools)
        if (answers.length) {
          results.set(
            n,
            answers.map((a) => ({ error: Boolean(a.is_error), text: textOf(a.content) })),
          )
          blocks = [{ type: 'text', text: `Atualiza os preços da loja (${n}).` }]
        } else if (plans.has(n)) {
          blocks = plans.get(n).map(([name, input], i) => ({
            type: 'tool_use',
            id: `toolu_${n}_${i}`,
            name: `mcp__mexerica_files__${name}`,
            input,
          }))
          stop = 'tool_use'
        } else blocks = [{ type: 'text', text: `resposta-${n}` }]
      }
      if (!body.stream)
        return void json({
          id: 'msg_' + Date.now(),
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: blocks,
          stop_reason: stop,
          stop_sequence: null,
          usage,
        })
      res
        .writeHead(200, { 'content-type': 'text/event-stream' })
        .end(sse(body.model, blocks, stop))
    })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${server.address().port}`
}
