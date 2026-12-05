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
 * Even an allowed tool stays in the app when its name or input, in lower case, holds any of these:
 * secrets, credentials, permissions, accounts, settings, payments or deleting. The same list is in
 * mexerica/voice/approval-policy.json, which the tests of every app check against.
 */
export const VOICE_SENSITIVE: readonly string[] = [
  'secret',
  'credential',
  'password',
  'passwd',
  'token',
  'api_key',
  'apikey',
  'api-key',
  'vault',
  'ssh',
  'permission',
  'grant',
  'sudo',
  'setting',
  'config',
  'connect',
  'oauth',
  'login',
  'signin',
  'sign_in',
  'sign-in',
  'rm ',
  'delete',
  'destroy',
  'drop table',
  'drop database',
  'payment',
  'billing',
  '.env',
  'id_rsa',
  'id_ed25519',
  '.aws',
  '.npmrc',
  '.netrc',
  '.pem',
  '.p12',
  'keychain',
  'passkey',
  'api key',
  'log in',
  'sign in',
  'account',
  'always',
  'rule',
  'allowlist',
  'trust',
  'policy',
  'mcp',
  'auth',
  'integration',
  'gpg',
  'chmod',
  'chown',
]
const sensitive = (text: string) => {
  const lower = text.toLowerCase()

  return VOICE_SENSITIVE.some((word) => lower.includes(word))
}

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
export const VOICE_TOOLS = new Map<string, readonly string[]>(
  Object.entries({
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
  }),
)

/**
 * Whether voice may allow this card once: a reading tool with the input it is known to take, and
 * nothing sensitive in it. Anything else, or anything unclear, is approved in the app.
 */
export function voiceMayAllow(part: Pick<ToolPart, 'toolName' | 'input'>): boolean {
  const fields = VOICE_TOOLS.get(part.toolName.toLowerCase())
  const input = part.input as Record<string, unknown> | null | undefined

  if (!fields || !input || typeof input !== 'object' || Array.isArray(input)) return false
  const named = fields.some((field) => {
    const value = input[field]

    return typeof value === 'string' && value.trim() !== ''
  })

  return named && !sensitive(`${part.toolName} ${JSON.stringify(input)}`)
}

/**
 * The card waiting for the person now, if any: the newest one-time tool card without an answer.
 * With more than one unanswered, voice allows none of them, so a plain "yes" never picks one.
 */
export function waitingCard(messages: Message[]): WaitingCard | undefined {
  const cards = pendingCards(messages)
  const last = cards.at(-1)

  if (!last) return undefined

  return {
    card: last.toolCallId,
    what: cardWhat(last),
    voiceCanAllow: cards.length === 1 && voiceMayAllow(last),
    count: cards.length,
  }
}
