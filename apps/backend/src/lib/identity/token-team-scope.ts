import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * The one team an agent token may reach, for the rest of its request. Team
 * access is checked in a few central places (membership, the team list,
 * conversation access) rather than in every route, so those consult this
 * instead of each route learning about agent tokens.
 */
const scope = new AsyncLocalStorage<{ teamId?: string; hidden?: ReadonlySet<string> }>()

export function runInTokenTeamScope<T>(teamId: string, fn: () => T): T {
  return scope.run({ ...scope.getStore(), teamId }, fn)
}

/**
 * Mexerica (MEP-1574): the conversations an agent's credential may not reach, for the rest of its
 * request. Set in one place (`mexerica/reserved-bots/scope.ts`); a person's request never has it.
 */
export function runWithHiddenSessions<T>(hidden: ReadonlySet<string>, fn: () => T): T {
  return scope.run({ ...scope.getStore(), hidden }, fn)
}

/** Runs a turn of its own: it is not the caller who asked for it, so that caller's hidden list ends here. */
export function outsideHiddenSessions<T>(fn: () => T): T {
  const { hidden, ...rest } = scope.getStore() ?? {}

  return hidden ? scope.run(rest, fn) : fn()
}

const hiddenSessions = () => {
  const hidden = scope.getStore()?.hidden

  return hidden?.size ? hidden : undefined
}

/**
 * Whether the caller may not reach this conversation. One read without its id cannot be told apart
 * from a hidden one, so it is refused, but only where there is something to hide.
 */
export function isHiddenSession(sessionId: string | undefined): boolean {
  const hidden = hiddenSessions()

  return hidden !== undefined && (sessionId === undefined || hidden.has(sessionId))
}

/** The ids themselves, for an expression that sorts records instead of dropping them. */
export const hiddenSessionIds = (): string[] => [...(hiddenSessions() ?? [])]

/** The Mongo form of isHiddenSession, on the field that names the conversation. Empty when nothing is hidden. */
export function withoutHiddenSessions(
  field = 'sessionId',
  except?: ReadonlySet<string>,
): { $nor?: Record<string, unknown>[] } {
  const ids = hiddenSessionIds().filter((id) => !except?.has(id))

  return ids.length ? { $nor: [{ [field]: { $in: ids } }] } : {}
}

/**
 * Runs `fn` with no token limit, hidden conversations included. A connection shared by every
 * request must be made this way: its events run where it was made, so one made inside a limited request would limit them all.
 */
export function outsideTokenTeamScope<T>(fn: () => T): T {
  return scope.exit(fn)
}

/** The team the current request is limited to, or undefined for no limit. */
export function tokenTeamScope(): string | undefined {
  return scope.getStore()?.teamId
}

/**
 * The `teamId` a query must match under an agent token: its own team, or
 * nothing at all when the caller names another one. Undefined without a token
 * limit, so callers keep their usual filter. Team-less rows never match.
 */
export function tokenTeamFilter(teamId: string | undefined): string | { $in: [] } | undefined {
  const limit = tokenTeamScope()

  if (limit === undefined) return undefined

  return teamId === undefined || teamId === limit ? limit : { $in: [] }
}

/** Whether a request limited by an agent token may touch `teamId`. */
export function inTokenTeamScope(teamId: string | undefined): boolean {
  const limit = tokenTeamScope()

  return limit === undefined || limit === teamId
}
