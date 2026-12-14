// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isRaw, list, present, text } from './parse-raw.ts'
import { AUTOPILOT_PROPOSAL_ID, AUTOPILOT_RULE_KINDS, AUTOPILOT_RULE_STATUSES } from './types.ts'

import type { Raw } from './parse-raw.ts'
import type {
  AutopilotRule,
  AutopilotRuleAnswerResult,
  AutopilotRuleEvidence,
  AutopilotRulesList,
  AutopilotRulesSuggestResult,
} from './types.ts'

function nonEmpty(value: unknown): string | null {
  const s = text(value)?.trim()

  if (!s) return null

  return s
}

function nonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}

function parseEvidence(raw: Raw): AutopilotRuleEvidence | null {
  const sessionId = nonEmpty(raw.sessionId)
  const at = nonEmpty(raw.at)
  const quoteText = nonEmpty(raw.text)

  if (!sessionId || !at || !quoteText) return null

  return { sessionId, at, text: quoteText }
}

export function parseAutopilotRule(raw: Raw): AutopilotRule | null {
  const id = text(raw.id)
  const kind = AUTOPILOT_RULE_KINDS.find((entry) => entry === raw.kind)
  const status = AUTOPILOT_RULE_STATUSES.find((entry) => entry === raw.status)
  const title = nonEmpty(raw.title)
  const instruction = nonEmpty(raw.instruction)
  const createdAt = nonEmpty(raw.createdAt)
  const updatedAt = nonEmpty(raw.updatedAt)
  const revision = positiveInt(raw.revision)

  if (!id || !AUTOPILOT_PROPOSAL_ID.test(id) || !kind || !status || !title || !instruction)
    return null
  if (!createdAt || !updatedAt || revision === null) return null
  const evidence = list(raw.evidence).map(parseEvidence).filter(present)

  if (status === 'suggested' && !evidence.length) return null
  const enabledAt = nonEmpty(raw.enabledAt)
  const revokedAt = nonEmpty(raw.revokedAt)

  return {
    id,
    kind,
    status,
    title,
    instruction,
    evidence,
    revision,
    createdAt,
    updatedAt,
    ...(enabledAt ? { enabledAt } : {}),
    ...(revokedAt ? { revokedAt } : {}),
  }
}

export function parseAutopilotRules(raw: unknown): AutopilotRulesList {
  if (!isRaw(raw) || !Array.isArray(raw.rules)) throw new Error('Invalid autopilot rules')
  const maxEnabled =
    typeof raw.maxEnabled === 'number' && Number.isSafeInteger(raw.maxEnabled) && raw.maxEnabled > 0
      ? raw.maxEnabled
      : 12

  return {
    rules: list(raw.rules).map(parseAutopilotRule).filter(present),
    maxEnabled,
    memoryPaused: raw.memoryPaused === true,
  }
}

export function parseAutopilotRulesSuggest(raw: unknown): AutopilotRulesSuggestResult {
  const base = parseAutopilotRules(raw)
  const suggested = isRaw(raw) ? nonNegativeInt(raw.suggested) : 0

  return { ...base, suggested }
}

export function parseAutopilotRuleAnswer(raw: unknown): AutopilotRuleAnswerResult {
  if (!isRaw(raw) || raw.ok !== true || !isRaw(raw.rule))
    throw new Error('Invalid autopilot rule answer')
  const rule = parseAutopilotRule(raw.rule)

  if (!rule) throw new Error('Invalid autopilot rule answer')

  return { ok: true, rule }
}
