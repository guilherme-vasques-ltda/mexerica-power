import { ownBody } from '@/lib/agent/tools-skilled/decision-tools'
import { escapeSlackMrkdwn } from '@/lib/slack/mrkdwn'
import { appLink } from '@/mexerica/app-link'
import { brandPayload } from '@/mexerica/brand'
import { truncatePlain } from '@/routes/slack/shared'

import {
  DECISION_CHOICE_ACTION_PREFIX,
  DECISION_OPEN_ACTION,
  MAX_SLACK_INLINE_OPTIONS,
  OWNER_ONLY_DECISION_CATEGORIES,
  QUESTION_TEXT_MAX,
  SENSITIVE_DECISION_FALLBACK,
  SENSITIVE_DECISION_TITLE,
  SLACK_ACTION_VALUE_MAX,
  SLACK_BUTTON_TEXT_MAX,
  SLACK_MRKDWN_BLOCK_MAX,
  blocksWithinSlackLimits,
  clampEscapedMrkdwn,
  encodeDecisionChoiceValue,
  isSensitiveSecretRequest,
} from './slack-decision-format'

import type { DecisionCardRequest } from './slack-decision-format'

export {
  DECISION_CHOICE_ACTION_PREFIX,
  DECISION_OPEN_ACTION,
  MAX_SLACK_INLINE_OPTIONS,
  OWNER_ONLY_DECISION_CATEGORIES,
  QUESTION_TEXT_MAX,
  SENSITIVE_DECISION_FALLBACK,
  SENSITIVE_DECISION_TITLE,
  SLACK_BUTTON_TEXT_MAX,
  SLACK_MRKDWN_BLOCK_MAX,
  SLACK_PLAIN_TEXT_MAX,
  blocksWithinSlackLimits,
  clampEscapedMrkdwn,
  encodeDecisionChoiceValue,
  isDecisionChoiceAction,
  isDecisionOpenAction,
  isSensitiveSecretRequest,
  parseDecisionChoiceValue,
} from './slack-decision-format'
export type { DecisionCardRequest, DecisionChoicePayload } from './slack-decision-format'

const MAX_TOTAL_INLINE_OPTIONS_CHARS = 8000
const BODY_TEXT_MAX = 1200

export function decisionOpenUrl(sessionId: string, teamId?: string): string {
  const base = appLink('open')

  if (!teamId) return base
  const path = encodeURIComponent(`/teams/${teamId}/agent/${sessionId}`)

  return `${base}?path=${path}`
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

function formatNumberedButtonLabel(option: string, index: number): string {
  const branded = brandPayload(option).trim()

  return truncatePlain(`${String(index + 1)}. ${branded}`, SLACK_BUTTON_TEXT_MAX)
}

function buildInlineOptionSections(options: readonly string[]): Record<string, unknown>[] | null {
  const brandedOptions = options.map((option) => brandPayload(option).trim())

  if (brandedOptions.some((branded) => !branded)) return null
  // Distinct choices whose visible text converges after branding must fall back to Mexerica.
  if (new Set(brandedOptions).size !== brandedOptions.length) return null
  // Always list every option in full numbered sections above the buttons so Slack's visual
  // button truncation (~30 chars) can never hide differences between alternatives.
  const sections: Record<string, unknown>[] = []
  let totalChars = 0

  for (const [index, branded] of brandedOptions.entries()) {
    const rendered = brandPayload(`*${String(index + 1)}.* ${escapeSlackMrkdwn(branded)}`)

    if (rendered.length > SLACK_MRKDWN_BLOCK_MAX) return null
    totalChars += rendered.length
    if (totalChars > MAX_TOTAL_INLINE_OPTIONS_CHARS) return null
    sections.push({ type: 'section', text: { type: 'mrkdwn', text: rendered } })
  }

  return sections
}

export function canAnswerInlineInSlack(request: DecisionCardRequest, sessionId: string): boolean {
  if (isSpecialAppCard(request) || request.multiSelect || request.questions?.length) return false
  const options = request.options

  if (!options || options.length === 0 || options.length > MAX_SLACK_INLINE_OPTIONS) return false
  if (options.some((option) => typeof option !== 'string' || !option.trim())) return false
  const probe = brandPayload(
    encodeDecisionChoiceValue({
      sessionId,
      requestId: request.id,
      optionIndex: options.length - 1,
      revision: request.revision ?? 0,
    }),
  )

  if (probe.length > SLACK_ACTION_VALUE_MAX) return false

  return buildInlineOptionSections(options) !== null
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
  if (request.options?.length)
    return 'This decision has options that are too long or numerous for Slack buttons. Open in Mexerica to answer.'

  return 'This question requires a written answer. Open in Mexerica to reply.'
}

function buildMainSectionText(request: DecisionCardRequest): string {
  if (isSensitiveSecretRequest(request)) return `🔐 *${SENSITIVE_DECISION_TITLE}*`
  const brandedQuestion = brandPayload(request.question)
  const title = `${cardIcon(request)} *${escapeSlackMrkdwn(truncatePlain(brandedQuestion, QUESTION_TEXT_MAX))}*`
  const body = ownBody(request.body, request.questions)?.trim()
  const brandedBody = body ? brandPayload(body) : ''
  const raw = brandedBody
    ? `${title}\n\n${escapeSlackMrkdwn(truncatePlain(brandedBody, BODY_TEXT_MAX))}`
    : title

  return clampEscapedMrkdwn(brandPayload(raw), SLACK_MRKDWN_BLOCK_MAX)
}

export function buildDecisionFallbackText(request: DecisionCardRequest): string {
  if (isSensitiveSecretRequest(request)) return SENSITIVE_DECISION_FALLBACK
  const brandedQuestion = brandPayload(request.question)
  const raw = `Decision needed: ${escapeSlackMrkdwn(truncatePlain(brandedQuestion, QUESTION_TEXT_MAX))}`

  return clampEscapedMrkdwn(brandPayload(raw), SLACK_MRKDWN_BLOCK_MAX)
}

export const PUBLISH_CORRELATION_BLOCK_PREFIX = 'mx_dec_pub_'

export const buildPublishCorrelationBlockId = (correlationId: string): string =>
  `${PUBLISH_CORRELATION_BLOCK_PREFIX}${correlationId}`

function buildLinkOnlyBlocks(
  sessionId: string,
  teamId: string | undefined,
  request: DecisionCardRequest,
  correlationId?: string,
): unknown[] {
  return [
    {
      type: 'section',
      ...(correlationId ? { block_id: buildPublishCorrelationBlockId(correlationId) } : {}),
      text: { type: 'mrkdwn', text: buildMainSectionText(request) },
    },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: clampEscapedMrkdwn(brandPayload(nonInlineHint(request)), SLACK_MRKDWN_BLOCK_MAX),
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

export function buildDecisionCardBlocks(args: {
  sessionId: string
  teamId?: string
  request: DecisionCardRequest
  correlationId?: string
}): unknown[] {
  const { sessionId, teamId, request, correlationId } = args

  if (canAnswerInlineInSlack(request, sessionId) && request.options) {
    const optionSections = buildInlineOptionSections(request.options)

    if (optionSections) {
      const revision = request.revision ?? 0
      const buttons = request.options.map((option, optionIndex) => ({
        type: 'button',
        ...(optionIndex === 0 ? { style: 'primary' } : {}),
        action_id: `${DECISION_CHOICE_ACTION_PREFIX}${String(optionIndex)}`,
        text: {
          type: 'plain_text',
          text: formatNumberedButtonLabel(option, optionIndex),
          emoji: true,
        },
        value: encodeDecisionChoiceValue({
          sessionId,
          requestId: request.id,
          optionIndex,
          revision,
        }),
      }))
      const hint = OWNER_ONLY_DECISION_CATEGORIES.has(request.category)
        ? 'Only the conversation owner can answer this decision. Open in Mexerica to reply with custom text.'
        : 'Choose an option above, or open in Mexerica to reply with custom text.'
      const inlineBlocks: unknown[] = [
        {
          type: 'section',
          ...(correlationId ? { block_id: buildPublishCorrelationBlockId(correlationId) } : {}),
          text: { type: 'mrkdwn', text: buildMainSectionText(request) },
        },
        ...optionSections,
        { type: 'actions', elements: buttons },
        {
          type: 'context',
          elements: [
            {
              type: 'mrkdwn',
              text: clampEscapedMrkdwn(brandPayload(hint), SLACK_MRKDWN_BLOCK_MAX),
            },
          ],
        },
      ]

      if (blocksWithinSlackLimits(inlineBlocks)) return inlineBlocks
    }
  }

  return buildLinkOnlyBlocks(sessionId, teamId, request, correlationId)
}

export function collectUniqueSlackCardTargets(
  slackWorkspaceId: string,
  teamId: string,
  clickedTarget: { channel: string; ts: string },
  recordedRefs: readonly { workspaceId: string; channel: string; ts: string; teamId?: string }[],
): { channel: string; ts: string; teamId: string }[] {
  const targets: { channel: string; ts: string; teamId: string }[] = []
  const seen = new Set<string>()
  const pushTarget = (channel: string, ts: string, targetTeamId: string) => {
    const key = `${channel}:${ts}`

    if (seen.has(key)) return
    seen.add(key)
    targets.push({ channel, ts, teamId: targetTeamId })
  }

  pushTarget(clickedTarget.channel, clickedTarget.ts, teamId)
  for (const ref of recordedRefs) {
    if (ref.workspaceId === slackWorkspaceId) pushTarget(ref.channel, ref.ts, ref.teamId ?? teamId)
  }

  return targets
}
