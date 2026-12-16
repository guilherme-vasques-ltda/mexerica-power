import { parseAtlasError } from '../api/errors.ts'
import { readLocalStorage, writeLocalStorage } from '../app/localStorage.ts'

export type SessionVisit = { sessionId: string; openedAt: number }
const LIMIT = 8

type RecentsBridge = {
  mexericaListSessionRecents?: (teamId: string) => Promise<{ visits: SessionVisit[] }>
  mexericaRecordSessionRecent?: (
    teamId: string,
    sessionId: string,
    openedAt?: number,
  ) => Promise<{ visits: SessionVisit[] }>
  mexericaImportSessionRecents?: (
    teamId: string,
    visits: SessionVisit[],
  ) => Promise<{ visits: SessionVisit[] }>
  mexericaForgetSessionRecents?: (
    teamId: string,
    sessionIds: string[],
  ) => Promise<{ visits: SessionVisit[] }>
}

type ScopeSyncState = {
  pendingRecords: Map<string, number>
  pendingForgets: Set<string>
  inFlightSync: Promise<SessionVisit[]> | null
  unsupported: boolean
}

const syncStates = new Map<string, ScopeSyncState>()

export function sessionHistoryKey(userId: string, teamId: string): string {
  return `nuphos.sessionHistory.${JSON.stringify([userId, teamId])}`
}

export function sessionHistoryImportedKey(userId: string, teamId: string): string {
  return `nuphos.sessionHistory.imported.${JSON.stringify([userId, teamId])}`
}

function isValidVisit(entry: unknown): entry is SessionVisit {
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

export function parseSessionHistory(raw: string | null): SessionVisit[] {
  try {
    const entries: unknown = JSON.parse(raw ?? '[]')

    if (!Array.isArray(entries)) return []

    return entries.filter(isValidVisit).slice(0, LIMIT)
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

    if (prev === undefined || visit.openedAt > prev) {
      byId.set(visit.sessionId, visit.openedAt)
    }
  }

  return [...byId.entries()]
    .map(([sessionId, openedAt]) => ({ sessionId, openedAt }))
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, LIMIT)
}

export function readSessionHistory(userId: string, teamId: string): SessionVisit[] {
  return parseSessionHistory(readLocalStorage(sessionHistoryKey(userId, teamId)))
}

function writeSessionHistory(userId: string, teamId: string, visits: SessionVisit[]): void {
  writeLocalStorage(sessionHistoryKey(userId, teamId), JSON.stringify(visits.slice(0, LIMIT)))
}

function isImported(userId: string, teamId: string): boolean {
  return readLocalStorage(sessionHistoryImportedKey(userId, teamId)) === '1'
}

function markImported(userId: string, teamId: string): void {
  writeLocalStorage(sessionHistoryImportedKey(userId, teamId), '1')
}

function scopeState(userId: string, teamId: string): ScopeSyncState {
  const key = sessionHistoryKey(userId, teamId)
  const existing = syncStates.get(key)

  if (existing) return existing
  const created: ScopeSyncState = {
    pendingRecords: new Map(),
    pendingForgets: new Set(),
    inFlightSync: null,
    unsupported: false,
  }

  syncStates.set(key, created)

  return created
}

function recentsBridge(): RecentsBridge | undefined {
  if (typeof window === 'undefined') return undefined

  return (window as { api?: RecentsBridge }).api
}

function isRouteUnsupported(error: unknown): boolean {
  return parseAtlasError(error).code === 'route_not_found'
}

function sanitizeRemoteVisits(visits: unknown): SessionVisit[] {
  if (!Array.isArray(visits)) return []

  return mergeSessionVisits(visits.filter(isValidVisit), [])
}

function applyPendingMutations(visits: SessionVisit[], state: ScopeSyncState): SessionVisit[] {
  const withoutForgotten = visits.filter((visit) => !state.pendingForgets.has(visit.sessionId))
  const pendingAdded: SessionVisit[] = [...state.pendingRecords.entries()].map(
    ([sessionId, openedAt]) => ({ sessionId, openedAt }),
  )

  return mergeSessionVisits(withoutForgotten, pendingAdded)
}

/** Resets in-memory sync state (for tests). */
export function resetSessionHistorySyncState(): void {
  syncStates.clear()
}

/**
 * Syncs this person's recent sessions for `teamId` with the backend.
 * On the first sync with existing local history, imports those local entries so
 * previously visited sessions are preserved and merged with server recents.
 * Falls back cleanly to the local cache when offline or against an older server.
 */
export function syncSessionHistory(userId: string, teamId: string): Promise<SessionVisit[]> {
  const local = readSessionHistory(userId, teamId)

  if (!userId || !teamId) return Promise.resolve(local)
  const bridge = recentsBridge()
  const state = scopeState(userId, teamId)

  if (!bridge?.mexericaListSessionRecents || state.unsupported) {
    return Promise.resolve(local)
  }
  if (state.inFlightSync) return state.inFlightSync

  const list = bridge.mexericaListSessionRecents
  const run = (async () => {
    try {
      const alreadyImported = isImported(userId, teamId)
      const response =
        !alreadyImported && local.length > 0 && bridge.mexericaImportSessionRecents
          ? await bridge.mexericaImportSessionRecents(teamId, local)
          : await list(teamId)

      if (!alreadyImported) markImported(userId, teamId)
      const reconciled = applyPendingMutations(sanitizeRemoteVisits(response.visits), state)

      writeSessionHistory(userId, teamId, reconciled)

      return reconciled
    } catch (error) {
      if (isRouteUnsupported(error)) state.unsupported = true

      return readSessionHistory(userId, teamId)
    } finally {
      state.inFlightSync = null
    }
  })()

  state.inFlightSync = run

  return run
}

/** Chats this person can no longer open: asking for them again would only be refused. */
export function forgetSessionVisits(userId: string, teamId: string, sessionIds: string[]): void {
  const unique = [...new Set(sessionIds.filter(Boolean))]

  if (unique.length === 0) return
  writeSessionHistory(
    userId,
    teamId,
    readSessionHistory(userId, teamId).filter((entry) => !unique.includes(entry.sessionId)),
  )
  if (!userId || !teamId) return
  const bridge = recentsBridge()
  const state = scopeState(userId, teamId)

  if (!bridge?.mexericaForgetSessionRecents || state.unsupported) return
  for (const id of unique) {
    state.pendingRecords.delete(id)
    state.pendingForgets.add(id)
  }
  void bridge
    .mexericaForgetSessionRecents(teamId, unique)
    .then((response) => {
      for (const id of unique) state.pendingForgets.delete(id)
      const remote = sanitizeRemoteVisits(response.visits)
      const base = isImported(userId, teamId)
        ? remote
        : mergeSessionVisits(
            readSessionHistory(userId, teamId).filter((entry) => !unique.includes(entry.sessionId)),
            remote,
          )

      writeSessionHistory(userId, teamId, applyPendingMutations(base, state))
    })
    .catch((error: unknown) => {
      for (const id of unique) state.pendingForgets.delete(id)
      if (isRouteUnsupported(error)) state.unsupported = true
    })
}

export function recordSessionVisit(userId: string, teamId: string, sessionId: string): void {
  const openedAt = Date.now()
  const entries = readSessionHistory(userId, teamId)

  writeSessionHistory(
    userId,
    teamId,
    [{ sessionId, openedAt }, ...entries.filter((entry) => entry.sessionId !== sessionId)].slice(
      0,
      LIMIT,
    ),
  )
  if (!userId || !teamId) return
  const bridge = recentsBridge()
  const state = scopeState(userId, teamId)

  if (!bridge?.mexericaRecordSessionRecent || state.unsupported) return
  state.pendingForgets.delete(sessionId)
  state.pendingRecords.set(sessionId, openedAt)
  void bridge
    .mexericaRecordSessionRecent(teamId, sessionId, openedAt)
    .then((response) => {
      if (state.pendingRecords.get(sessionId) === openedAt) {
        state.pendingRecords.delete(sessionId)
      }
      const remote = sanitizeRemoteVisits(response.visits)
      const base = isImported(userId, teamId)
        ? remote
        : mergeSessionVisits(readSessionHistory(userId, teamId), remote)

      writeSessionHistory(userId, teamId, applyPendingMutations(base, state))
    })
    .catch((error: unknown) => {
      if (state.pendingRecords.get(sessionId) === openedAt) {
        state.pendingRecords.delete(sessionId)
      }
      if (isRouteUnsupported(error)) state.unsupported = true
    })
}
