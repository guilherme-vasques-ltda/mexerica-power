// The simulated AI of one person, behind their real Claude Code: its own address and its own key.
// It writes down every request, with which Agent it was for and which question it carried.
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'

export const asked = []
const usage = { input_tokens: 100, output_tokens: 2 }
const events = (list) =>
  list
    .map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    .join('')
const message = (model, text) => ({
  id: 'msg_' + Date.now(),
  type: 'message',
  role: 'assistant',
  model,
  content: [{ type: 'text', text }],
  stop_reason: 'end_turn',
  stop_sequence: null,
  usage,
})
const reply = (model, text) =>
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
    ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { index: 0, delta: { type: 'text_delta', text } }],
    ['content_block_stop', { index: 0 }],
    ['message_delta', { delta: { stop_reason: 'end_turn' }, usage }],
    ['message_stop', {}],
  ])

const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join('\n')

export async function model({ person, words, log }) {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += String(c)))
    req.on('end', () => {
      const path = new URL(req.url ?? '/', 'http://x').pathname
      const key = String(req.headers['x-api-key'] ?? req.headers.authorization ?? '').replace(
        /^Bearer /,
        '',
      )
      const json = (v) =>
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v))
      const body = raw && req.method === 'POST' ? JSON.parse(raw) : {}
      const system = textOf(body.system)
      // Only the project's conversation tells its AI it has no tools; anything else is a side job.
      const talk = system.includes('Here you have no tools')
      const last = textOf((body.messages ?? []).filter((m) => m.role === 'user').at(-1)?.content)
      // What was said before is quoted above the question, so the question is the last one there.
      const n = [...last.matchAll(/pergunta-(\d\d)/g)].at(-1)?.[1] ?? ''
      const agent = /You are "([^"]+)", an Agent/.exec(system)?.[1] ?? (talk ? 'projeto' : '')
      const followed = words.filter((word) => system.includes(`palavra ${word}`))
      const record = {
        person,
        key,
        method: req.method,
        path,
        talk,
        n,
        agent,
        tools: body.tools?.length ?? 0,
        followed,
      }
      appendFileSync(log, JSON.stringify(record) + '\n')
      asked.push(record)
      if (req.method !== 'POST')
        return void json({ object: 'list', data: [{ id: 'modelo-de-teste', object: 'model' }] })
      if (path.endsWith('count_tokens')) return void json({ input_tokens: 100 })
      const text = talk
        ? `resposta-${n} de ${agent} na IA de ${person}. ${followed.join(' ')}`
        : n
          ? `resposta-${n} na conversa particular de ${person}.`
          : 'ok'
      // Claude Code checks a model with a request that does not stream.
      if (!body.stream) return void json(message(body.model, text))
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(reply(body.model, text))
    })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${server.address().port}`
}
