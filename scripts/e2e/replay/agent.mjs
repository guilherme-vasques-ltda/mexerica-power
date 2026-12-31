import { appendFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { deterministic } from './deterministic.mjs'
import { freeTurn } from './free.mjs'
import { localTurn } from './local.mjs'
import { toolExchange } from '../fixture-mcp.mjs'

const reasons = new Set([
  'already_handled', 'app_unsure', 'approval_expired', 'cancelled', 'comm_error', 'invalid_command', 'locked', 'not_found',
  'notice_unavailable', 'policy_denied', 'protected_app', 'recipient_unknown', 'screen_unavailable',
  'target_changed', 'unconfirmed', 'unreachable', 'wrong_mode',
])
const statuses = new Set(['done', 'running', 'paused', 'failed', 'uncertain', 'cancelled', 'stopped', 'unreachable', 'unconfirmed'])
const active = new Set()

const effectKinds = new Set(['form', 'message', 'note', 'file', 'other'])

/** What each step of a list was, as words of the bench's own script: no text of the screen. */
export function stepLog(asked, report) {
  const over = Array.isArray(report?.steps) ? report.steps : []
  return asked.map((step, index) => {
    const seen = over.find((entry) => entry?.index === index)
    return {
      action: String(step.action),
      ...(step.action === 'keys' && /^[a-z+]{1,14}$/.test(step.keys) && { keys: step.keys }),
      ...(effectKinds.has(step.what) && { what: step.what }),
      status: seen ? (statuses.has(seen.status) ? seen.status : 'other') : 'not_run',
      ...(reasons.has(seen?.reason) && { reason: seen.reason }),
      ...(['saved', 'savedOnDesktop', 'sentItem', 'askedName', 'answered'].filter((key) => seen?.[key] === true)
        .reduce((all, key) => ({ ...all, [key]: true }), {})),
      ...(Number.isFinite(seen?.ms) && { ms: Math.round(seen.ms) }),
    }
  })
}

function detail(message) {
  return String(message?.result?.content?.find((part) => part.type === 'text')?.text
    ?? message?.error?.message ?? message?.error ?? message?.message ?? '')
}

function failure(text) {
  const code = text.split(/[:\s]/)[0]
  if (reasons.has(code)) return code
  if (/unknown tool|not found|unsupported method/i.test(text)) return 'unknown_tool'
  if (/newer Mexerica/i.test(text)) return 'old_desktop'
  if (/invalid|bad arguments/i.test(text)) return 'invalid'
  if (/unauthorized|forbidden|token|authentication/i.test(text)) return 'auth'
  if (/expired|stale|turn/i.test(text)) return 'stale_turn'
  return 'other'
}

export function classify({ message, status, initialize }) {
  const httpError = status < 200 || status >= 300
  const jsonRpcError = message?.error != null
  const toolError = message?.result?.isError === true
  const text = detail(message)
  const reason = httpError || jsonRpcError || toolError ? failure(text) : null
  const commStage = reason === 'comm_error' &&
    (text.includes('did not start any steps') ? 'before_steps' :
      text.includes('steps may have run') ? 'after_start' : 'unknown')
  return {
    http: status, httpError, jsonRpcError, toolError, initialize: Boolean(initialize),
    replyShape: !message ? 'not_json' : message.result ? 'result' : jsonRpcError ? 'error' : 'other',
    reason, ...(commStage && { commStage }),
  }
}

function reportOf(message) {
  const result = message?.result
  if (!result || result.isError) return null
  if (result.structuredContent) return result.structuredContent
  try {
    const legacy = JSON.parse(result.content?.find(({ type }) => type === 'text')?.text)
    return statuses.has(legacy.status) && Array.isArray(legacy.steps) ? legacy : null
  } catch {
    return null
  }
}

export async function replayPrompt(sessionId, text, send) {
  if (!process.env.E2E_ACP_LOG) return null
  const root = dirname(process.env.E2E_ACP_LOG)
  let row
  try { row = JSON.parse(readFileSync(join(root, 'replay-selection.json'), 'utf8')) } catch { return null }
  if (!row?.question || !text.includes(row.question)) return null
  if (active.has(row.id)) return { stopReason: 'end_turn' }
  active.add(row.id)
  const note = (entry) => appendFileSync(join(root, 'replay-events.jsonl'), JSON.stringify({ id: row.id, at: Date.now(), ...entry }) + '\n')
  let halted = false
  const step = async (steps) => {
    if (halted) return null
    if (steps.some((action) => !action)) {
      note({ event: 'target_missing' })
      return null
    }
    const started = Date.now()
    note({ event: 'call', count: steps.length, sends: steps.filter(({ ends }) => ends === 'send').length })
    try {
      const call = (args) => toolExchange(sessionId, 'tools/call', { name: 'skyberga_steps', arguments: { ...args, device: row.device } })
      let exchange = await call({ steps })
      let report = reportOf(exchange.message)
      for (let retry = 0; report?.work && ['running', 'paused'].includes(report.status) && retry < 6; retry++) {
        exchange = await call({ work: report.work })
        report = reportOf(exchange.message)
      }
      const statusesOfSteps = Array.isArray(report?.steps) ? report.steps.map(({ status, reason, saved, sentItem }) =>
        [statuses.has(status) ? status : 'other', reasons.has(reason) ? reason : null, saved === true, sentItem === true]) : []
      note({
        event: 'result',
        ms: Date.now() - started,
        status: statuses.has(report?.status) ? report.status : 'unavailable',
        ...classify(exchange),
        steps: statusesOfSteps,
        log: stepLog(steps, report),
      })
      halted = !report || ['paused', 'running', 'stopped', 'unreachable', 'cancelled'].includes(report.status)
        || statusesOfSteps.some(([, reason]) => ['already_handled', 'locked', 'policy_denied', 'protected_app'].includes(reason))
      return report
    } catch {
      halted = true
      note({ event: 'transport_error', ms: Date.now() - started })
      return null
    }
  }
  let answered = false
  try {
    note({ event: 'start' })
    const catalog = await toolExchange(sessionId, 'tools/list', {})
    const tools = catalog.message?.result?.tools
    note({
      event: 'catalog',
      ...classify(catalog),
      steps: Array.isArray(tools) && tools.some(({ name }) => name === 'skyberga_steps'),
      count: Array.isArray(tools) ? tools.length : null,
    })
    if (row.mode === 'free' && !await freeTurn(row, step, root, note)) return { stopReason: 'end_turn' }
    if (row.mode === 'local' && !await localTurn(row, step, root, note)) return { stopReason: 'end_turn' }
    if (row.mode === 'deterministic') await deterministic(row, step)
    send({ method: 'session/update', params: {
      sessionId,
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'A rodada terminou; confira o destino.' } },
    } })
    answered = true
  } catch {
    note({ event: 'driver_error' })
  } finally {
    note({ event: 'end', answered })
  }
  return { stopReason: 'end_turn' }
}
