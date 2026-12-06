import policy from './approval-policy.json'

/**
 * What voice may allow once in a live call, read from approval-policy.json: a card with nothing
 * sensitive in its tool name or input. Anything else, or anything unclear, is approved in the app.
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

/** Whether the tool name or anything in its input holds a sensitive word. */
export function sensitive(toolName: string, input: unknown): boolean {
  const fragments = [toolName, JSON.stringify(input) ?? '', ...strings(input)]

  return fragments.some((fragment) => {
    const text = voiceNormalize(fragment)

    return policy.sensitive.some((word) => text.includes(word))
  })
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
