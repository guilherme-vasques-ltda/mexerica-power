import type { Message } from '../../../components/agent/panel/model'
import type { ToolPart } from '../../../components/agent/panel/parts'

/**
 * Which waiting card, if any, voice may allow once: only a known reading tool, with nothing
 * sensitive in what it does, and only while it is the one card waiting.
 */

export type WaitingCard = {
  card: string
  /** The card, its approval, its tool and its input in one value: any change is another card. */
  signature: string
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
/** Code points read as one space, so no gap, tab or invisible mark splits a word. */
export const VOICE_SPACES: readonly number[] = [
  9, 10, 11, 12, 13, 32, 133, 160, 5760, 6158, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200,
  8201, 8202, 8203, 8204, 8205, 8232, 8233, 8239, 8287, 8288, 12288, 65279,
]
const SPACE = new Set(VOICE_SPACES)

/** NFKC, lower case, then every listed space as one space: the same steps on every app. */
export function voiceNormalize(text: string): string {
  let out = ''

  for (const char of text.normalize('NFKC').toLowerCase()) {
    const space = SPACE.has(char.codePointAt(0) ?? 0)

    if (!space) out += char
    else if (!out.endsWith(' ')) out += ' '
  }

  return out
}

const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)])
  }

  return []
}

const sensitive = (toolName: string, input: Record<string, unknown>) => {
  const fragments = [toolName, JSON.stringify(input), ...strings(input)]

  return fragments.some((fragment) => {
    const text = voiceNormalize(fragment)

    return VOICE_SENSITIVE.some((word) => text.includes(word))
  })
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

const sortedKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortedKeys)
  if (!value || typeof value !== 'object') return value
  const object = value as Record<string, unknown>

  return Object.fromEntries(
    Object.keys(object)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((key) => [key, sortedKeys(object[key])]),
  )
}

/**
 * What a waiting card is: its id, the approval it asks for, its tool and its input with sorted
 * keys. The same id with another approval, tool or input is another card, never the one heard.
 */
export const cardSignature = (
  part: Pick<ToolPart, 'toolCallId' | 'toolName' | 'input' | 'approval'>,
) =>
  JSON.stringify([
    part.toolCallId,
    part.approval?.id ?? null,
    part.toolName,
    sortedKeys(part.input) ?? null,
  ])

/**
 * The cards waiting and every tool part in the chat, in one comparable value: it changes when any
 * card comes, goes, is answered or is replaced under the same id, even between two looks.
 */
export const waitingSet = (messages: Message[]) => {
  const tools = messages.flatMap((message) =>
    message.parts.filter((part): part is ToolPart => part.type === 'tool'),
  )

  return [
    ...pendingCards(messages).map(cardSignature),
    '|',
    ...tools.map((p) => p.toolCallId),
  ].join('\n')
}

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

/** The input fields of each tool that name a path: only a plain relative path may be allowed by voice. */
export const VOICE_PATHS = new Map<string, readonly string[]>(
  Object.entries({
    read: ['file_path', 'path'],
    read_file: ['file_path', 'path'],
    glob: ['pattern', 'path'],
    ls: ['path'],
    list_files: ['path'],
    list_directory: ['path'],
    grep: ['path'],
    search_files: ['path'],
  }),
)

const unsafePath = (value: unknown) => {
  if (typeof value !== 'string') return true
  const path = voiceNormalize(value).replace(/^ /u, '').replace(/ $/u, '')

  return /^[/\\~]|^[a-z]:/u.test(path) || path.split(/[/\\]/u).some((part) => part.startsWith('.'))
}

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

    return typeof value === 'string' && voiceNormalize(value).trim() !== ''
  })

  const paths = VOICE_PATHS.get(part.toolName.toLowerCase()) ?? []

  if (paths.some((field) => field in input && unsafePath(input[field]))) return false

  return named && !sensitive(part.toolName, input)
}

/** How many tool parts in the whole chat, answered or not, carry this id. */
const sameId = (messages: Message[], id: string) =>
  messages.reduce(
    (count, message) =>
      count + message.parts.filter((part) => part.type === 'tool' && part.toolCallId === id).length,
    0,
  )

/**
 * The card waiting for the person now, if any: the newest one-time tool card without an answer.
 * With more than one unanswered, voice allows none of them, so a plain "yes" never picks one. A
 * card whose id any other tool part in the chat also carries stays in the app too.
 */
export function waitingCard(messages: Message[]): WaitingCard | undefined {
  const cards = pendingCards(messages)
  const last = cards.at(-1)

  if (!last) return undefined

  return {
    card: last.toolCallId,
    signature: cardSignature(last),
    what: cardWhat(last),
    voiceCanAllow:
      cards.length === 1 && sameId(messages, last.toolCallId) === 1 && voiceMayAllow(last),
    count: cards.length,
  }
}
