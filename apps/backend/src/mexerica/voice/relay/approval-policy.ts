import policy from './approval-policy.json'

/**
 * What voice may allow once in a live call, read from approval-policy.json: a card with nothing
 * sensitive in its tool name or input, and no path outside the plain relative ones. Anything
 * else, or anything unclear, is approved in the app.
 */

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

/** Whether the tool name or anything in its input holds a sensitive word or such a path. */
export function sensitive(toolName: string, input: unknown): boolean {
  const named = [toolName, ...strings(input)]
  const fragments = [...named, JSON.stringify(input) ?? '']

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

/** The call, its approval, its title and its input in one value: any change is another card. */
export const cardSignature = (card: {
  toolCallId: string
  approvalId: string
  title: string
  input: unknown
}) => JSON.stringify([card.toolCallId, card.approvalId, card.title, sortedKeys(card.input) ?? null])
