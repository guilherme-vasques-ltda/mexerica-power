// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AWS_SECRET_NAMES } from '@/lib/secrets/aws-secret-names'

// These AWS values have no recognizable shape without the surrounding field.
const named = new RegExp(`(?:^|_)(?:${AWS_SECRET_NAMES.join('|')})$`, 'i')

/** What names the value of `key` in `object`: the key, or the `name` or `key` beside a `value`. */
export function fieldPrefix(key: string, object: object): string {
  const beside = object as Record<string, unknown>
  const names = /^value$/i.test(key) ? [beside.name, beside.Name, beside.key, beside.Key] : [key]
  const name = names.find((each): each is string => typeof each === 'string' && named.test(each))

  return name ? `${name}=` : ''
}

/** Include property names and carry a field's context through nested lists. */
export function decodedText(value: unknown): string {
  const found: string[] = []
  const pending: [unknown, string][] = [[value, '']]

  for (const [item, prefix] of pending) {
    if (typeof item === 'string') found.push(prefix + item)
    else if (Array.isArray(item)) {
      for (const inner of item) pending.push([inner, prefix])
    } else if (item && typeof item === 'object') {
      for (const [key, inner] of Object.entries(item)) {
        found.push(key)
        pending.push([inner, fieldPrefix(key, item)])
      }
    }
  }

  return found.join('\n')
}

// Two independent keys of the same kind can collapse to the same placeholder.
// Keep their values distinct without deriving an identifier from either secret.
export function maskedObject(entries: [string, unknown][]) {
  const suffixes = new Map<string, number>()
  const reserved = new Set(entries.map(([key]) => key))

  return Object.fromEntries(
    entries.map(([key, value]) => {
      let index = suffixes.get(key) ?? 0
      let name = key

      if (index) {
        do {
          name = `${key} #${String(++index)}`
        } while (reserved.has(name))
      }
      suffixes.set(key, index || 1)

      return [name, value]
    }),
  )
}
