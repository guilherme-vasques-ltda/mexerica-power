// Tolerant readers for a parsed Kubernetes object: a missing or mistyped field reads as empty.
export type UnknownRecord = Record<string, unknown>

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function recordAt(value: unknown, key: string): UnknownRecord {
  if (!isRecord(value)) return {}
  const next = value[key]

  return isRecord(next) ? next : {}
}

export function stringAt(value: unknown, key: string): string | null {
  if (!isRecord(value)) return null
  const next = value[key]

  return typeof next === 'string' ? next : null
}

export function recordStringEntries(value: unknown): [string, string][] {
  if (!isRecord(value)) return []

  return Object.entries(value).flatMap(([key, val]) =>
    typeof val === 'string' ? [[key, val] as [string, string]] : [],
  )
}

export function pairChips(entries: [string, string][]): { label: string; title?: string }[] {
  return entries.map(([key, value]) => ({
    label: `${key}: ${value}`,
    title: `${key}: ${value}`,
  }))
}

export function recordsAt(value: unknown, key: string): UnknownRecord[] {
  if (!isRecord(value) || !Array.isArray(value[key])) return []

  return value[key].filter(isRecord)
}
