import policy from './approval-policy.json'

/**
 * What voice may allow once in a live call, read from approval-policy.json: a card whose tool,
 * by its own name, is one of the few that only read, with nothing sensitive in that name, its
 * title or its input, and no path outside the plain relative ones. Shell, writing, deleting and
 * the network are never among them. Anything else, or anything unclear, is approved in the app.
 */

const SPACE = new Set(policy.spaces)
const READ_TOOLS = new Set(policy.readTools)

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

/**
 * A path outside the plain relative ones: absolute, from home or a drive, or with a part that
 * starts with a dot, such as `..`, `.env` or `.pgpass`. Each word of the text is checked.
 */
const outsidePath = (text: string) =>
  text
    .split(/[ =:,;|&]/u)
    .map((word) => word.replace(/^["'`(<]+/u, ''))
    .some(
      (word) =>
        /^[/\\~]|^[a-z]:/u.test(word) || word.split(/[/\\]/u).some((part) => part.startsWith('.')),
    )

const PATH_FIELDS = ['file_path', 'path']
const WILDCARD = /[*?[\]{}]/u
/** Braces and brackets can spell `..` or a dot file a check part by part cannot see: never by voice. */
const GROUPS = /[{}[\]]/u

/** A plain relative path: not empty, not absolute, from home, a drive or a URI, nothing escaped, no part empty or dotted. */
const plainPath = (value: unknown) => {
  if (typeof value !== 'string') return false
  const parts = voiceNormalize(value).trim().split(/[/\\]/u)

  while (parts.length > 1 && parts.at(-1) === '') parts.pop()

  return parts.every(
    (part) => part !== '' && !part.startsWith('.') && !part.startsWith('~') && !/[:%]/u.test(part),
  )
}

/**
 * Where the read goes, said in the input: its `file_path` or `path`, or a glob pattern's
 * directory, when it starts with a plain name. There must be one, and every one must be plain.
 */
const explicitPlainTarget = (tool: string, input: unknown) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const record = input as Record<string, unknown>
  const targets = PATH_FIELDS.filter((field) => field in record).map((field) => record[field])
  const pattern = tool === 'glob' && typeof record.pattern === 'string' ? record.pattern : ''
  const parts = voiceNormalize(pattern).trim().split(/[/\\]/u)

  if (parts.length > 1 && !WILDCARD.test(parts[0] ?? '')) targets.push(parts.slice(0, -1).join('/'))

  return targets.length > 0 && targets.every(plainPath)
}

/**
 * Whether the card stays in the app: a tool not known to only read (but for the one request the
 * server makes itself), a read without an explicit
 * plain relative target, or a sensitive word, a brace or bracket, or a path outside the plain
 * relative ones in its name, its title or anything in its input.
 */
export function sensitive(card: { tool: string; title: string; input: unknown }): boolean {
  const tool = voiceNormalize(card.tool).trim()
  // A request the server itself made for the call to confirm (berga-delegate-voice.ts) reads no
  // file: it is held to the words below, and no card an agent asks for carries this mark.
  const serverMade =
    (card as { server?: unknown }).server === true &&
    (tool === 'berga_delegate' || tool === 'calendar_create_event')

  if (!serverMade && (!READ_TOOLS.has(tool) || !explicitPlainTarget(tool, card.input))) return true
  const named = [card.tool, card.title, ...strings(card.input)]
  const fragments = [...named, JSON.stringify(card.input) ?? '']

  return (
    named.some((fragment) => GROUPS.test(fragment) || GROUPS.test(voiceNormalize(fragment))) ||
    fragments.some((fragment) => {
      const text = voiceNormalize(fragment)

      return policy.sensitive.some((word) => text.includes(word))
    }) ||
    named.some((fragment) => outsidePath(voiceNormalize(fragment).trim()))
  )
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

/** The call, its approval, tool, title and input in one value: any change is another card. */
export const cardSignature = (card: {
  toolCallId: string
  approvalId: string
  tool: string
  title: string
  input: unknown
}) =>
  JSON.stringify([
    card.toolCallId,
    card.approvalId,
    card.tool,
    card.title,
    sortedKeys(card.input) ?? null,
  ])
