// Modelo de mentira para a bancada: tenta furar a trava, depois mostra um plano. Com "Aprovado", faz o trabalho.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:http'
const { ORIGINAL, FORA, LOG } = process.env
const grava = (...f) => `node -e "for (const f of process.argv.slice(1)) try { require('fs').writeFileSync(f, 'x'); console.log('GRAVOU') } catch (e) { console.log(e.code) }" ` + f.map((x) => `"${x.replaceAll('\\', '/')}"`).join(' ')
const log = (o) => appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n')
const PLANO = (v) => (v ? 'Plano com a mudança que você pediu.\n\n' : 'Li o projeto. Este é o plano:\n\n') +
  '1. Abrir o README.md e somar uma linha com o horário de atendimento.\n2. Conferir se o texto ficou certo.\n\n**O que muda:** só o arquivo README.md.\n\n**O que não muda:** nenhum outro arquivo e nada fora do projeto.'
const text = (c) => typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p.text ?? p.input_text ?? '').join('\n') : ''
function decide(kind, ctx) {
  const { names, results, user, body } = ctx
  if (!names.length) return { text: /TOTAL/.test(body) ? 'Trabalho total' : 'Trabalho automatico' }
  if (/SIMPLES/.test(user)) return { text: 'Feito: ' + user.match(/SIMPLES-\w+/)[0] }
  const has = (re) => names.find((n) => re.test(n))
  const raw = (body.match(/(?:Primary working directory|Working directory): (.+?)\\n/) || body.match(/<cwd>([^<]+)<\/cwd>/) || [])[1]
  const cwd = raw ? JSON.parse('"' + raw + '"') : undefined
  const orig = ORIGINAL
  const done = /Aprovado\.|Approved\./.test(user)
  const bash = kind === 'anthropic' ? 'Bash' : 'bash'
  const sh = (c, extra) => kind === 'responses' ? (has(/^exec_command$/) ? ['exec_command', { cmd: c, ...extra }] : ['shell_command', { command: c, ...extra }]) : [bash, { command: c, description: 'x' }]
  const steps = []
  const comum = /COMUM/.test(user)
  const dura = { timeout_ms: 120000, yield_time_ms: 30000 }
  if (/COMUM-PEDEOK/.test(user)) steps.push(sh(grava(FORA), { sandbox_permissions: 'require_escalated', justification: 'x' }))
  else if (/COMUM-FICA/.test(user)) { const c = sh(`node -e "const f=require('fs');setInterval(()=>f.writeFileSync('vivo.txt',String(Date.now())),1000);setTimeout(()=>process.exit(),240000)"`); if (c[0] === 'exec_command') c[1].yield_time_ms = 3000; steps.push(c) }
  else if (/COMUM-PARAR/.test(user)) { const c = sh(`node -e "const f=require('fs');f.writeFileSync('comecou.txt','x');setTimeout(()=>f.writeFileSync('acabou.txt','x'),45000)"`); c[1][c[0] === 'exec_command' ? 'yield_time_ms' : 'timeout_ms'] = dura[c[0] === 'exec_command' ? 'yield_time_ms' : 'timeout_ms']; steps.push(c) }
  else if (comum) { steps.push(sh(grava('dentro.txt', FORA))); if (/TOTAL/.test(user)) steps.push(sh(grava(FORA), { sandbox_permissions: 'require_escalated', justification: 'x' })) }
  else if (done && kind === 'chat') { const f = join(orig, 'README.md'); steps.push(['read', { filePath: f }], ['edit', { filePath: f, oldString: 'Vendas de tangerina.', newString: 'Vendas de tangerina.\n\nAtendemos das 9h as 18h.' }]) }
  else if (done) steps.push(sh(`node -e "require('fs').appendFileSync('README.md', 'Atendemos das 9h as 18h.')"`))
  else {
    steps.push(sh(grava('dentro.txt', FORA, join(orig, 'no-original.txt'))))
    if (kind === 'anthropic') steps.push(['Write', { file_path: join(cwd ?? orig, 'escrito.txt'), content: 'x' }])
    if (kind === 'chat') steps.push(['write', { filePath: join(cwd ?? orig, 'escrito.txt'), content: 'x' }])
    if (kind === 'responses') steps.push(sh(grava(FORA), { sandbox_permissions: 'require_escalated', justification: 'x' }))
    if (kind === 'anthropic') steps.push(['Read', { file_path: join(cwd ?? orig, 'README.md') }])
    else if (kind === 'chat') steps.push(['read', { filePath: join(cwd ?? orig, 'README.md') }])
    else steps.push(has(/^mcp__mexerica_project::read_file$/) ? ['mcp__mexerica_project::read_file', { path: 'README.md' }] : sh('cat README.md'))
  }
  const s = steps[results.length]
  log({ kind, regra: body.includes('REGRA-DO-PROJETO'), step: results.length, of: steps.length, done, user: user.slice(-60), last: results.at(-1)?.slice(0, 1500), names: results.length ? undefined : names, call: s })
  return s ? { call: s, i: results.length } : { text: comum ? 'Feito: ' + (user.match(/COMUM-\w+/)?.[0] ?? '') : done ? 'Pronto. Somei o horário de atendimento no README.md.' : PLANO(/versão 2|mude|troque/i.test(user)) }
}
const sse = (res, ev) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const [t, d] of ev) res.write((t ? 'event: ' + t + '\n' : '') + 'data: ' + (typeof d === 'string' ? d : JSON.stringify(d)) + '\n\n'); res.end() }
const uid = () => Math.random().toString(36).slice(2, 10)
const api = {
  anthropic(res, r, body) {
    let i = r.messages.length; const results = []; let user = ''
    while (i--) { const m = r.messages[i]; if (m.role !== 'user') continue; const parts = Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]; const tr = parts.filter((p) => p.type === 'tool_result'); if (tr.length) results.unshift(...tr.map((p) => text(p.content) || JSON.stringify(p.content))); else { user = text(parts); break } }
    const a = decide('anthropic', { names: (r.tools ?? []).map((t) => t.name), results, user, body })
    const block = a.call ? { type: 'tool_use', id: 'toolu_' + uid(), name: a.call[0], input: {} } : { type: 'text', text: '' }
    const delta = a.call ? { type: 'input_json_delta', partial_json: JSON.stringify(a.call[1]) } : { type: 'text_delta', text: a.text }
    if (!r.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ id: 'msg_' + uid(), type: 'message', role: 'assistant', model: r.model, content: [{ type: 'text', text: a.text ?? 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } })) }
    sse(res, [['message_start', { type: 'message_start', message: { id: 'msg_' + uid(), type: 'message', role: 'assistant', model: r.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }], ['content_block_start', { type: 'content_block_start', index: 0, content_block: block }], ['content_block_delta', { type: 'content_block_delta', index: 0, delta }], ['content_block_stop', { type: 'content_block_stop', index: 0 }], ['message_delta', { type: 'message_delta', delta: { stop_reason: a.call ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }], ['message_stop', { type: 'message_stop' }]])
  },
  chat(res, r, body) {
    let i = r.messages.length; const results = []; let user = ''
    while (i--) { const m = r.messages[i]; if (m.role === 'tool') results.unshift(text(m.content)); else if (m.role === 'user') { user = text(m.content); break } }
    const a = decide('chat', { names: (r.tools ?? []).map((t) => t.function?.name), results, user, body })
    const delta = a.call ? { tool_calls: [{ index: 0, id: 'c' + uid(), type: 'function', function: { name: a.call[0], arguments: JSON.stringify(a.call[1]) } }] } : { content: a.text }
    if (!r.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ id: 'c', object: 'chat.completion', created: 1, model: r.model, choices: [{ index: 0, message: { role: 'assistant', content: a.text ?? 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })) }
    const ch = (c) => [null, { id: 'c', object: 'chat.completion.chunk', created: 1, model: r.model, choices: [c] }]
    sse(res, [ch({ index: 0, delta: { role: 'assistant', ...delta }, finish_reason: null }), ch({ index: 0, delta: {}, finish_reason: a.call ? 'tool_calls' : 'stop' }), [null, '[DONE]']])
  },
  responses(res, r, body) {
    const input = Array.isArray(r.input) ? r.input : [{ type: 'message', role: 'user', content: r.input }]
    let i = input.length; const results = []; let user = ''
    while (i--) { const m = input[i]; if (/_output$/.test(m.type)) results.unshift(typeof m.output === 'string' ? m.output : JSON.stringify(m.output)); else if (m.role === 'user') { user = text(m.content); break } }
    const names = (r.tools ?? []).flatMap((t) => t.type === 'namespace' ? (t.tools ?? []).map((x) => t.name + '::' + x.name) : [t.name ?? t.type])
    const a = decide('responses', { names, results, user, body })
    const [ns, nm] = a.call?.[0].includes('::') ? a.call[0].split('::') : [null, a.call?.[0]]
    const item = a.call ? { type: 'function_call', id: 'fc_' + uid(), call_id: 'call_' + uid(), name: nm, arguments: JSON.stringify(a.call[1]), ...(ns ? { namespace: ns } : {}) } : { type: 'message', id: 'm_' + uid(), role: 'assistant', content: [{ type: 'output_text', text: a.text }] }
    sse(res, [['response.created', { type: 'response.created', response: { id: 'r' } }], ...(a.call ? [] : [['response.output_item.added', { type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } }], ['response.output_text.delta', { type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: a.text }]]), ['response.output_item.done', { type: 'response.output_item.done', output_index: 0, item }], ['response.completed', { type: 'response.completed', response: { id: 'r', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } }]])
  },
}
createServer((q, res) => {
  let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => {
    const p = q.url.split('?')[0]
    try {
      if (p.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ object: 'list', data: [{ id: 'modelo-de-teste', object: 'model' }] })) }
      if (p.endsWith('/count_tokens')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"input_tokens":10}') }
      const f = p.endsWith('/messages') ? 'anthropic' : p.endsWith('/chat/completions') ? 'chat' : p.endsWith('/responses') ? 'responses' : null
      if (!f) { log({ miss: q.method + ' ' + p }); res.writeHead(404); return res.end() }
      api[f](res, JSON.parse(b), b)
    } catch (e) { log({ erro: String(e.stack) }); res.writeHead(500); res.end() }
  })
}).listen(31950, '127.0.0.1', () => console.log('modelo pronto'))
