import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * The one team an agent token may reach, for the rest of its request. Team
 * access is checked in a few central places (membership, the team list,
 * conversation access) rather than in every route, so those consult this
 * instead of each route learning about agent tokens.
 */
const scope = new AsyncLocalStorage<{
  teamId?: string
  hidden?: ReadonlySet<string>
  /** Mexerica (MEP-1974): the only conversations a project's Bot, or its work, may reach. */
  project?: Set<string>
}>()

export function runInTokenTeamScope<T>(teamId: string, fn: () => T): T {
  return scope.run({ ...scope.getStore(), teamId }, fn)
}

/**
 * Mexerica (MEP-1574): the conversations an agent's credential may not reach, for the rest of its
 * request. Set in one place (`mexerica/reserved-bots/scope.ts`); a person's request never has it.
 * With `project`, every conversation outside it is hidden too.
 */
export function runWithHiddenSessions<T>(
  hidden: ReadonlySet<string>,
  fn: () => T,
  project?: Set<string>,
): T {
  return scope.run({ ...scope.getStore(), hidden, project }, fn)
}

/** Narrows a read without changing any boundary already set on the request. */
export function withAdditionalHiddenSessions<T>(ids: readonly string[], fn: () => T): T {
  if (!ids.length) return fn()
  const current = scope.getStore()

  return scope.run({ ...current, hidden: new Set([...(current?.hidden ?? []), ...ids]) }, fn)
}

/** Work the caller opened in its project during this request is the project's from then on. */
export const admitToProject = (sessionId: string): void => {
  scope.getStore()?.project?.add(sessionId)
}

/** Whether the caller is a project's own Bot, or work it opened. */
export const limitedToProject = (): boolean => scope.getStore()?.project !== undefined

/** Runs a turn of its own: it is not the caller who asked for it, so that caller's hidden list ends here. */
export function outsideHiddenSessions<T>(fn: () => T): T {
  const { hidden, project, ...rest } = scope.getStore() ?? {}

  return hidden || project ? scope.run(rest, fn) : fn()
}

/** Whether anything is kept from the caller. */
export const hidesSessions = (): boolean => {
  const { hidden, project } = scope.getStore() ?? {}

  return Boolean(hidden?.size) || project !== undefined
}

/**
 * Whether the caller may not reach this conversation. One read without its id cannot be told apart
 * from a hidden one, so it is refused, but only where there is something to hide.
 */
export function isHiddenSession(sessionId: string | undefined): boolean {
  if (!hidesSessions()) return false
  if (sessionId === undefined) return true
  const { hidden, project } = scope.getStore() ?? {}

  return Boolean(hidden?.has(sessionId)) || Boolean(project && !project.has(sessionId))
}

/** Whether a text that points at a conversation (a link, a key) points at one kept from the caller. */
export function pointsAtHiddenSession(text: string): boolean {
  const { hidden, project } = scope.getStore() ?? {}
  const names = (ids: ReadonlySet<string>) => [...ids].some((id) => text.includes(id))

  return Boolean(hidden && names(hidden)) || Boolean(project && !names(project))
}

/** isHiddenSession as an aggregation expression, to sort records instead of dropping them. */
export function hiddenSessionExpression(path: string): Record<string, unknown> | undefined {
  const { hidden, project } = scope.getStore() ?? {}
  const either = [
    ...(hidden?.size ? [{ $in: [path, [...hidden]] }] : []),
    ...(project ? [{ $not: [{ $in: [{ $ifNull: [path, null] }, [...project, null]] }] }] : []),
  ]

  return either.length ? { $or: either } : undefined
}

/**
 * The Mongo form of isHiddenSession, on the field that names the conversation. Empty when nothing is
 * hidden. A record that names no conversation is nobody's in particular, so it stays.
 */
export function withoutHiddenSessions(
  field = 'sessionId',
  except?: ReadonlySet<string>,
): { $nor?: Record<string, unknown>[] } {
  const { hidden, project } = scope.getStore() ?? {}
  const ids = [...(hidden ?? [])].filter((id) => !except?.has(id))
  const $nor = [
    ...(ids.length ? [{ [field]: { $in: ids } }] : []),
    ...(project ? [{ [field]: { $nin: [...project, ...(except ?? []), null] } }] : []),
  ]

  return $nor.length ? { $nor } : {}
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
