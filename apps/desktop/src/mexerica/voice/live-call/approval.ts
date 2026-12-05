import type { Message } from '../../../components/agent/panel/model'
import type { ToolPart } from '../../../components/agent/panel/parts'

/**
 * Which waiting card, if any, voice may allow once: only a known reading tool, with nothing
 * sensitive in what it does, and only while it is the one card waiting.
 */

export type WaitingCard = { card: string; what: string; voiceCanAllow: boolean }

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text

/**
 * The only tools voice may allow, by their exact name: reading and searching. Every other tool,
 * known or not, is approved in the app.
 */
export const VOICE_ALLOWED_TOOLS: ReadonlySet<string> = new Set([
  'read',
  'glob',
  'grep',
  'ls',
  'websearch',
  'webfetch',
  'web_search',
  'web_fetch',
  'read_file',
  'list_files',
  'list_directory',
  'search_files',
])

/**
 * Even an allowed tool stays in the app when its input touches secrets, credentials, permissions,
 * accounts, settings or deleting.
 */
const SENSITIVE = [
  /secret|credential|password|passwd|token|api[_-]?key|vault|ssh/iu,
  /permission|grant|sudo|setting|connect|oauth|login|sign[_-]?in/iu,
  /\brm\s|delete|destroy|drop\s+(?:table|database)|payment|billing/iu,
]
const sensitive = (text: string) => SENSITIVE.some((pattern) => pattern.test(text))

function cardWhat(part: ToolPart): string {
  const input = part.input as { command?: unknown; description?: unknown } | undefined
  const detail =
    typeof input?.description === 'string'
      ? input.description
      : typeof input?.command === 'string'
        ? input.command
        : ''

  return clip(detail ? `${part.toolName}: ${detail}` : part.toolName, 300)
}

const pending = (part: Message['parts'][number] | undefined): part is ToolPart =>
  part?.type === 'tool' &&
  part.state === 'approval-requested' &&
  Boolean(part.approval) &&
  part.approval?.approved === undefined

/** Whether voice may allow this card once: a reading tool, nothing sensitive in what it does. */
export function voiceMayAllow(part: ToolPart): boolean {
  return (
    VOICE_ALLOWED_TOOLS.has(part.toolName.toLowerCase()) &&
    !sensitive(`${part.toolName} ${JSON.stringify(part.input ?? '')}`)
  )
}

/**
 * The card waiting for the person now, if any: the last one-time tool card without an answer in
 * the Bot's latest message. With more than one card unanswered anywhere, voice allows none of
 * them, so a plain "yes" never picks one.
 */
export function waitingCard(messages: Message[]): WaitingCard | undefined {
  const cards = messages.flatMap((message) =>
    message.role === 'assistant' ? message.parts.filter(pending) : [],
  )
  const latest = messages.findLast((message) => message.role === 'assistant')
  const last = latest?.parts.findLast(pending)

  if (!last) return undefined

  return {
    card: last.toolCallId,
    what: cardWhat(last),
    voiceCanAllow: cards.length === 1 && voiceMayAllow(last),
  }
}
