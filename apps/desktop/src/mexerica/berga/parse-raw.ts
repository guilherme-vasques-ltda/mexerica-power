// What the server returned, kept to the fields the contract names: nothing else is shown.

export type Raw = Record<string, unknown>

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
export const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
export const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRaw) : [])
export const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []

export function optional<T extends Raw>(out: T, raw: Raw, keys: readonly string[]): T {
  for (const key of keys) {
    const value = text(raw[key])

    if (value) (out as Raw)[key] = value
  }

  return out
}
export const present = <T>(value: T | null): value is T => value !== null

export function nonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

export function nonEmpty(value: unknown): string | null {
  const s = text(value)?.trim()

  if (!s) return null

  return s
}

export function count(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
}
