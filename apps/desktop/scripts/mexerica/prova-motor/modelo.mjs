// Simulated AI behind the real Claude Code, Codex and OpenCode: answers with the question's number
// and its engine, and ends with the Instruction's word only if the Instruction reached it.
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'

export const asked = []
const usage = { input_tokens: 100, output_tokens: 2 }
const events = (list) => list.map(([n, d]) => (n ? `event: ${n}\n` : '') + `data: ${JSON.stringify(d)}\n\n`).join('')
const typed = (type, data) => [type, { type, ...data }]

function reply(engine, model, text) {
  if (engine === 'Claude Code')
    return events([
      typed('message_start', { message: { id: 'msg_' + Date.now(), type: 'message', role: 'assistant', model, content: [], stop_reason: null, usage } }),
      typed('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
      typed('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
      typed('content_block_stop', { index: 0 }),
      typed('message_delta', { delta: { stop_reason: 'end_turn' }, usage }),
      typed('message_stop', {}),
    ])
  if (engine === 'Codex') {
    const item = { type: 'message', id: 'msg_' + Date.now(), role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
    return events([
      typed('response.created', { response: { id: 'resp_e2e' } }),
      typed('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', content: [] } }),
      typed('response.output_text.delta', { item_id: item.id, output_index: 0, content_index: 0, delta: text }),
      typed('response.output_item.done', { output_index: 0, item }),
      typed('response.completed', { response: { id: 'resp_e2e', output: [item], usage: { ...usage, total_tokens: 102 } } }),
    ])
  }
  const head = { id: 'e2e', object: 'chat.completion.chunk', created: 1, model }
  return events([
    [undefined, { ...head, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] }],
    [undefined, { ...head, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 2, total_tokens: 102 } }],
  ]) + 'data: [DONE]\n\n'
}

export async function model({ word, mark, log }) {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += String(c)))
    req.on('end', () => {
      const path = new URL(req.url ?? '/', 'http://x').pathname
      const json = (v) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v))
      if (req.method !== 'POST') return void json({ object: 'list', data: [{ id: 'modelo-de-teste', object: 'model' }] })
      if (path.endsWith('count_tokens')) return void json({ input_tokens: 100 })
      const body = raw ? JSON.parse(raw) : {}
      const engine = path.endsWith('/messages') ? 'Claude Code' : path.endsWith('/responses') ? 'Codex' : 'OpenCode'
      const turns = (body.messages ?? body.input ?? []).filter((m) => m.role === 'user')
      const n = [...JSON.stringify(turns.at(-1) ?? '').matchAll(/pergunta-(\d\d)/g)].at(-1)?.[1] ?? ''
      const followed = raw.includes(`palavra ${word}`)
      // A request with no tools is a side job (a title, a summary), not an answer.
      const answer = Boolean(body.tools?.length)
      appendFileSync(log, JSON.stringify({ path, model: body.model, n, answer, followed, attachment: raw.includes(mark) }) + '\n')
      if (n && answer) asked.push({ engine, n, followed, attachment: raw.includes(mark) })
      const text = n ? `resposta-${n} do motor ${engine}.${followed ? ' ' + word : ''}` : 'ok'
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(reply(engine, body.model, text))
    })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${server.address().port}`
}
