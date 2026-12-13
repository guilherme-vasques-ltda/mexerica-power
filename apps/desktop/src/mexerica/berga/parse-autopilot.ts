// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isRaw, list, present, text } from './parse-raw.ts'
import {
  AUTOPILOT_AUDIT_OUTCOMES,
  AUTOPILOT_CONFIDENCES,
  AUTOPILOT_DELIVERY_MODES,
  AUTOPILOT_PROPOSAL_ID,
  AUTOPILOT_REASON_CODES,
  AUTOPILOT_VERDICTS,
} from './types.ts'

import type { Raw } from './parse-raw.ts'
import type {
  AutopilotAuditEntry,
  AutopilotDiagnoseResult,
  AutopilotProposal,
  AutopilotSendResult,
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
