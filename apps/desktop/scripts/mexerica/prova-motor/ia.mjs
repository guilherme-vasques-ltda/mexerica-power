// Made-up Anthropic API on this machine: no key, no cost. Answers every message with a known sentence.
import http from 'node:http'
let n = 0
const posted = new Set()
export const calls = []
export const serve = (port) => new Promise((ok, no) => http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
  const json = (o) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (q.url.includes('count_tokens')) return json({ input_tokens: 10 })
  if (!q.url.includes('/messages')) return json({ data: [{ type: 'model', id: 'claude-sonnet-5-6', display_name: 'Sonnet' }], has_more: false })
  const j = JSON.parse(b), users = j.messages.filter((m) => m.role === 'user'), last = JSON.stringify(users.at(-1)?.content ?? '')
  const asked = [...JSON.stringify(users).matchAll(/PERGUNTA-(\d+)/g)].at(-1)?.[1]
  const text = asked ? `RESPOSTA-${asked} da IA de teste.` : 'Pronto.'
  // A Bot speaks in its chat only through channel_post, so the made-up AI calls it once per question.
  const tool = j.tools?.find((t) => t.name.endsWith('channel_post'))?.name, channelId = [...JSON.stringify(users).matchAll(/channelId\W+([0-9a-f]{8}-[0-9a-f-]{27})/g)].at(-1)?.[1]
  const post = tool && asked && channelId && !posted.has(asked); if (post) posted.add(asked)
  const input = { label: 'Responder', channelId, text }
  calls.push({ n: ++n, tools: j.tools?.length ?? 0, stream: !!j.stream, asked, post: !!post })
  const msg = { id: `msg_${n}`, type: 'message', role: 'assistant', model: j.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }
  const id = `toolu_${n}`
  if (!j.stream) return json({ ...msg, content: [post ? { type: 'tool_use', id, name: tool, input } : { type: 'text', text }], stop_reason: post ? 'tool_use' : 'end_turn' })
  r.writeHead(200, { 'content-type': 'text/event-stream' })
  const s = (t, d) => r.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`)
  s('message_start', { message: msg }); s('content_block_start', { index: 0, content_block: post ? { type: 'tool_use', id, name: tool, input: {} } : { type: 'text', text: '' } }); s('content_block_delta', { index: 0, delta: post ? { type: 'input_json_delta', partial_json: JSON.stringify(input) } : { type: 'text_delta', text } }); s('content_block_stop', { index: 0 })
  s('message_delta', { delta: { stop_reason: post ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 9 } }); s('message_stop', {}); r.end()
}) }).on('error', no).listen(port, '127.0.0.1', ok))
