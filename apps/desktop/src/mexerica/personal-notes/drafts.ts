/**
 * Unsaved drafts kept in this window's memory only, never on disk, keyed by server, team, person
 * and item so another account or team never sees them. They outlive a page being closed or a
 * failed check, and are gone when the window closes.
 */
type Scope = { server: string; teamId: string; userId: string }

const drafts = new Map<string, unknown>()
const discarded = new Set<string>()

export const draftKey = ({ server, teamId, userId }: Scope, id: string) =>
  JSON.stringify([server, teamId, userId, id])

export function keepDraft(key: string, value: unknown) {
  if (discarded.delete(key)) return
  drafts.set(key, value)
}

export const hasDraft = (key: string) => drafts.has(key)

export function takeDraft<T>(key: string): T | undefined {
  discarded.delete(key)
  const value = drafts.get(key) as T | undefined

  drafts.delete(key)

  return value
}

/** Forgets what was kept, but only that exact entry: a newer one under the same key stays. */
export function dropDraft(key: string, kept?: unknown) {
  if (kept === undefined || drafts.get(key) === kept) drafts.delete(key)
}

/** The person chose to throw the changes away: the editor closing next must not keep them. */
export function discardDraft(key: string) {
  drafts.delete(key)
  discarded.add(key)
}

/** Access was refused: nothing of this account and team stays in memory. */
export function dropScopeDrafts(scope: Scope) {
  const prefix = JSON.stringify([scope.server, scope.teamId, scope.userId]).slice(0, -1)

  for (const key of drafts.keys()) if (key.startsWith(`${prefix},`)) drafts.delete(key)
}
