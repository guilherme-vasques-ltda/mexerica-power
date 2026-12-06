import policy from './approval-policy.json'

/**
 * What voice may allow once in a live call, read from approval-policy.json, the one list the apps
 * check against too: only a known reading tool, with the input it takes, a plain relative path
 * and nothing sensitive. Anything else, or anything unclear, is approved in the app.
 */

const TOOLS = new Map<string, readonly string[]>(Object.entries(policy.tools))
const PATHS = new Map<string, readonly string[]>(Object.entries(policy.paths))
const SPACE = new Set(policy.spaces)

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
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)])

  return []
}

/** Whether the tool name or anything in its input holds a sensitive word. */
export function sensitive(toolName: string, input: unknown): boolean {
  const fragments = [toolName, JSON.stringify(input) ?? '', ...strings(input)]

  return fragments.some((fragment) => {
    const text = voiceNormalize(fragment)

    return policy.sensitive.some((word) => text.includes(word))
  })
}

const unsafePath = (value: unknown) => {
  if (typeof value !== 'string') return true
  const path = voiceNormalize(value).trim()

  return /^[/\\~]|^[a-z]:/u.test(path) || path.split(/[/\\]/u).some((part) => part.startsWith('.'))
}

/** Whether voice may allow this tool call once. */
export function voiceMayAllow(toolName: string, input: unknown): boolean {
  const name = toolName.toLowerCase()
  const fields = TOOLS.get(name)

  if (!fields || !input || typeof input !== 'object' || Array.isArray(input)) return false
  const record = input as Record<string, unknown>
  const named = fields.some((field) => {
    const value = record[field]

    return typeof value === 'string' && voiceNormalize(value).trim() !== ''
  })

  if ((PATHS.get(name) ?? []).some((field) => field in record && unsafePath(record[field])))
    return false

  return named && !sensitive(toolName, input)
}

const sortedKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortedKeys)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.keys(value)
      .sort((a, b) => a.localeCompare(b, 'en'))
      .map((key) => [key, sortedKeys((value as Record<string, unknown>)[key])]),
  )
}

/** The call, its approval, its tool and its input in one value: any change is another card. */
export const cardSignature = (card: {
  toolCallId: string
  approvalId: string
  toolName: string
  input: unknown
}) =>
  JSON.stringify([card.toolCallId, card.approvalId, card.toolName, sortedKeys(card.input) ?? null])
