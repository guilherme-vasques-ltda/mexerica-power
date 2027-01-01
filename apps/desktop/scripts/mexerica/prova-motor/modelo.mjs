// Simulated AI behind the real Claude Code: makes the one tool call the message names, holds the
// answer until the proof lets go, and can end the request in an error.
import { appendFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'

/** What happened, in the words the steps read: a tool answered, a request ended. */
export const log = []
const usage = { input_tokens: 100, output_tokens: 2 }
const typed = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`
const block = (model, start, delta, stop) =>
  typed('message_start', { message: { id: 'msg_' + Date.now(), type: 'message', role: 'assistant', model, content: [], stop_reason: null, usage } }) +
  typed('content_block_start', { index: 0, content_block: start }) +
  typed('content_block_delta', { index: 0, delta }) +
  typed('content_block_stop', { index: 0 }) +
  typed('message_delta', { delta: { stop_reason: stop }, usage }) +
  typed('message_stop', {})
const blocks = (m) => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content ?? []))

/** A chat reaches the prompt as a JSON string, its quotes escaped. */
const plain = (args) => {
  for (let i = 0; i < 4; i++) try { return JSON.stringify(JSON.parse(args)) } catch { args = args.replaceAll('\\"', '"').replaceAll('\\\\', '\\') }
  return args
}

export async function model({ free, record }) {
  const turns = new Map()
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += String(c)))
    req.on('end', async () => {
      const path = new URL(req.url ?? '/', 'http://x').pathname
      const json = (code, v) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v))
      if (req.method !== 'POST') return void json(200, { object: 'list', data: [{ id: 'modelo-de-teste', object: 'model' }] })
      if (path.endsWith('count_tokens')) return void json(200, { input_tokens: 100 })
      const body = raw ? JSON.parse(raw) : {}
      const users = (body.messages ?? []).filter((m) => m.role === 'user')
      const said = users.flatMap(blocks).filter((b) => b.type === 'text').map((b) => b.text)
      const text = said.findLast((t) => t.includes('E2E_DELIVERY:')) ?? ''
      const marker = [...text.matchAll(/E2E_DELIVERY:(\w+)/g)].at(-1)?.[1]
      const call = [...text.matchAll(/E2E_CALL (\w+) (\{[^\n]*?\})(?=\s|\\n|$)/g)].at(-1)
      const say = (t) => res.writeHead(200, { 'content-type': 'text/event-stream' }).end(block(body.model, { type: 'text', text: '' }, { type: 'text_delta', text: t }, 'end_turn'))
      const tools = (body.tools ?? []).map((t) => t.name)
      const turn = marker && (turns.get(marker) ?? turns.set(marker, {}).get(marker))
      const seen = !turn || !tools.length ? 'aparte' : turn.id ? 'segue' : 'abre'
      appendFileSync(record, JSON.stringify({ path, model: body.model, marker, seen, call: call?.[1], tools, vault: tools.filter((t) => /vault/.test(t)), last: JSON.stringify(users.at(-1) ?? '').slice(-900) }) + '\n')
      if (seen === 'aparte') return void say('ok')
      if (seen === 'abre') {
        let name = call && tools.find((t) => t === call[1] || t.endsWith('__' + call[1]))
        // Claude Code may hold the tools back until they are searched for.
        if (call && !name && !turn.searched && tools.includes('ToolSearch')) {
          turn.searched = true
          const input = { query: 'select:mcp__nuphos-tools__' + call[1], max_results: 5 }
          return void res.writeHead(200, { 'content-type': 'text/event-stream' }).end(block(body.model, { type: 'tool_use', id: 'toolu_busca' + marker, name: 'ToolSearch', input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(input) }, 'tool_use'))
        }
        if (call && !name && turn.searched) name = 'mcp__nuphos-tools__' + call[1]
        if (!name) return void say('sem ferramenta')
        turn.id = 'toolu_' + marker
        turn.name = call[1]
        turn.wait = text.includes('E2E_WAIT_RELEASE')
        turn.error = text.includes('E2E_ERRO')
        return void res.writeHead(200, { 'content-type': 'text/event-stream' }).end(block(body.model, { type: 'tool_use', id: turn.id, name, input: {} }, { type: 'input_json_delta', partial_json: plain(call[2]) }, 'tool_use'))
      }
      const result = users.flatMap(blocks).find((b) => b.type === 'tool_result' && b.tool_use_id === turn.id)
      if (!result || turn.done) return void say('ok')
      turn.done = true
      log.push({ event: 'called', name: turn.name, result: { content: typeof result.content === 'string' ? [{ text: result.content }] : result.content } })
      while (turn.wait && !existsSync(free)) await new Promise((r) => setTimeout(r, 100))
      if (turn.error) json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'erro de prova' } })
      else say('pronto')
      log.push({ event: 'finish', marker: 'E2E_DELIVERY:' + marker })
    })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${server.address().port}`
}
