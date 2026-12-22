// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export function normalizeMemoryProvenanceLabels(
  value: unknown,
): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined

  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  )
}

/** Which search path found a memory. The server sends no score, so none is shown. */
const MATCHES = ['text', 'meaning', 'both'] as const

export type MemoryMatch = (typeof MATCHES)[number]

const isMatch = (value: unknown): value is MemoryMatch => MATCHES.some((match) => match === value)

/** Older servers send nothing and newer ones may send more: unknown values are left out. */
export function memoryMatchesFrom(value: unknown): { matchedBy?: Record<string, MemoryMatch> } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const known = Object.entries(value).filter((entry): entry is [string, MemoryMatch] =>
    isMatch(entry[1]),
  )

  return known.length ? { matchedBy: Object.fromEntries(known) } : {}
}
