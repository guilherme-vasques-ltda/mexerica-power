/** A saved key as the server shows it: only its last four characters and whether it works. */
export type SavedKey<P extends string> = {
  provider: P
  last4: string
  status: 'ok' | 'invalid'
  checkedAt: string
}

function savedKey<P extends string>(value: unknown, providers: readonly P[]): SavedKey<P> | null {
  const entry = value as Partial<Record<keyof SavedKey<P>, unknown>> | null

  if (
    !entry ||
    !providers.includes(entry.provider as P) ||
    typeof entry.last4 !== 'string' ||
    entry.last4.length > 4 ||
    (entry.status !== 'ok' && entry.status !== 'invalid') ||
    typeof entry.checkedAt !== 'string'
  ) {
    return null
  }

  return {
    provider: entry.provider as P,
    last4: entry.last4,
    status: entry.status,
    checkedAt: entry.checkedAt,
  }
}

/**
 * The saved keys as the server shows them. A provider this app does not know is left out; a broken
 * entry for one it knows fails the whole list, so a saved key never shows as "no key".
 */
export function parseSavedKeys<P extends string>(
  value: unknown,
  providers: readonly P[],
): SavedKey<P>[] {
  const keys = (value as { keys?: unknown } | null)?.keys

  // A broken answer is an error, never "no key": the person could replace a key they have.
  if (!Array.isArray(keys)) throw new Error('Unexpected voice keys answer')

  return keys.flatMap((entry) => {
    const provider = (entry as { provider?: unknown } | null)?.provider

    if (typeof provider !== 'string' || !provider) throw new Error('Unexpected voice keys answer')
    if (!providers.includes(provider as P)) return []
    const key = savedKey(entry, providers)

    if (!key) throw new Error('Unexpected voice keys answer')

    return [key]
  })
}

export function parseSavedKey<P extends string>(
  value: unknown,
  providers: readonly P[],
): SavedKey<P> {
  const key = savedKey((value as { key?: unknown } | null)?.key, providers)

  if (!key) throw new Error('Unexpected voice key answer')

  return key
}
