import { escapeSlackMrkdwn } from '@/lib/slack/mrkdwn'
import { brandPayload } from '@/mexerica/brand'

import type { ClosedInputRequest, DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { InputRequest, SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

export function truncatePlain(value: string, max: number): string {
  const trimmed = value.trim()

  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed
}

export const DECISION_CHOICE_ACTION_PREFIX = 'mexerica_decision_choice:'
export const DECISION_OPEN_ACTION = 'mexerica_decision_open'
export const MAX_SLACK_INLINE_OPTIONS = 5
export const SLACK_MRKDWN_BLOCK_MAX = 3000
export const SLACK_BUTTON_TEXT_MAX = 75
export const SLACK_PLAIN_TEXT_MAX = 3000
export const QUESTION_TEXT_MAX = 300
export const SENSITIVE_DECISION_TITLE = 'Sensitive input requested — answer in Mexerica.'
export const SENSITIVE_DECISION_FALLBACK = 'Sensitive input requested — answer in Mexerica.'

export const SLACK_ACTION_VALUE_MAX = 2000
const SLACK_MAX_BLOCKS = 50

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

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0

const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function parseDecisionChoiceValue(raw: string): DecisionChoicePayload | null {
  if (!raw || raw.length > SLACK_ACTION_VALUE_MAX) return null
  let parsed: unknown

  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const { sessionId, requestId, optionIndex, revision } = parsed as Record<string, unknown>

  if (
    !isNonEmptyString(sessionId) ||
    !isNonEmptyString(requestId) ||
    !isNonNegativeInt(optionIndex) ||
    !isNonNegativeInt(revision)
  ) {
    return null
  }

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

function blockWithinSlackLimits(block: Record<string, unknown>): boolean {
  if (block.type === 'section') {
    const text = (block.text as { text?: unknown } | undefined)?.text

    return typeof text === 'string' && text.length <= SLACK_MRKDWN_BLOCK_MAX
  }
  if (block.type === 'context') {
    const elements = Array.isArray(block.elements) ? block.elements : []

    return elements.every((el) => {
      const text = (el as { text?: unknown }).text

      return typeof text === 'string' && text.length <= SLACK_MRKDWN_BLOCK_MAX
    })
  }
  if (block.type === 'actions') {
    const elements = Array.isArray(block.elements) ? block.elements : []

    return elements.every((el) => {
      const item = el as { text?: { text?: unknown }; value?: unknown }
      const labelOk =
        typeof item.text?.text === 'string' && item.text.text.length <= SLACK_BUTTON_TEXT_MAX
      const valueOk =
        item.value === undefined ||
        (typeof item.value === 'string' && item.value.length <= SLACK_ACTION_VALUE_MAX)

      return labelOk && valueOk
    })
  }

  return true
}

export function blocksWithinSlackLimits(blocks: readonly unknown[]): boolean {
  const branded = brandPayload(blocks)

  if (branded.length > SLACK_MAX_BLOCKS) return false

  return branded.every(
    (block) =>
      Boolean(block) &&
      typeof block === 'object' &&
      blockWithinSlackLimits(block as Record<string, unknown>),
  )
}

export function buildSlackAnsweredCopy(slackUserId: string, chosenOption: string) {
  const safeUser = escapeSlackMrkdwn(slackUserId)
  const brandedOption = brandPayload(chosenOption)
  const safeFallbackChoice = escapeSlackMrkdwn(truncatePlain(brandedOption, 200))

  return {
    statusText: `✓ Answered in Slack by <@${safeUser}>`,
    chosenOption: brandedOption,
    fallbackText: clampEscapedMrkdwn(
      brandPayload(`✓ Answered in Slack by <@${safeUser}>: ${safeFallbackChoice}`),
      SLACK_MRKDWN_BLOCK_MAX,
    ),
  }
}

export function buildResolvedCopy(args: {
  resolution?: DecisionClosureMeta
  outcome?: ClosedInputRequest['outcome']
  question?: string
  sensitive?: boolean
}): {
  question?: string
  sensitive: boolean
  statusText: string
  chosenOption?: string
  fallbackText: string
  ephemeralText: string
} {
  const sensitive = Boolean(args.sensitive ?? args.resolution?.sensitive)
  const resolution = args.resolution
  const question = sensitive ? undefined : args.question

  if (resolution?.source === 'slack' && resolution.slackUserId && resolution.chosenOption) {
    return {
      question,
      sensitive,
      ...buildSlackAnsweredCopy(resolution.slackUserId, resolution.chosenOption),
      ephemeralText: 'This question was already answered in Slack.',
    }
  }
  if (resolution?.kind === 'dismissed') {
    return {
      question,
      sensitive,
      statusText: 'Dismissed in Mexerica',
      fallbackText: 'Dismissed in Mexerica',
      ephemeralText: 'This question was dismissed in Mexerica.',
    }
  }
  if (resolution?.kind === 'expired') {
    return {
      question,
      sensitive,
      statusText: 'Expired in Mexerica',
      fallbackText: 'Expired in Mexerica',
      ephemeralText: 'This question has expired.',
    }
  }
  if (resolution?.kind === 'withdrawn' || args.outcome === 'withdrawn') {
    return {
      question,
      sensitive,
      statusText: 'Withdrawn in Mexerica',
      fallbackText: 'Withdrawn in Mexerica',
      ephemeralText: 'This question was withdrawn in Mexerica.',
    }
  }

  return {
    question,
    sensitive,
    statusText: '✓ Answered in Mexerica',
    fallbackText: '✓ Answered in Mexerica',
    ephemeralText: 'This question was already answered in Mexerica.',
  }
}

export function buildResolvedDecisionBlocks(args: {
  question?: string
  statusText: string
  chosenOption?: string
  sensitive?: boolean
}): unknown[] {
  let header = ''

  if (args.sensitive) {
    header = `*${SENSITIVE_DECISION_TITLE}*\n`
  } else if (args.question) {
    header = `*${escapeSlackMrkdwn(truncatePlain(brandPayload(args.question), QUESTION_TEXT_MAX))}*\n`
  }
  const blocks: unknown[] = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: clampEscapedMrkdwn(
          brandPayload(`${header}${args.statusText}`),
          SLACK_MRKDWN_BLOCK_MAX,
        ),
      },
    },
  ]

  if (args.chosenOption && !args.sensitive) {
    blocks.push({
      type: 'section',
      text: {
        type: 'plain_text',
        text: truncatePlain(brandPayload(args.chosenOption), SLACK_PLAIN_TEXT_MAX),
        emoji: true,
      },
    })
  }

  return blocks
}

export function matchesRecordedSlackMessage(
  refs: readonly SlackDecisionMessageRef[] | undefined,
  target: { workspaceId: string; channel: string; ts: string; threadTs?: string },
): boolean {
  return Boolean(
    refs?.some(
      (ref) =>
        ref.workspaceId === target.workspaceId &&
        ref.channel === target.channel &&
        ref.ts === target.ts &&
        (!ref.threadTs || ref.threadTs === target.threadTs),
    ),
  )
}
