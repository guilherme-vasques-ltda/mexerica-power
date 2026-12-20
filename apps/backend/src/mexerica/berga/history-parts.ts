// How BERGA's continuity reads a stored transcript: tool calls under each
// provider's naming, files in each form a message carries them, and where the
// turns the native history preamble keeps verbatim begin.
import type { UIMessage } from 'ai'

/** previewHistoryPreamble's own budget: turns inside it already reach the agent verbatim. */
const PREAMBLE_BUDGET_CHARS = 32_000

export const LINE_CHARS = 400
const MAX_ITEMS = 12

/** Tools whose completed call changed something: a new provider must not issue them again. */
const ACTING_TOOLS = new Set([
  'berga_delegate',
  'berga_propose_bot',
  'berga_propose_loop_action',
  'berga_stop',
  'request_user_decision',
])

export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, ' ').trim()

  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

export function rawToolName(part: Record<string, unknown>): string | null {
  if (typeof part.toolName === 'string') return part.toolName
  if (typeof part.type === 'string' && part.type.startsWith('tool-'))
    return part.type.slice('tool-'.length)

  return null
}

/** The classic tool name under the forms providers report: `mcp__server__x`, `mcp.server.x`. */
export function bergaToolName(part: Record<string, unknown>): string | null {
  const raw = rawToolName(part)

  if (!raw) return null
  if (raw.startsWith('mcp__')) {
    const separator = raw.indexOf('__', 'mcp__'.length + 1)

    if (separator > 0) return raw.slice(separator + 2)
  }
  if (raw.startsWith('mcp.')) {
    const separator = raw.indexOf('.', 'mcp.'.length + 1)

    if (separator > 0) return raw.slice(separator + 1)
  }

  return raw
}

export function messageText(message: UIMessage): string {
  return message.parts
    .map((part) => {
      const value = record(part)

      return value?.type === 'text' ? stringOr(value.text, '') : ''
    })
    .filter((text) => text.trim() !== '')
    .join('\n')
}

/** The card a message answers, when it is the server's record of a person's answer. */
export function answerOf(message: UIMessage): string | null {
  const metadata = record(message.metadata)

  return metadata?.source === 'nuphos' && typeof metadata.requestId === 'string'
    ? metadata.requestId
    : null
}

/** The upload record a part carries: the Desktop's card, an attachment, or a steer's files. */
function uploadOf(value: Record<string, unknown>): Record<string, unknown> | null {
  if (value.type === 'transfer-upload') return value
  const data = record(value.data)

  if (value.type === 'data-attachment') return data
  if (value.type === 'data-steering') return record(data?.upload)

  return null
}

/** Names of the files a message carried, in any form the transcript stores them. */
export function fileNames(part: unknown): string[] {
  const value = record(part)

  if (!value) return []
  if (value.type === 'file') return [stringOr(value.filename, stringOr(value.mediaType, 'file'))]
  const files = uploadOf(value)?.files

  return (Array.isArray(files) ? files : [])
    .map((file) => record(file)?.fileName)
    .filter((name): name is string => typeof name === 'string' && name.trim() !== '')
}

function inputSummary(input: unknown): string {
  const value = record(input)

  if (!value) return ''
  if (Array.isArray(value.steps)) {
    const titles = value.steps
      .map((step) => record(step)?.title)
      .filter((title): title is string => typeof title === 'string')

    return titles.length ? `: ${titles.join('; ')}` : ''
  }
  const label = value.question ?? value.title ?? value.name ?? value.requestId

  return typeof label === 'string' ? `: ${label}` : ''
}

/**
 * Where the turns the preamble carries verbatim start, measured as it measures
 * them (newest first). Only what lies before it is restated, so the block never
 * repeats the recent turns.
 */
export function recentStart(prior: UIMessage[]): number {
  let budget = PREAMBLE_BUDGET_CHARS

  for (let index = prior.length - 1; index >= 0; index--) {
    const message = prior[index]

    if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue
    const length = JSON.stringify(message.parts).length

    if (length > budget) return index + 1
    budget -= length
  }

  return 0
}

/** The newest entries of a list, with a count of those left out. */
export function newest(lines: string[]): string[] {
  if (lines.length <= MAX_ITEMS) return lines
  const older = lines.length - MAX_ITEMS

  return [`- (${String(older)} older entries left out)`, ...lines.slice(-MAX_ITEMS)]
}

/** What the transcript itself records: answers, questions asked, files and acting calls. */
export type TranscriptFacts = {
  answered: Map<string, string>
  asked: Map<string, string>
  evidence: string[]
  done: string[]
  unknown: string[]
}

function readToolCall(
  value: Record<string, unknown>,
  messageId: string,
  facts: TranscriptFacts,
): void {
  const tool = bergaToolName(value)

  if (!tool || !ACTING_TOOLS.has(tool)) return
  const callId = stringOr(value.toolCallId, messageId)
  const line = `- ${tool}${clip(inputSummary(value.input), LINE_CHARS)} (call ${callId})`

  if (tool === 'request_user_decision')
    facts.asked.set(callId, clip(stringOr(record(value.input)?.question, ''), LINE_CHARS))
  if (value.state === 'output-available') facts.done.push(line)
  else if (value.state === 'output-error') facts.unknown.push(`${line}: it failed`)
  else facts.unknown.push(`${line}: no result was recorded`)
}

export function transcriptFacts(prior: UIMessage[]): TranscriptFacts {
  const facts: TranscriptFacts = {
    answered: new Map(),
    asked: new Map(),
    evidence: [],
    done: [],
    unknown: [],
  }

  for (const message of prior) {
    const requestId = message.role === 'user' ? answerOf(message) : null

    if (requestId) facts.answered.set(requestId, clip(messageText(message), LINE_CHARS))
    for (const part of message.parts) {
      for (const name of fileNames(part))
        facts.evidence.push(`- ${clip(name, 120)} (message ${message.id})`)
      const value = record(part)

      if (value) readToolCall(value, message.id, facts)
    }
  }

  return facts
}
