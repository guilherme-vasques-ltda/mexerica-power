// Canonical JSON and its SHA-256: the same data gives the same bytes, whatever its key order.
import { createHash } from 'node:crypto'

function canonical(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Only finite numbers have a canonical form')

    return value
  }
  if (Array.isArray(value)) return value.map(canonical)
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      // By UTF-16 code unit, like a plain comparison: not by locale, which could change.
      .sort(([a], [b]) => Number(a > b) - Number(a < b))

    return Object.fromEntries(entries.map(([key, item]) => [key, canonical(item)]))
  }
  throw new TypeError('Only plain JSON data has a canonical form')
}

/**
 * JSON with every object's keys sorted, arrays in their order, and absent keys left
 * out (so null and absence differ). Callers sort what is a set before passing it.
 */
export const canonicalJson = (value: unknown) => JSON.stringify(canonical(value))

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

/** SHA-256 of the canonical JSON of `value`. */
export const digestOf = (value: unknown) => sha256(canonicalJson(value))
