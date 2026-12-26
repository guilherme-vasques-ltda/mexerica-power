// Made-up Anthropic API on this machine: no key, no cost. Drives the browser tool by fixed scripts, one per message.
import http from 'node:http'
let n = 0
export const calls = []
export let schema
const SITE = 'http://127.0.0.1:4811/'
const tabOf = (s) => Number(/\\*"(?:tab|id)\\*":\s*(\d+)/.exec(s)?.[1] ?? 0)
let tab = 0
/** Each script: what the made-up Bot does, step by step, with the result of the step before. */
const SCRIPTS = {
  ABRIR: [() => ['browser', { action: 'open', url: SITE }], (r) => { tab = tabOf(r); return ['post', `ABRIU aba ${tab}`] }],
  OLHAR: [() => ['browser', { action: 'look', tab }], (r) => ['post', `OLHOU ${/Conta [\w-]+|Sem conta|Private step[^"\\]*|must authorize[^"\\]*|Control changed[^"\\]*/.exec(r)?.[0] ?? r.slice(0, 200)}`]],
  VOLTOU: [() => ['browser', { action: 'look', tab }], (r) => ['post', `VOLTOU ${/Conta [\w-]+|Sem conta|must authorize[^"\\]*/.exec(r)?.[0] ?? r.slice(0, 200)}`]],
}
const at = new Map()
export const serve = (port) => new Promise((ok, no) => http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
  const json = (o) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (q.url.includes('count_tokens')) return json({ input_tokens: 10 })
  if (!q.url.includes('/messages')) return json({ data: [{ type: 'model', id: 'claude-sonnet-5-6', display_name: 'Sonnet' }], has_more: false })
  const j = JSON.parse(b), users = j.messages.filter((m) => m.role === 'user'), all = JSON.stringify(users), last = JSON.stringify(users.at(-1)?.content ?? '')
  const marks = [...all.matchAll(/(ABRIR|OLHAR)-(\d+)|The person returned control[^(]*\(tab (\d+)\)/g)], m = marks.at(-1)
  const key = m ? (m[1] ? `${m[1]}-${m[2]}` : `VOLTOU-${marks.length}`) : '', script = SCRIPTS[key.split('-')[0]] ?? []
  const post = j.tools?.find((t) => t.name.endsWith('channel_post'))?.name, browser = j.tools?.find((t) => t.name.endsWith('local_browser'))?.name
  schema ??= j.tools?.find((t) => t.name.endsWith('local_browser'))?.input_schema
  const channelId = [...all.matchAll(/channelId\W+([0-9a-f]{8}-[0-9a-f-]{27})/g)].at(-1)?.[1]
  // Claude Code may hold the tool back until it is searched for by name.
  const held = browser ? undefined : /mcp__[\w-]+?__local_browser/.exec(b)?.[0], search = j.tools?.find((t) => t.name === 'ToolSearch')
  let use, i = at.get(key) ?? 0
  if (post && script[i] && held && search && !(at.get('search' + key) > 1)) { at.set('search' + key, (at.get('search' + key) ?? 0) + 1); use = { name: 'ToolSearch', input: { query: `select:${held}`, max_results: 1 } } }
  if (!use && post && (browser || held) && channelId && script[i]) { at.set(key, i + 1); const [kind, x] = script[i](last); use = kind === 'browser' ? { name: browser ?? held, input: x } : { name: post, input: { label: 'Responder', channelId, text: x } } }
  calls.push({ n: ++n, tools: j.tools?.length ?? 0, key, i, use: use?.input, browser: browser ?? held, names: n < 6 ? j.tools?.map((t) => t.name) : undefined, last: last.slice(-400) })
  const text = 'Pronto.', id = `toolu_${n}`, msg = { id: `msg_${n}`, type: 'message', role: 'assistant', model: j.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }
  if (!j.stream) return json({ ...msg, content: [use ? { type: 'tool_use', id, ...use } : { type: 'text', text }], stop_reason: use ? 'tool_use' : 'end_turn' })
  r.writeHead(200, { 'content-type': 'text/event-stream' })
  const s = (t, d) => r.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`)
  s('message_start', { message: msg }); s('content_block_start', { index: 0, content_block: use ? { type: 'tool_use', id, name: use.name, input: {} } : { type: 'text', text: '' } }); s('content_block_delta', { index: 0, delta: use ? { type: 'input_json_delta', partial_json: JSON.stringify(use.input) } : { type: 'text_delta', text } }); s('content_block_stop', { index: 0 })
  s('message_delta', { delta: { stop_reason: use ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 9 } }); s('message_stop', {}); r.end()
}) }).on('error', no).listen(port, '127.0.0.1', ok))
