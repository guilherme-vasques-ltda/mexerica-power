import type { Message } from '../../../components/agent/panel/model'
import type { ToolPart } from '../../../components/agent/panel/parts'

/**
 * Which waiting card, if any, voice may allow once: only a known reading tool, with nothing
 * sensitive in what it does, and only while it is the one card waiting.
 */

export type WaitingCard = {
  card: string
  what: string
  voiceCanAllow: boolean
  /** How many cards wait in the whole conversation; voice allows only when this is 1. */
  count: number
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text

/**
 * Even an allowed tool stays in the app when its input touches secrets, credentials, permissions,
 * accounts, settings or deleting.
 */
const SENSITIVE = [
  /secret|credential|password|passwd|token|api[_-]?key|vault|ssh/iu,
  /\.env|id_rsa|id_ed25519|\.aws|\.npmrc|\.netrc|\.pem|\.p12|keychain/iu,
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

const pendingCards = (messages: Message[]) =>
  messages.flatMap((message) => (message.role === 'assistant' ? message.parts.filter(pending) : []))

/** Every card waiting, in one comparable value: it changes when any card comes, goes or is answered. */
export const waitingSet = (messages: Message[]) =>
  pendingCards(messages)
    .map((part) => part.toolCallId)
    .join('\n')

/**
 * Only reading and searching tools, by their exact name, can be allowed by voice, each with the
 * input it must carry as a non-empty text. Every other tool, known or not, is approved in the app.
 */
const TARGET: Record<string, readonly string[]> = {
  read: ['file_path', 'path'],
  read_file: ['file_path', 'path'],
  glob: ['pattern'],
  ls: ['path'],
  list_files: ['path'],
  list_directory: ['path'],
  grep: ['pattern'],
  search_files: ['pattern'],
  websearch: ['query'],
  web_search: ['query'],
  webfetch: ['url'],
  web_fetch: ['url'],
}

/**
 * Whether voice may allow this card once: a reading tool with the input it is known to take, and
 * nothing sensitive in it. Anything else, or anything unclear, is approved in the app.
 */
export function voiceMayAllow(part: ToolPart): boolean {
  const fields = TARGET[part.toolName.toLowerCase()]
  const input = part.input as Record<string, unknown> | null | undefined

  if (!fields || !input || typeof input !== 'object') return false
  const named = fields.some((field) => {
    const value = input[field]

    return typeof value === 'string' && value.trim() !== ''
  })

  return named && !sensitive(`${part.toolName} ${JSON.stringify(input)}`)
}

/**
 * The card waiting for the person now, if any: the last one-time tool card without an answer in
 * the Bot's latest message. With more than one card unanswered anywhere, voice allows none of
 * them, so a plain "yes" never picks one.
 */
export function waitingCard(messages: Message[]): WaitingCard | undefined {
  const cards = pendingCards(messages)
  const latest = messages.findLast((message) => message.role === 'assistant')
  const last = latest?.parts.findLast(pending)

  if (!last) return undefined

  return {
    card: last.toolCallId,
    what: cardWhat(last),
    voiceCanAllow: cards.length === 1 && voiceMayAllow(last),
    count: cards.length,
  }
}
