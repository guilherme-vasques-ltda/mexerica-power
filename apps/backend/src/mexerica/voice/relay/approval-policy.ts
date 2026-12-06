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
    .split(' ')
    .some(
      (word) =>
        /^[/\\~]|^[a-z]:/u.test(word) || word.split(/[/\\]/u).some((part) => part.startsWith('.')),
    )

/**
 * Whether the card stays in the app: a tool not known to only read, or its name, its title or
 * anything in its input holds a sensitive word or a path outside the plain relative ones.
 */
export function sensitive(card: { tool: string; title: string; input: unknown }): boolean {
  if (!READ_TOOLS.has(voiceNormalize(card.tool).trim())) return true
  const named = [card.tool, card.title, ...strings(card.input)]
  const fragments = [...named, JSON.stringify(card.input) ?? '']

  return (
    fragments.some((fragment) => {
      const text = voiceNormalize(fragment)

      return policy.sensitive.some((word) => text.includes(word))
    }) || named.some((fragment) => outsidePath(voiceNormalize(fragment).trim()))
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
