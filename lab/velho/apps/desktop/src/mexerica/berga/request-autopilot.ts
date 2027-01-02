// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  AUTOPILOT_COOLDOWN_OPTIONS,
  AUTOPILOT_INTERVAL_OPTIONS,
  AUTOPILOT_MAX_DAILY_AUTO_SEND_LIMIT,
  AUTOPILOT_MAX_DAILY_SCAN_LIMIT,
  AUTOPILOT_MAX_REPLY_CHARS,
  AUTOPILOT_MIN_DAILY_AUTO_SEND_LIMIT,
  AUTOPILOT_MIN_DAILY_SCAN_LIMIT,
  AUTOPILOT_PROPOSAL_ID,
  AUTOPILOT_REVIEW_DECISIONS,
  AUTOPILOT_RULE_DECISIONS,
  AUTOPILOT_UNREAD_DAYS,
  AUTOPILOT_UNREAD_LIMITS,
} from './types.ts'

import type { AutopilotSettingsPatch, BergaHttpRequest, BergaOperation } from './types.ts'

type Op<K extends BergaOperation['kind']> = Extract<BergaOperation, { kind: K }>

export type AutopilotOperationKind =
  | 'autopilotProposals'
  | 'autopilotDiagnose'
  | 'autopilotDismiss'
  | 'autopilotSend'
  | 'autopilotAudit'
  | 'autopilotSettings'
  | 'autopilotSetSettings'
  | 'autopilotRules'
  | 'autopilotSuggestRules'
  | 'autopilotAnswerRule'
  | 'autopilotReview'

const LOCALE_ID = /^[a-zA-Z0-9_-]{1,35}$/u
const INVALID_AUTOPILOT_SETTINGS = 'Invalid autopilot settings'

function checkedDigest(value: unknown): string {
  if (typeof value !== 'string' || !AUTOPILOT_PROPOSAL_ID.test(value)) throw new Error('Invalid id')

  return value
}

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

function assignUnreadPause(raw: Record<string, unknown>, out: AutopilotSettingsPatch): boolean {
  const limit = AUTOPILOT_UNREAD_LIMITS.find((entry) => entry === raw.unreadPauseLimit)
  const days = AUTOPILOT_UNREAD_DAYS.find((entry) => entry === raw.unreadPauseDays)

  if (limit !== raw.unreadPauseLimit || days !== raw.unreadPauseDays)
    throw new Error(INVALID_AUTOPILOT_SETTINGS)
  if (limit !== undefined) out.unreadPauseLimit = limit
  if (days !== undefined) out.unreadPauseDays = days

  return limit !== undefined || days !== undefined
}

function autopilotSettingsBody(input: unknown): AutopilotSettingsPatch {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error(INVALID_AUTOPILOT_SETTINGS)
  const raw = input as Record<string, unknown>
  const { revision } = raw

  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
    throw new Error(INVALID_AUTOPILOT_SETTINGS)
  const out: AutopilotSettingsPatch = { revision }
  const cadence = assignSettingsCadence(raw, out)
  let changed = assignUnreadPause(raw, out) || cadence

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

function sendAutopilotRequest(base: string, op: Op<'autopilotSend'>): BergaHttpRequest {
  const id = checkedDigest(op.id)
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

function answerRuleRequest(base: string, op: Op<'autopilotAnswerRule'>): BergaHttpRequest {
  const id = checkedDigest(op.id)
  const { revision } = op
  const decision = AUTOPILOT_RULE_DECISIONS.find((entry) => entry === op.decision)

  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision <= 0)
    throw new Error('Invalid revision')
  if (!decision) throw new Error('Invalid decision')

  return {
    method: 'POST',
    path: `${base}/autopilot/rules/${id}/answer`,
    body: { revision, decision },
  }
}

function reviewRequest(base: string, op: Op<'autopilotReview'>): BergaHttpRequest {
  const decision = AUTOPILOT_REVIEW_DECISIONS.find((entry) => entry === op.decision)

  if (!decision) throw new Error('Invalid decision')
  if (typeof op.askedAt !== 'string' || Number.isNaN(Date.parse(op.askedAt)))
    throw new Error('Invalid question')

  return {
    method: 'POST',
    path: `${base}/autopilot/review`,
    body: { askedAt: op.askedAt, decision },
  }
}

function localeBody(locale: unknown): { locale?: string } {
  return typeof locale === 'string' ? { locale: locale.slice(0, 35) } : {}
}

export function autopilotRequest(base: string, op: Op<AutopilotOperationKind>): BergaHttpRequest {
  if (op.kind === 'autopilotProposals')
    return { method: 'GET', path: `${base}/autopilot/proposals` }
  if (op.kind === 'autopilotAudit') return { method: 'GET', path: `${base}/autopilot/audit` }
  if (op.kind === 'autopilotSettings') return { method: 'GET', path: `${base}/autopilot/settings` }
  if (op.kind === 'autopilotRules') return { method: 'GET', path: `${base}/autopilot/rules` }
  if (op.kind === 'autopilotSetSettings')
    return {
      method: 'PUT',
      path: `${base}/autopilot/settings`,
      body: autopilotSettingsBody(op.settings),
    }
  if (op.kind === 'autopilotDiagnose')
    return { method: 'POST', path: `${base}/autopilot/diagnose`, body: localeBody(op.locale) }
  if (op.kind === 'autopilotSuggestRules')
    return { method: 'POST', path: `${base}/autopilot/rules/suggest`, body: localeBody(op.locale) }
  if (op.kind === 'autopilotSend') return sendAutopilotRequest(base, op)
  if (op.kind === 'autopilotReview') return reviewRequest(base, op)
  if (op.kind === 'autopilotAnswerRule') return answerRuleRequest(base, op)

  return {
    method: 'POST',
    path: `${base}/autopilot/proposals/${checkedDigest(op.id)}/dismiss`,
    body: {},
  }
}
