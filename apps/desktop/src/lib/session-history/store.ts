import { isRouteNotFound, parseAtlasError } from '../../api/errors.ts'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export type SessionVisit = { sessionId: string; openedAt: number }
export type SessionRecentsSnapshot = { visits: SessionVisit[]; revision?: number }
export type PendingSessionMutation =
  { kind: 'record'; sessionId: string; openedAt: number } | { kind: 'forget'; sessionId: string }

export type ScopeSyncState = {
  running: Promise<SessionVisit[]> | null
  needsRefresh: boolean
  lastRevision: number
  unsupported: boolean
}

export type RecentsBridge = {
  mexericaListSessionRecents?: (teamId: string) => Promise<SessionRecentsSnapshot>
  mexericaRecordSessionRecent?: (
    teamId: string,
    sessionId: string,
    openedAt?: number,
  ) => Promise<SessionRecentsSnapshot>
  mexericaImportSessionRecents?: (
    teamId: string,
    visits: SessionVisit[],
  ) => Promise<SessionRecentsSnapshot>
  mexericaForgetSessionRecents?: (
    teamId: string,
    sessionIds: string[],
  ) => Promise<SessionRecentsSnapshot>
}

const syncStates = new Map<string, ScopeSyncState>()

export function scopeSyncState(userId: string, teamId: string): ScopeSyncState {
  const key = sessionHistoryKey(userId, teamId)
  const existing = syncStates.get(key)

  if (existing) return existing
  const created: ScopeSyncState = {
    running: null,
    needsRefresh: false,
    lastRevision: -1,
    unsupported: false,
  }

  syncStates.set(key, created)

  return created
}

export function resetSessionHistorySyncState(): void {
  syncStates.clear()
}

export function recentsBridge(): RecentsBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as { api?: RecentsBridge }).api
}

export const SESSION_HISTORY_LIMIT = 8
export const FORGET_BATCH_SIZE = 20

const DEFINITIVE_ERROR_CODES = new Set([
  'not_found',
  'forbidden',
  'invalid_request',
  'validation_error',
  'subscription_required',
])

export const sessionHistoryKey = (userId: string, teamId: string) =>
  `nuphos.sessionHistory.${JSON.stringify([userId, teamId])}`

export const sessionHistoryImportedKey = (userId: string, teamId: string) =>
  `nuphos.sessionHistory.imported.${JSON.stringify([userId, teamId])}`

export const sessionHistoryPendingKey = (userId: string, teamId: string) =>
  `nuphos.sessionHistory.pending.${JSON.stringify([userId, teamId])}`

export const sessionHistoryRevisionKey = (userId: string, teamId: string) =>
  `nuphos.sessionHistory.revision.${JSON.stringify([userId, teamId])}`

export const errorCode = (error: unknown) => parseAtlasError(error).code ?? ''
export const isRouteUnsupported = (error: unknown) => isRouteNotFound(parseAtlasError(error))
export const isDefinitiveError = (error: unknown) => {
  const parsed = parseAtlasError(error)

  return !isRouteNotFound(parsed) && DEFINITIVE_ERROR_CODES.has(parsed.code ?? '')
}

/** Coordinates recents sync across renderer windows sharing localStorage when Web Locks exist. */
export function withCrossWindowLock<T>(lockName: string, task: () => Promise<T>): Promise<T> {
  const locks =
    typeof navigator !== 'undefined'
      ? (
          navigator as {
            locks?: { request?: <R>(name: string, cb: () => Promise<R>) => Promise<R> }
          }
        ).locks
      : undefined

  return typeof locks?.request === 'function' ? locks.request(lockName, task) : task()
}

export function isValidVisit(entry: unknown): entry is SessionVisit {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'sessionId' in entry &&
    typeof entry.sessionId === 'string' &&
    entry.sessionId.length > 0 &&
    'openedAt' in entry &&
    typeof entry.openedAt === 'number' &&
    Number.isFinite(entry.openedAt)
  )
}

function isValidPending(entry: unknown): entry is PendingSessionMutation {
  if (typeof entry !== 'object' || entry === null || !('kind' in entry) || !('sessionId' in entry))
    return false
  if (typeof entry.sessionId !== 'string' || entry.sessionId.length === 0) return false
  if (entry.kind === 'forget') return true

  return (
    entry.kind === 'record' &&
    'openedAt' in entry &&
    typeof entry.openedAt === 'number' &&
    Number.isFinite(entry.openedAt)
  )
}

export function parseSessionHistory(raw: string | null): SessionVisit[] {
  try {
    const entries: unknown = JSON.parse(raw ?? '[]')

    return Array.isArray(entries)
      ? entries.filter(isValidVisit).slice(0, SESSION_HISTORY_LIMIT)
      : []
  } catch {
    return []
  }
}

export function mergeSessionVisits(
  primary: readonly SessionVisit[],
  secondary: readonly SessionVisit[],
): SessionVisit[] {
  const byId = new Map<string, number>()

  for (const visit of [...primary, ...secondary]) {
    if (!isValidVisit(visit)) continue
    const prev = byId.get(visit.sessionId)

    if (prev === undefined || visit.openedAt > prev) byId.set(visit.sessionId, visit.openedAt)
  }

  return [...byId.entries()]
    .map(([sessionId, openedAt]) => ({ sessionId, openedAt }))
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, SESSION_HISTORY_LIMIT)
}

export const readSessionHistory = (userId: string, teamId: string) =>
  parseSessionHistory(readLocalStorage(sessionHistoryKey(userId, teamId)))

export const writeSessionHistory = (userId: string, teamId: string, visits: SessionVisit[]) =>
  writeLocalStorage(
    sessionHistoryKey(userId, teamId),
    JSON.stringify(visits.slice(0, SESSION_HISTORY_LIMIT)),
  )

export const isSessionHistoryImported = (userId: string, teamId: string) =>
  readLocalStorage(sessionHistoryImportedKey(userId, teamId)) === '1'

export const markSessionHistoryImported = (userId: string, teamId: string) =>
  writeLocalStorage(sessionHistoryImportedKey(userId, teamId), '1')

export function readSessionHistoryRevision(userId: string, teamId: string): number {
  const raw = readLocalStorage(sessionHistoryRevisionKey(userId, teamId))

  if (raw === null) return -1
  const parsed = Number(raw)

  return Number.isInteger(parsed) && parsed >= 0 ? parsed : -1
}

export function writeSessionHistoryRevision(
  userId: string,
  teamId: string,
  revision: number,
): void {
  writeLocalStorage(sessionHistoryRevisionKey(userId, teamId), String(revision))
}

export function readPendingSessionMutations(
  userId: string,
  teamId: string,
): PendingSessionMutation[] {
  try {
    const parsed: unknown = JSON.parse(
      readLocalStorage(sessionHistoryPendingKey(userId, teamId)) ?? '[]',
    )

    if (!Array.isArray(parsed)) return []
    const byId = new Map<string, PendingSessionMutation>()

    for (const item of parsed) {
      if (isValidPending(item)) byId.set(item.sessionId, item)
    }

    return [...byId.values()]
  } catch {
    return []
  }
}

export function upsertPendingSessionMutations(
  userId: string,
  teamId: string,
  incoming: PendingSessionMutation[],
): void {
  const byId = new Map(
    readPendingSessionMutations(userId, teamId).map((item) => [item.sessionId, item]),
  )

  for (const item of incoming) byId.set(item.sessionId, item)
  writeLocalStorage(sessionHistoryPendingKey(userId, teamId), JSON.stringify([...byId.values()]))
}

export function dropPendingSessionMutations(
  userId: string,
  teamId: string,
  predicate: (item: PendingSessionMutation) => boolean,
): void {
  const current = readPendingSessionMutations(userId, teamId)
  const remaining = current.filter((item) => !predicate(item))

  if (remaining.length !== current.length) {
    writeLocalStorage(sessionHistoryPendingKey(userId, teamId), JSON.stringify(remaining))
  }
}

export function commitRemoteSnapshot(
  userId: string,
  teamId: string,
  snapshot: SessionRecentsSnapshot,
  state: ScopeSyncState,
): SessionVisit[] {
  // Share the highest committed revision through localStorage so another window's newer write
  // can never be overwritten by an older GET resolving in this window.
  const sharedRevision = Math.max(state.lastRevision, readSessionHistoryRevision(userId, teamId))

  state.lastRevision = sharedRevision
  if (typeof snapshot.revision === 'number') {
    if (snapshot.revision < sharedRevision) return readSessionHistory(userId, teamId)
    state.lastRevision = snapshot.revision
    writeSessionHistoryRevision(userId, teamId, snapshot.revision)
  }
  const remote = Array.isArray(snapshot.visits)
    ? mergeSessionVisits(snapshot.visits.filter(isValidVisit), [])
    : []
  const base = isSessionHistoryImported(userId, teamId)
    ? remote
    : mergeSessionVisits(readSessionHistory(userId, teamId), remote)
  const pending = readPendingSessionMutations(userId, teamId)
  const forgotten = new Set(
    pending.filter((item) => item.kind === 'forget').map((item) => item.sessionId),
  )
  const added = pending
    .filter(
      (item): item is Extract<PendingSessionMutation, { kind: 'record' }> => item.kind === 'record',
    )
    .map(({ sessionId, openedAt }) => ({ sessionId, openedAt }))
  const reconciled = mergeSessionVisits(
    base.filter((visit) => !forgotten.has(visit.sessionId)),
    added,
  )

  writeSessionHistory(userId, teamId, reconciled)

  return reconciled
}
