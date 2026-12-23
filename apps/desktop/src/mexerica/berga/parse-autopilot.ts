// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseGuardSettings, parseScheduleEvents } from './parse-autopilot-guards.ts'
import { isRaw, list, present, text } from './parse-raw.ts'
import {
  AUTOPILOT_AUDIT_OUTCOMES,
  AUTOPILOT_CONFIDENCES,
  AUTOPILOT_COOLDOWN_OPTIONS,
  AUTOPILOT_DEFAULT_COOLDOWN_MINUTES,
  AUTOPILOT_DEFAULT_DAILY_AUTO_SEND_LIMIT,
  AUTOPILOT_DELIVERY_MODES,
  AUTOPILOT_INTERVAL_OPTIONS,
  AUTOPILOT_MAX_DAILY_AUTO_SEND_LIMIT,
  AUTOPILOT_MAX_DAILY_SCAN_LIMIT,
  AUTOPILOT_MIN_DAILY_AUTO_SEND_LIMIT,
  AUTOPILOT_MIN_DAILY_SCAN_LIMIT,
  AUTOPILOT_PROPOSAL_ID,
  AUTOPILOT_REASON_CODES,
  AUTOPILOT_SKIP_REASONS,
  AUTOPILOT_VERDICTS,
} from './types.ts'

import type { Raw } from './parse-raw.ts'
import type {
  AutopilotActivity,
  AutopilotAuditEntry,
  AutopilotDiagnoseResult,
  AutopilotProposal,
  AutopilotSendResult,
  AutopilotSettings,
} from './types.ts'

function nonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function nonEmpty(value: unknown): string | null {
  const s = text(value)?.trim()

  if (!s) return null

  return s
}

export function parseAutopilotProposal(raw: Raw): AutopilotProposal | null {
  const id = text(raw.id)
  const sessionId = nonEmpty(raw.sessionId)
  const taskTitle = nonEmpty(raw.taskTitle)
  const summary = nonEmpty(raw.summary)
  const verdict = AUTOPILOT_VERDICTS.find((entry) => entry === raw.verdict)
  const reasonCode = AUTOPILOT_REASON_CODES.find((entry) => entry === raw.reasonCode)

  if (!id || !AUTOPILOT_PROPOSAL_ID.test(id) || !sessionId || !taskTitle || !summary) return null
  if (!verdict || !reasonCode) return null
  const suggestedReply = verdict === 'nudge' ? nonEmpty(raw.suggestedReply) : null

  if (verdict === 'nudge' && !suggestedReply) return null

  return {
    id,
    sessionId,
    taskTitle,
    verdict,
    reasonCode,
    summary,
    ...(suggestedReply ? { suggestedReply } : {}),
    confidence: AUTOPILOT_CONFIDENCES.find((entry) => entry === raw.confidence) ?? 'low',
    analyzedAt: text(raw.analyzedAt) ?? '',
  }
}

export function parseAutopilotProposals(raw: unknown): AutopilotProposal[] {
  if (!isRaw(raw) || !Array.isArray(raw.proposals)) throw new Error('Invalid autopilot proposals')

  return list(raw.proposals).map(parseAutopilotProposal).filter(present)
}

export function parseAutopilotDiagnose(raw: unknown): AutopilotDiagnoseResult {
  if (!isRaw(raw) || !Array.isArray(raw.proposals))
    throw new Error('Invalid autopilot diagnostic result')

  return {
    checked: nonNegativeInt(raw.checked),
    created: nonNegativeInt(raw.created),
    failed: nonNegativeInt(raw.failed),
    proposals: list(raw.proposals).map(parseAutopilotProposal).filter(present),
  }
}

export function parseAutopilotSend(raw: unknown): AutopilotSendResult {
  if (!isRaw(raw) || raw.ok !== true) throw new Error('Invalid autopilot send result')
  const id = text(raw.id)
  const sessionId = nonEmpty(raw.sessionId)
  const messageId = nonEmpty(raw.messageId)
  const sentAt = nonEmpty(raw.sentAt)
  const mode = AUTOPILOT_DELIVERY_MODES.find((entry) => entry === raw.mode)

  if (!id || !AUTOPILOT_PROPOSAL_ID.test(id) || !sessionId || !messageId || !sentAt || !mode)
    throw new Error('Invalid autopilot send result')

  return { ok: true, id, sessionId, messageId, sentAt, mode }
}

function parseAuditEntry(raw: Raw): AutopilotAuditEntry | null {
  const id = nonEmpty(raw.id)
  const proposalId = text(raw.proposalId)
  const sessionId = nonEmpty(raw.sessionId)
  const taskTitle = nonEmpty(raw.taskTitle)
  const mode = AUTOPILOT_DELIVERY_MODES.find((entry) => entry === raw.mode)
  const outcome = AUTOPILOT_AUDIT_OUTCOMES.find((entry) => entry === raw.outcome)
  const reasonCode = AUTOPILOT_REASON_CODES.find((entry) => entry === raw.reasonCode)

  if (!id || !proposalId || !AUTOPILOT_PROPOSAL_ID.test(proposalId) || !sessionId || !taskTitle)
    return null
  if (!mode || !outcome || !reasonCode) return null
  const detailCode = nonEmpty(raw.detailCode)
  const messageId = nonEmpty(raw.messageId)

  return {
    id,
    proposalId,
    sessionId,
    taskTitle,
    mode,
    outcome,
    reasonCode,
    ...(detailCode ? { detailCode } : {}),
    ...(messageId ? { messageId } : {}),
    createdAt: text(raw.createdAt) ?? '',
  }
}

export function parseAutopilotAudit(raw: unknown): AutopilotAuditEntry[] {
  if (!isRaw(raw) || !Array.isArray(raw.entries)) throw new Error('Invalid autopilot audit')

  return list(raw.entries).map(parseAuditEntry).filter(present)
}

export const parseAutopilotActivity = (raw: unknown): AutopilotActivity => ({
  entries: parseAutopilotAudit(raw),
  events: isRaw(raw) ? parseScheduleEvents(raw.events) : [],
})

const INVALID_SETTINGS = 'Invalid autopilot settings'

function parseDailyScanLimit(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < AUTOPILOT_MIN_DAILY_SCAN_LIMIT ||
    value > AUTOPILOT_MAX_DAILY_SCAN_LIMIT
  )
    throw new Error(INVALID_SETTINGS)

  return value
}

function parseAutoBounds(
  raw: Raw,
  scheduleEnabled: boolean,
): Pick<
  AutopilotSettings,
  | 'autonomousEnabled'
  | 'dailyAutoSendLimit'
  | 'cooldownMinutes'
  | 'autoSendsToday'
  | 'autoSendsRemainingToday'
> {
  const limitRaw = raw.dailyAutoSendLimit
  const dailyAutoSendLimit =
    typeof limitRaw === 'number' &&
    Number.isSafeInteger(limitRaw) &&
    limitRaw >= AUTOPILOT_MIN_DAILY_AUTO_SEND_LIMIT &&
    limitRaw <= AUTOPILOT_MAX_DAILY_AUTO_SEND_LIMIT
      ? limitRaw
      : AUTOPILOT_DEFAULT_DAILY_AUTO_SEND_LIMIT
  const cooldownMinutes =
    AUTOPILOT_COOLDOWN_OPTIONS.find((entry) => entry === raw.cooldownMinutes) ??
    AUTOPILOT_DEFAULT_COOLDOWN_MINUTES
  const autoSendsToday = nonNegativeInt(raw.autoSendsToday)
  const rem = raw.autoSendsRemainingToday
  const autoSendsRemainingToday =
    typeof rem === 'number' && Number.isSafeInteger(rem) && rem >= 0
      ? Math.min(rem, dailyAutoSendLimit)
      : Math.max(0, dailyAutoSendLimit - autoSendsToday)

  return {
    autonomousEnabled: scheduleEnabled && raw.autonomousEnabled === true,
    dailyAutoSendLimit,
    cooldownMinutes,
    autoSendsToday,
    autoSendsRemainingToday,
  }
}

function parseScheduleOptionalMeta(
  raw: Raw,
): Pick<
  AutopilotSettings,
  'nextScanAt' | 'lastScanAt' | 'lastAutoSendAt' | 'lastSkipReason' | 'lastSkipAt'
> {
  const nextScanAt = nonEmpty(raw.nextScanAt)
  const lastScanAt = nonEmpty(raw.lastScanAt)
  const lastAutoSendAt = nonEmpty(raw.lastAutoSendAt)
  const lastSkipReason = AUTOPILOT_SKIP_REASONS.find((entry) => entry === raw.lastSkipReason)
  const lastSkipAt = nonEmpty(raw.lastSkipAt)

  return {
    ...(nextScanAt ? { nextScanAt } : {}),
    ...(lastScanAt ? { lastScanAt } : {}),
    ...(lastAutoSendAt ? { lastAutoSendAt } : {}),
    ...(lastSkipReason ? { lastSkipReason } : {}),
    ...(lastSkipAt ? { lastSkipAt } : {}),
  }
}

export function parseAutopilotSettings(raw: unknown): AutopilotSettings {
  if (!isRaw(raw) || typeof raw.scheduleEnabled !== 'boolean' || typeof raw.paused !== 'boolean')
    throw new Error(INVALID_SETTINGS)
  const intervalMinutes = AUTOPILOT_INTERVAL_OPTIONS.find((entry) => entry === raw.intervalMinutes)

  if (!intervalMinutes) throw new Error(INVALID_SETTINGS)
  const dailyScanLimit = parseDailyScanLimit(raw.dailyScanLimit)
  const { revision } = raw

  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
    throw new Error(INVALID_SETTINGS)
  const scansToday = nonNegativeInt(raw.scansToday)
  const remaining = raw.scansRemainingToday
  const scansRemainingToday =
    typeof remaining === 'number' && Number.isSafeInteger(remaining) && remaining >= 0
      ? remaining
      : Math.max(0, dailyScanLimit - scansToday)

  return {
    scheduleEnabled: raw.scheduleEnabled,
    paused: raw.paused,
    intervalMinutes,
    dailyScanLimit,
    scansToday,
    scansRemainingToday,
    ...parseAutoBounds(raw, raw.scheduleEnabled),
    revision,
    quietNow: raw.quietNow === true,
    focusNow: raw.focusNow === true,
    ...parseScheduleOptionalMeta(raw),
    ...parseGuardSettings(raw),
  }
}
