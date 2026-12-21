// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PluginOp } from './contract.ts'

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid plugin operation')

  return value as Record<string, unknown>
}
function text(value: unknown, limit = 200): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit)
    throw new Error('Invalid plugin field')

  return value
}
function id(value: unknown) {
  const result = text(value)

  if (!/^[\w.:-]+$/u.test(result)) throw new Error('Invalid plugin id')

  return result
}
function grants(value: unknown) {
  return Object.fromEntries(
    Object.entries(record(value)).map(([key, grant]) => {
      if (grant !== 'status' && grant !== 'approve') throw new Error('Invalid plugin grant')

      return [id(key), grant]
    }),
  )
}
function count(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new Error('Invalid plugin rule')

  return value
}
/** The send-without-the-card rule, or `null` to turn it off. */
function rule(value: unknown) {
  if (value === null) return null
  const raw = record(value)
  const steps = count(raw.maxSteps, 1, 6)
  const perDay = count(raw.maxPerDay, 1, 50)

  if (!Number.isInteger(steps) || !Number.isInteger(perDay)) throw new Error('Invalid plugin rule')

  return {
    maxSteps: steps,
    maxPerDay: perDay,
    ...(raw.spendLimit === undefined ? {} : { spendLimit: count(raw.spendLimit, 0.01, 100_000) }),
  }
}
function steps(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 6)
    throw new Error('Invalid plugin steps')

  return value.map((raw, index) => {
    const step = record(raw)

    if (typeof step.result !== 'boolean') throw new Error('Invalid result permission')
    if (
      step.after !== undefined &&
      (!Number.isInteger(step.after) || Number(step.after) < 0 || Number(step.after) >= index)
    )
      throw new Error('Invalid dependency')

    return {
      destination: id(step.destination),
      prompt: text(step.prompt, 8000),
      result: step.result,
      ...(step.after === undefined ? {} : { after: step.after }),
    }
  })
}

/** Every service this app can show; the server keeps the others' connections out of its answers. */
const services = ['capy', 'devin', 'cursor', 'paradev', 't3', 'cloudroom']

/** An allowlisted route and body. Never accepts URLs, account headers or arbitrary methods from IPC. */
export function pluginRequest(teamId: string, operation: PluginOp) {
  const op = record(operation)
  let body: Record<string, unknown>

  switch (op.kind) {
    case 'list':
      body = {
        kind: 'list',
        ...(op.sessionId === undefined ? {} : { sessionId: id(op.sessionId) }),
      }
      break
    case 'connect': {
      const raw = record(op.target)

      if (!services.includes(String(raw.provider))) throw new Error('Invalid provider')
      const target: Record<string, unknown> = {
        provider: raw.provider,
        project: text(raw.project, 1000),
      }

      for (const key of ['captain', 'organization', 'branch', 'host', 'agent', 'endpoint']) {
        if (raw[key] !== undefined) target[key] = text(raw[key], 1000)
      }
      if (raw.acuLimit !== undefined) {
        if (typeof raw.acuLimit !== 'number' || !Number.isFinite(raw.acuLimit) || raw.acuLimit <= 0)
          throw new Error('Invalid ACU limit')
        target.acuLimit = raw.acuLimit
      }
      body = {
        kind: op.kind,
        name: text(op.name),
        target,
        token: raw.provider === 't3' ? '' : text(op.token, 20_000),
        grants: grants(op.grants),
      }
      break
    }
    case 'reauthorize':
      body = { kind: op.kind, id: id(op.id), endpoint: text(op.endpoint, 512), token: '' }
      break
    case 'access':
      body = { kind: op.kind, id: id(op.id), grants: grants(op.grants) }
      break
    case 'autoDispatch':
      body = { kind: op.kind, id: id(op.id), botId: id(op.botId), rule: rule(op.rule) }
      break
    case 'overview':
      if (!Array.isArray(op.bots) || op.bots.length > 100) throw new Error('Invalid plugin bots')
      body = { kind: op.kind, id: id(op.id), bots: op.bots.map(id) }
      break
    case 'linkProject':
      body = {
        kind: op.kind,
        id: id(op.id),
        projectId: op.projectId === null ? null : id(op.projectId),
      }
      break
    case 'projectThread':
      body = { kind: op.kind, id: id(op.id), thread: id(op.thread) }
      break
    case 'captainMessages':
      if (op.before !== undefined && op.after !== undefined) throw new Error('Invalid page')
      body = {
        kind: op.kind,
        id: id(op.id),
        captain: id(op.captain),
        ...(op.before === undefined ? {} : { before: id(op.before) }),
        ...(op.after === undefined ? {} : { after: id(op.after) }),
      }
      break
    case 'captainSend':
      body = {
        kind: op.kind,
        id: id(op.id),
        captain: id(op.captain),
        text: text(op.text, 4000),
        clientKey: id(op.clientKey),
      }
      break
    case 'captainStop':
      body = { kind: op.kind, id: id(op.id), captain: id(op.captain) }
      break
    case 'disconnect':
    case 'refresh':
    case 'captains':
    case 'projectOverview':
      body = { kind: op.kind, id: id(op.id) }
      break
    case 'revise':
      body = { kind: op.kind, id: id(op.id), revision: text(op.revision), steps: steps(op.steps) }
      break
    case 'confirm':
    case 'cancel':
      body = { kind: op.kind, id: id(op.id), revision: text(op.revision) }
      break
    case 'followUp':
    case 'stop': {
      if (!Number.isInteger(op.index) || Number(op.index) < 0) throw new Error('Invalid step index')
      body = { kind: op.kind, id: id(op.id), index: op.index }
      if (op.kind === 'followUp') {
        if (typeof op.result !== 'boolean') throw new Error('Invalid result permission')
        body.prompt = text(op.prompt, 8000)
        body.result = op.result
      }
      break
    }
    default:
      throw new Error('Invalid plugin operation')
  }

  return {
    method: 'POST' as const,
    path: `/mexerica-plugins/${encodeURIComponent(id(teamId))}?services=${services.join(',')}`,
    body,
  }
}
