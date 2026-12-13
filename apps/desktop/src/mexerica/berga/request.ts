import {
  AUTONOMY_ID,
  AUTOPILOT_COOLDOWN_OPTIONS,
  AUTOPILOT_INTERVAL_OPTIONS,
  AUTOPILOT_MAX_DAILY_AUTO_SEND_LIMIT,
  AUTOPILOT_MAX_DAILY_SCAN_LIMIT,
  AUTOPILOT_MAX_REPLY_CHARS,
  AUTOPILOT_MIN_DAILY_AUTO_SEND_LIMIT,
  AUTOPILOT_MIN_DAILY_SCAN_LIMIT,
  AUTOPILOT_PROPOSAL_ID,
  isMinute,
} from './types.ts'

import type {
  AutopilotSettingsPatch,
  BergaHttpRequest,
  BergaOperation,
  BriefPreferences,
} from './types.ts'

const ID = /^[\w.:-]{1,128}$/u
const NOTICE_ID = /^[\w.:-]{1,200}$/u
const PREFERENCE_KEYS = ['calendar', 'email', 'git', 'focus', 'digest'] as const

function checked(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid id')

  return value
}

const segment = (value: unknown) => encodeURIComponent(checked(value, ID))

function preferencesBody(input: unknown): Partial<BriefPreferences> {
  if (!input || typeof input !== 'object') throw new Error('Invalid preferences')
  const raw = input as Record<string, unknown>
  const out: Partial<BriefPreferences> = {}

  for (const key of PREFERENCE_KEYS) {
    const value = raw[key]

    if (typeof value === 'boolean') out[key] = value
  }
  for (const key of ['quietStart', 'quietEnd'] as const) {
    const minute = raw[key]

    if (isMinute(minute)) out[key] = minute
  }
  if (typeof raw.timeZone === 'string' && raw.timeZone.length <= 64) out.timeZone = raw.timeZone
  if (!Object.keys(out).length) throw new Error('Invalid preferences')

  return out
}

type Op<K extends BergaOperation['kind']> = Extract<BergaOperation, { kind: K }>

function towerRequest(base: string, op: Op<'tower'>): BergaHttpRequest {
  const cursor: unknown = op.cursor

  if (cursor === undefined) return { method: 'GET', path: `${base}/tower` }
  if (typeof cursor !== 'string' || cursor.length > 512) throw new Error('Invalid cursor')

  return { method: 'GET', path: `${base}/tower?${new URLSearchParams({ cursor })}` }
}

function answerRequest(base: string, op: Op<'answer'>): BergaHttpRequest {
  const accept: unknown = op.accept

  if (typeof accept !== 'boolean') throw new Error('Invalid answer')

  return { method: 'POST', path: `${base}/proposals/${segment(op.id)}/answer`, body: { accept } }
}

function autonomyRequest(base: string, op: Op<'autonomy'>): BergaHttpRequest {
  const id = checked(op.id, AUTONOMY_ID)
  const { revision } = op
  const decision: unknown = op.decision

  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('Invalid revision')
  if (decision !== 'enable' && decision !== 'dismiss' && decision !== 'revoke')
    throw new Error('Invalid decision')

  return { method: 'POST', path: `${base}/autonomy/${id}/answer`, body: { revision, decision } }
}

function routeWrite(base: string, op: Op<'setRoute'>): BergaHttpRequest {
  if (!Number.isSafeInteger(op.revision) || op.revision < 0) throw new Error('Invalid revision')
  const policy: unknown = op.policy

  if (policy !== null && (typeof policy !== 'object' || Array.isArray(policy)))
    throw new Error('Invalid policy')

  return {
    method: 'PUT',
    path: `${base}/bots/${segment(op.botId)}/route`,
    body: { revision: op.revision, policy: op.policy },
  }
}

/** The brief's writes: exactly one of a dismissal, an opening or preferences. */
function briefWrite(base: string, op: Op<'dismiss' | 'opened' | 'preferences'>): BergaHttpRequest {
  const path = `${base}/brief`

  if (op.kind === 'preferences')
    return { method: 'PUT', path, body: { preferences: preferencesBody(op.preferences) } }
  const id = checked(op.id, NOTICE_ID)

  return { method: 'PUT', path, body: op.kind === 'dismiss' ? { dismissId: id } : { openedId: id } }
}

function chatRequest(base: string, op: Op<'chat'>): BergaHttpRequest {
  const body = typeof op.locale === 'string' ? { locale: op.locale.slice(0, 35) } : {}

  return { method: 'POST', path: `${base}/chat`, body }
}

function diagnoseRequest(base: string, op: Op<'autopilotDiagnose'>): BergaHttpRequest {
  const body = typeof op.locale === 'string' ? { locale: op.locale.slice(0, 35) } : {}

  return { method: 'POST', path: `${base}/autopilot/diagnose`, body }
}

function sendAutopilotRequest(base: string, op: Op<'autopilotSend'>): BergaHttpRequest {
  const id = checked(op.id, AUTOPILOT_PROPOSAL_ID)
  const body: { reply?: string; locale?: string } = {}

  if (op.reply !== undefined) {
    if (
      typeof op.reply !== 'string' ||
      !op.reply.trim() ||
      op.reply.trim().length > AUTOPILOT_MAX_REPLY_CHARS
    )
      throw new Error('Invalid autopilot reply')
    body.reply = op.reply.trim()
  }
  if (typeof op.locale === 'string') body.locale = op.locale.slice(0, 35)

  return { method: 'POST', path: `${base}/autopilot/proposals/${id}/send`, body }
}

const LOCALE_ID = /^[a-zA-Z0-9_-]{1,35}$/u
const INVALID_AUTOPILOT_SETTINGS = 'Invalid autopilot settings'

function boundedInt(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(INVALID_AUTOPILOT_SETTINGS)

  return value
}

function assignSettingsCadence(raw: Record<string, unknown>, out: AutopilotSettingsPatch): boolean {
  let changed = false

  if (raw.intervalMinutes !== undefined) {
    const interval = AUTOPILOT_INTERVAL_OPTIONS.find((entry) => entry === raw.intervalMinutes)

    if (!interval) throw new Error(INVALID_AUTOPILOT_SETTINGS)
    out.intervalMinutes = interval
    changed = true
  }
  if (raw.dailyScanLimit !== undefined) {
    out.dailyScanLimit = boundedInt(
      raw.dailyScanLimit,
      AUTOPILOT_MIN_DAILY_SCAN_LIMIT,
      AUTOPILOT_MAX_DAILY_SCAN_LIMIT,
    )
    changed = true
  }
  if (raw.dailyAutoSendLimit !== undefined) {
    out.dailyAutoSendLimit = boundedInt(
      raw.dailyAutoSendLimit,
      AUTOPILOT_MIN_DAILY_AUTO_SEND_LIMIT,
      AUTOPILOT_MAX_DAILY_AUTO_SEND_LIMIT,
    )
    changed = true
  }
  if (raw.cooldownMinutes !== undefined) {
    const cooldown = AUTOPILOT_COOLDOWN_OPTIONS.find((entry) => entry === raw.cooldownMinutes)

    if (!cooldown) throw new Error(INVALID_AUTOPILOT_SETTINGS)
    out.cooldownMinutes = cooldown
    changed = true
  }

  return changed
}

function autopilotSettingsBody(input: unknown): AutopilotSettingsPatch {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error(INVALID_AUTOPILOT_SETTINGS)
  const raw = input as Record<string, unknown>
  const { revision } = raw

  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
    throw new Error(INVALID_AUTOPILOT_SETTINGS)
  const out: AutopilotSettingsPatch = { revision }
  let changed = assignSettingsCadence(raw, out)

  for (const key of ['scheduleEnabled', 'paused', 'autonomousEnabled'] as const) {
    if (raw[key] === undefined) continue
    if (typeof raw[key] !== 'boolean') throw new Error(INVALID_AUTOPILOT_SETTINGS)
    out[key] = raw[key]
    changed = true
  }
  if (raw.locale !== undefined) {
    if (typeof raw.locale !== 'string' || !LOCALE_ID.test(raw.locale))
      throw new Error(INVALID_AUTOPILOT_SETTINGS)
    out.locale = raw.locale
    changed = true
  }
  if (!changed) throw new Error(INVALID_AUTOPILOT_SETTINGS)

  return out
}

function autopilotRequest(
  base: string,
  op: Op<
    | 'autopilotProposals'
    | 'autopilotDiagnose'
    | 'autopilotDismiss'
    | 'autopilotSend'
    | 'autopilotAudit'
    | 'autopilotSettings'
    | 'autopilotSetSettings'
  >,
): BergaHttpRequest {
  if (op.kind === 'autopilotProposals')
    return { method: 'GET', path: `${base}/autopilot/proposals` }
  if (op.kind === 'autopilotAudit') return { method: 'GET', path: `${base}/autopilot/audit` }
  if (op.kind === 'autopilotSettings') return { method: 'GET', path: `${base}/autopilot/settings` }
  if (op.kind === 'autopilotSetSettings')
    return {
      method: 'PUT',
      path: `${base}/autopilot/settings`,
      body: autopilotSettingsBody(op.settings),
    }
  if (op.kind === 'autopilotDiagnose') return diagnoseRequest(base, op)
  if (op.kind === 'autopilotSend') return sendAutopilotRequest(base, op)

  return {
    method: 'POST',
    path: `${base}/autopilot/proposals/${checked(op.id, AUTOPILOT_PROPOSAL_ID)}/dismiss`,
    body: {},
  }
}

const HANDLERS: {
  [K in BergaOperation['kind']]: (base: string, op: Op<K>) => BergaHttpRequest
} = {
  capabilities: (base) => ({ method: 'GET', path: `${base}/capabilities` }),
  brief: (base) => ({ method: 'GET', path: `${base}/brief` }),
  attention: (base) => ({ method: 'GET', path: `${base}/attention` }),
  chat: chatRequest,
  tower: towerRequest,
  stop: (base, op) => ({
    method: 'POST',
    path: `${base}/requests/${segment(op.id)}/stop`,
    body: {},
  }),
  answer: answerRequest,
  autonomy: autonomyRequest,
  dismiss: briefWrite,
  opened: briefWrite,
  preferences: briefWrite,
  route: (base, op) => ({ method: 'GET', path: `${base}/bots/${segment(op.botId)}/route` }),
  setRoute: routeWrite,
  autopilotProposals: autopilotRequest,
  autopilotDiagnose: autopilotRequest,
  autopilotDismiss: autopilotRequest,
  autopilotSend: autopilotRequest,
  autopilotAudit: autopilotRequest,
  autopilotSettings: autopilotRequest,
  autopilotSetSettings: autopilotRequest,
}

/** Main's only way from an operation to an authenticated route; anything else throws. */
export function bergaRequest(teamId: string, op: BergaOperation): BergaHttpRequest {
  const base = `/teams/${segment(teamId)}/berga`
  // The renderer's value crosses IPC: it is checked, not trusted to match the type.
  const unchecked = op as BergaOperation | null | undefined

  if (!unchecked || !Object.hasOwn(HANDLERS, unchecked.kind))
    throw new Error('Invalid Berga request')
  const handler = HANDLERS[unchecked.kind] as (
    base: string,
    value: BergaOperation,
  ) => BergaHttpRequest

  return handler(base, unchecked)
}
