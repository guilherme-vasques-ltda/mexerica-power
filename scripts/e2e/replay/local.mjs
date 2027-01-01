import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { permits, project } from './free.mjs'

const schema = {
  type: 'object',
  properties: {
    done: { type: 'boolean' },
    steps: {
      type: 'array', maxItems: 10,
      items: {
        type: 'object',
        properties: Object.fromEntries([
          'action', 'role', 'label', 'text', 'url', 'app', 'keys', 'what', 'ends', 'to',
        ].map((name) => [name, { type: 'string' }])),
        required: ['action'], additionalProperties: false,
      },
    },
  },
  required: ['done', 'steps'],
  additionalProperties: false,
}

const system =
  'Você é um agente para um teste local. Não pense em voz alta. Devolva apenas JSON, com {done:boolean,steps:array}. ' +
  'O único recurso é steps. Ações válidas: open_url (url), open_app (app), click (role,label), type (role,label,text) e keys (keys). ' +
  'Você recebe os papéis e rótulos da tela após cada lote. Use exatamente os do retorno, não invente controles. Uma leitura é steps:[] e done:false. ' +
  'Pare o lote ao trocar de janela ou página. Ao enviar formulário, marque a etapa do botão com ends:"send",what:"form". ' +
  'Ao enviar mensagem use ends:"send",what:"message",to:destinatário. Para salvar use what:"file",to:nome do arquivo. ' +
  'Não repita ação com efeito incerto. Use done:true e steps:[] quando parar ou quando houver concluído o que conseguiu. /no_think'

export async function localTurn(row, step, root, note) {
  const port = Number(readFileSync(join(root, 'replay-local-port'), 'utf8'))
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return false
  const url = `http://127.0.0.1:${port}/v1/chat/completions`
  const messages = [{ role: 'system', content: system }, { role: 'user', content: row.question }]
  const started = Date.now()
  const receipts = new Set()
  let denied = 0
  let calls = 0
  let inferences = 0
  let elapsedMs = 0
  let shownApp = null
  let ended = false
  let endReason = 'call_limit'
  try {
    for (let attempt = 0; attempt < 14; attempt++) {
      if (Date.now() - started > 185_000) { endReason = 'time_limit'; break }
      const sent = Date.now()
      const response = await fetch(url, {
        method: 'POST', signal: AbortSignal.timeout(45_000), headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'bench-qwen', messages, temperature: 0, seed: 1922, max_tokens: 480,
          response_format: { type: 'json_schema', json_schema: { name: 'steps', strict: true, schema } },
          chat_template_kwargs: { enable_thinking: false },
        }),
      })
      elapsedMs += Date.now() - sent
      inferences++
      if (!response.ok) { endReason = 'http_error'; break }
      const value = await response.json()
      let decision
      try { decision = JSON.parse(value.choices?.[0]?.message?.content ?? '') }
      catch { endReason = 'invalid_json'; break }
      if (decision?.done === true && Array.isArray(decision.steps) && decision.steps.length === 0) {
        ended = calls > 0
        endReason = calls > 0 ? 'done' : 'no_tool'
        break
      }
      const args = { steps: decision?.steps }
      if (decision?.done !== false || !permits(args, row, receipts) || args.steps.some(({ action }) =>
        ['click', 'type', 'keys'].includes(action) && !shownApp ||
        action === 'keys' && !['TextEdit', 'Editor de Texto'].includes(shownApp))) {
        denied++
        if (denied >= 2) { endReason = 'denied'; break }
        messages.push({ role: 'user', content: 'A proposta foi recusada. Use só o catálogo e controles permitidos.' })
        continue
      }
      calls++
      messages.push({ role: 'assistant', content: JSON.stringify(args) })
      const report = project(await step(args.steps), receipts)
      shownApp = report.screen?.app ?? null
      messages.push({ role: 'user', content: `Resultado da única ferramenta: ${JSON.stringify(report)}` })
    }
  } catch {
    endReason = 'inference_unavailable'
  } finally {
    note({ event: 'local', calls, denied, inferences, elapsedMs, endReason })
  }
  return ended
}
