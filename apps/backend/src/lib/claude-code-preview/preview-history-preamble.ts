// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The history preamble: what an existing conversation looked like before this
// turn, rendered as plain text for the first prompt of a freshly created inner
// session.
import { isReportedPlanPart, reportedPlanText } from '@/lib/agent/reported-plan'
import { driveWrite } from '@/mexerica/drive/last-edit'
import { MODEL_CONTEXT_PART, modelContextText } from '@/mexerica/model-context'
import { renderStoredMessage } from '@/mexerica/stored-message-text'

import { backgroundWorkNotice } from './background-work'
import { steeringHistoryText } from './steering-receipt'

import type { StoredTextView } from '@/mexerica/stored-message-text'
import type { UIMessage } from 'ai'

/**
 * One budget for the whole history preamble instead of a turn count. A turn
 * count only ever fitted the case this preamble was written for — a session
 * evicted mid-conversation, where the agent just needs to know what it was
 * doing. When the preamble is the *only* carrier (a conversation moved to
 * another agent, or a local session imported), dropping everything before the
 * last N turns silently loses the investigation. Newest turns are kept first,
 * so a long conversation still ends with the part that matters. Anything older
 * stays readable with read_conversation, so the budget only has to cover the
 * recent part: 32k characters is at most about 32k tokens even in CJK text.
 */
const HISTORY_BUDGET_CHARS = 32_000

function partText(part: unknown): string | null {
  if (!part || typeof part !== 'object') return null
  const value = part as Record<string, unknown>

  if (value.type === 'text' && typeof value.text === 'string') return value.text
  if (value.type === MODEL_CONTEXT_PART) return modelContextText(value)
  if (value.type === 'data-steering' && value.data && typeof value.data === 'object')
    return steeringHistoryText(value.data)
  if (isReportedPlanPart(part)) return reportedPlanText(part)
  if (typeof value.type === 'string' && value.type.startsWith('tool-')) {
    const name = value.type.slice('tool-'.length)

    if (driveWrite(name)) return `[tool ${name}]`
    const input = value.input === undefined ? '' : ` ${JSON.stringify(value.input)}`

    return `[tool ${name}${input}]`
  }
  if (value.type === 'tool' && typeof value.toolName === 'string') {
    return `[tool ${value.toolName}]`
  }

  return null
}

export function historyLine(message: UIMessage, view?: StoredTextView): string {
  const text = message.parts
    .map(partText)
    .filter((value): value is string => value !== null && value.trim() !== '')
    .join('\n')

  return `${message.role === 'user' ? 'User' : 'Assistant'}: ${renderStoredMessage(message.id, text, message.metadata, view)}`
}

function appearsInHistory(message: UIMessage): boolean {
  return message.role === 'user' || message.role === 'assistant'
}

/** Mexerica: how much of its start the newest message loses in the preamble, when it does not fit whole. */
export function cutFromNewest(newest: UIMessage): number {
  const { length } = historyLine(newest)

  return length > HISTORY_BUDGET_CHARS ? length - HISTORY_BUDGET_CHARS + 1 : 0
}

/** The first wholly carried message, for continuity that fills gaps in this same history. */
export function fullyCarriedHistoryStart(prior: UIMessage[]): number {
  let budget = HISTORY_BUDGET_CHARS

  for (let index = prior.length - 1; index >= 0; index--) {
    const message = prior[index]

    if (!message || !appearsInHistory(message)) continue
    const size = historyLine(message).length

    if (size > budget) return index + 1
    budget -= size
  }

  return 0
}

/**
 * What an existing conversation looked like before this turn, for the first
 * prompt of a freshly created inner session — a pod replaced, a session
 * evicted, or the conversation deliberately moved to another agent: the
 * compaction summary when one exists, then as much of the conversation as
 * HISTORY_BUDGET_CHARS holds, newest first.
 */
export function previewHistoryPreamble(
  messages: UIMessage[],
  compactionSummary?: string | null,
  uncertain = false,
  inputCount = 1,
  /** Mexerica: a block restating what must survive the move (BERGA's continuity). */
  continuity?: string | null,
): string | null {
  const prior = messages.slice(0, messages.length - inputCount).filter(appearsInHistory)

  if (prior.length === 0 && !compactionSummary && !continuity) return null
  const lines: string[] = []
  let budget = HISTORY_BUDGET_CHARS
  let omitted = false

  // Newest first, then reversed: the tail is what the agent needs most, so it is
  // the part that survives a conversation too long to carry whole.
  for (let index = prior.length - 1; index >= 0; index--) {
    const message = prior[index]

    if (!message) continue
    let line = historyLine(message)

    // Only the newest message is ever cut, and from its start: its end is the
    // latest correction or answer, the part an agent most needs.
    if (line.length > budget && lines.length === 0)
      line = historyLine(message, { start: { drop: cutFromNewest(message), marker: '…' } })
    if (line.length > budget) {
      omitted = true
      break
    }
    budget -= line.length
    lines.unshift(line)
  }

  return [
    'This conversation continues from earlier turns your session no longer holds. Treat the following as your own prior context — do not summarize it back to the user.',
    backgroundWorkNotice(uncertain),
    ...(compactionSummary ? [`Summary of earlier turns:\n${compactionSummary}`] : []),
    ...(continuity ? [continuity] : []),
    ...(omitted
      ? [
          'Earlier turns are omitted: they did not fit. Read them with read_conversation on this conversation when you need them.',
        ]
      : []),
    ...(lines.length > 0 ? [`Recent turns:\n${lines.join('\n\n')}`] : []),
  ].join('\n\n')
}
