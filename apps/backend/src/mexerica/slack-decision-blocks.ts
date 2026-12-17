import { ownBody } from '@/lib/agent/tools-skilled/decision-tools'
import { escapeSlackMrkdwn } from '@/lib/slack/mrkdwn'
import { appLink } from '@/mexerica/app-link'
import { truncatePlain } from '@/routes/slack/shared'

import type { InputRequest } from '@/lib/agent/db/pending-decision'

export const DECISION_CHOICE_ACTION_PREFIX = 'mexerica_decision_choice:'
export const DECISION_OPEN_ACTION = 'mexerica_decision_open'
export const MAX_SLACK_INLINE_OPTIONS = 5
export const SLACK_MRKDWN_BLOCK_MAX = 3000
export const QUESTION_TEXT_MAX = 300
export const SENSITIVE_DECISION_TITLE = 'Sensitive input requested — answer in Mexerica.'
export const SENSITIVE_DECISION_FALLBACK = 'Sensitive input requested — answer in Mexerica.'

const SLACK_BUTTON_TEXT_MAX = 75
const SLACK_ACTION_VALUE_MAX = 2000
const BODY_TEXT_MAX = 1200

export const OWNER_ONLY_DECISION_CATEGORIES = new Set<InputRequest['category']>([
  'approval',
  'risk_tradeoff',
  'credential',
  'computer',
])

export type DecisionCardRequest = InputRequest & {
  mexericaConnect?: unknown
  mexericaSettings?: unknown
}

export type DecisionChoicePayload = {
  sessionId: string
  requestId: string
  optionIndex: number
  revision: number
}

export function isDecisionChoiceAction(actionId: string): boolean {
  return actionId.startsWith(DECISION_CHOICE_ACTION_PREFIX)
}

export function isDecisionOpenAction(actionId: string): boolean {
  return actionId === DECISION_OPEN_ACTION
}

export function decisionOpenUrl(sessionId: string, teamId?: string): string {
  const base = appLink('open')

  if (!teamId) return base
  const path = encodeURIComponent(`/teams/${teamId}/agent/${sessionId}`)

  return `${base}?path=${path}`
}

export function clampEscapedMrkdwn(escaped: string, max = SLACK_MRKDWN_BLOCK_MAX): string {
  if (escaped.length <= max) return escaped
  let cut = max - 1
  const ampIndex = escaped.lastIndexOf('&', cut)

  if (ampIndex !== -1 && ampIndex > cut - 5) {
    const semiIndex = escaped.indexOf(';', ampIndex)

    if (semiIndex === -1 || semiIndex >= cut) cut = ampIndex
  }

  return `${escaped.slice(0, Math.max(0, cut))}…`
}

export function encodeDecisionChoiceValue(payload: DecisionChoicePayload): string {
  return JSON.stringify({
    sessionId: payload.sessionId,
    requestId: payload.requestId,
    optionIndex: payload.optionIndex,
    revision: payload.revision,
  })
}

export function parseDecisionChoiceValue(raw: string): DecisionChoicePayload | null {
  if (!raw || raw.length > SLACK_ACTION_VALUE_MAX) return null
  let parsed: unknown

  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const record = parsed as Record<string, unknown>
  const { sessionId, requestId, optionIndex, revision } = record

  if (typeof sessionId !== 'string' || !sessionId.trim()) return null
  if (typeof requestId !== 'string' || !requestId.trim()) return null
  if (typeof optionIndex !== 'number' || !Number.isSafeInteger(optionIndex) || optionIndex < 0)
    return null
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) return null

  return { sessionId, requestId, optionIndex, revision }
}

export function isSensitiveSecretRequest(
  request: Pick<DecisionCardRequest, 'category' | 'secretName' | 'fields' | 'secretDestination'>,
): boolean {
  return (
    request.category === 'credential' ||
    Boolean(request.secretName) ||
    Boolean(request.fields?.length) ||
    Boolean(request.secretDestination)
  )
}

function isSpecialAppCard(request: DecisionCardRequest): boolean {
  return (
    isSensitiveSecretRequest(request) ||
    request.category === 'computer' ||
    Boolean(request.desktop) ||
    Boolean(request.providers?.length) ||
    Boolean(request.credentials?.length) ||
    request.mexericaConnect !== undefined ||
    request.mexericaSettings !== undefined
  )
}

export function canAnswerInlineInSlack(request: DecisionCardRequest, sessionId: string): boolean {
  if (isSpecialAppCard(request) || request.multiSelect || request.questions?.length) return false
  const options = request.options

  if (!options || options.length === 0 || options.length > MAX_SLACK_INLINE_OPTIONS) return false
  if (options.some((option) => typeof option !== 'string' || !option.trim())) return false
  const probe = encodeDecisionChoiceValue({
    sessionId,
    requestId: request.id,
    optionIndex: options.length - 1,
    revision: request.revision ?? 0,
  })

  return probe.length <= SLACK_ACTION_VALUE_MAX
}

function cardIcon(request: DecisionCardRequest): string {
  if (isSensitiveSecretRequest(request)) return '🔐'
  if (request.category === 'computer' || request.desktop) return '🖥️'
  if (request.category === 'approval' || request.category === 'risk_tradeoff') return '⚠️'
  if (request.category === 'integration') return '🔌'

  return '❓'
}

function nonInlineHint(request: DecisionCardRequest): string {
  if (isSensitiveSecretRequest(request))
    return 'This request asks for sensitive information and must be answered in Mexerica.'
  if (request.category === 'computer' || request.desktop)
    return 'This request requires taking over a desktop in Mexerica.'
  if (
    request.providers?.length ||
    request.credentials?.length ||
    request.mexericaConnect !== undefined ||
    request.mexericaSettings !== undefined
  )
    return 'This request needs to be completed in the Mexerica app.'
  if (request.questions?.length)
    return 'This decision has multiple questions. Open in Mexerica to answer.'
  if (request.multiSelect)
    return 'This decision allows selecting multiple options. Open in Mexerica to answer.'
  if (request.options && request.options.length > MAX_SLACK_INLINE_OPTIONS)
    return 'This decision has more options than Slack buttons support. Open in Mexerica to answer.'

  return 'This question requires a written answer. Open in Mexerica to reply.'
}

function buildMainSectionText(request: DecisionCardRequest): string {
  if (isSensitiveSecretRequest(request)) return `🔐 *${SENSITIVE_DECISION_TITLE}*`
  const title = `${cardIcon(request)} *${escapeSlackMrkdwn(truncatePlain(request.question, QUESTION_TEXT_MAX))}*`
  const body = ownBody(request.body, request.questions)?.trim()
  const raw = body ? `${title}\n\n${escapeSlackMrkdwn(truncatePlain(body, BODY_TEXT_MAX))}` : title

  return clampEscapedMrkdwn(raw, SLACK_MRKDWN_BLOCK_MAX)
}

function buildLongOptionLegendBlock(options: readonly string[]): Record<string, unknown> {
  const legend = options
    .map(
      (option, index) => `${String(index + 1)}. ${escapeSlackMrkdwn(truncatePlain(option, 240))}`,
    )
    .join('\n')

  return {
    type: 'section',
    text: { type: 'mrkdwn', text: clampEscapedMrkdwn(legend, SLACK_MRKDWN_BLOCK_MAX) },
  }
}

export function buildDecisionFallbackText(request: DecisionCardRequest): string {
  if (isSensitiveSecretRequest(request)) return SENSITIVE_DECISION_FALLBACK

  return `Decision needed: ${escapeSlackMrkdwn(truncatePlain(request.question, QUESTION_TEXT_MAX))}`
}

export function buildDecisionCardBlocks(args: {
  sessionId: string
  teamId?: string
  request: DecisionCardRequest
}): unknown[] {
  const { sessionId, teamId, request } = args

  if (canAnswerInlineInSlack(request, sessionId) && request.options) {
    const revision = request.revision ?? 0
    const hasLongOption = request.options.some(
      (option) => option.trim().length > SLACK_BUTTON_TEXT_MAX,
    )
    const buttons = request.options.map((option, optionIndex) => ({
      type: 'button',
      ...(optionIndex === 0 ? { style: 'primary' } : {}),
      action_id: `${DECISION_CHOICE_ACTION_PREFIX}${String(optionIndex)}`,
      text: {
        type: 'plain_text',
        text: truncatePlain(option, SLACK_BUTTON_TEXT_MAX),
        emoji: true,
      },
      value: encodeDecisionChoiceValue({ sessionId, requestId: request.id, optionIndex, revision }),
    }))
    const hint = OWNER_ONLY_DECISION_CATEGORIES.has(request.category)
      ? 'Only the conversation owner can answer this decision. Open in Mexerica to reply with custom text.'
      : 'Choose an option above, or open in Mexerica to reply with custom text.'

    return [
      { type: 'section', text: { type: 'mrkdwn', text: buildMainSectionText(request) } },
      ...(hasLongOption ? [buildLongOptionLegendBlock(request.options)] : []),
      { type: 'actions', elements: buttons },
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: clampEscapedMrkdwn(hint, SLACK_MRKDWN_BLOCK_MAX) }],
      },
    ]
  }

  return [
    { type: 'section', text: { type: 'mrkdwn', text: buildMainSectionText(request) } },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: clampEscapedMrkdwn(nonInlineHint(request), SLACK_MRKDWN_BLOCK_MAX),
        },
      ],
    },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          action_id: DECISION_OPEN_ACTION,
          text: { type: 'plain_text', text: 'Open in Mexerica', emoji: true },
          url: decisionOpenUrl(sessionId, teamId),
        },
      ],
    },
  ]
}
