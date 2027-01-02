// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Only the draft and fixed samples. No account, inbox, delivery or last run data. */
export type MailExample = 'one' | 'many'
export const SAMPLE_START = '2026-07-01T12:00:00.000Z'
const mail = (n: number) => ({
  event: 'gmail.new_message',
  message_id: `M-${String(n)}`,
  thread_id: `T-${String(n)}`,
})

function sample(name: string, messages?: MailExample) {
  const trigger = { id: 'A-001', name: name.trim() || undefined, firedAt: SAMPLE_START }

  if (!messages) return { trigger }

  // Match trigger-held-claim: a batch replaces the individual event, it never picks the first.
  const payload =
    messages === 'one' ? mail(482) : { coalesced: 3, deliveries: [mail(482), mail(483), mail(484)] }

  return { trigger, payload }
}

function fieldValue(context: object, path: string): string | undefined {
  let value: unknown = context

  for (const key of path.trim().split('.')) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined
    value = (value as Record<string, unknown>)[key]
  }
  if (value === undefined) return undefined

  return typeof value === 'string' ? value : JSON.stringify(value)
}

type Part = { at: number; text: string; path?: string; kind: 'text' | 'value' | 'missing' }

/** Same field syntax as resolveMessageTemplate. Unresolved markers stay in place. */
export function instructionExample(draft: string, name: string, messages?: MailExample): Part[] {
  const context = sample(name, messages)
  const text = draft.trim()
  const parts: Part[] = []
  let at = 0

  for (const match of text.matchAll(/\{\{(?=([^}]+))\1\}\}/g)) {
    const value = fieldValue(context, match[1])

    if (at < match.index) parts.push({ at, text: text.slice(at, match.index), kind: 'text' })
    parts.push({
      at: match.index,
      text: value ?? match[0],
      path: match[1].trim(),
      kind: value === undefined ? 'missing' : 'value',
    })
    at = match.index + match[0].length
  }
  if (at < text.length) parts.push({ at, text: text.slice(at), kind: 'text' })

  return parts
}
