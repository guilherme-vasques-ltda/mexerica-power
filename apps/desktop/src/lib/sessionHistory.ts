import {
  SESSION_HISTORY_LIMIT,
  commitRemoteSnapshot,
  dropPendingSessionMutations,
  errorCode,
  isDefinitiveError,
  isRouteUnsupported,
  isSessionHistoryImported,
  markSessionHistoryImported,
  mergeSessionVisits,
  parseSessionHistory,
  readPendingSessionMutations,
  readSessionHistory,
  sessionHistoryImportedKey,
  sessionHistoryKey,
  sessionHistoryPendingKey,
  upsertPendingSessionMutations,
  writeSessionHistory,
} from './session-history/store.ts'

import type {
  PendingSessionMutation,
  ScopeSyncState,
  SessionRecentsSnapshot,
  SessionVisit,
} from './session-history/store.ts'

export {
  mergeSessionVisits,
  parseSessionHistory,
  readPendingSessionMutations,
  readSessionHistory,
  sessionHistoryImportedKey,
  sessionHistoryKey,
  sessionHistoryPendingKey,
}
export type { PendingSessionMutation, SessionRecentsSnapshot, SessionVisit }

type RecentsBridge = {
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

function scopeState(userId: string, teamId: string): ScopeSyncState {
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

function recentsBridge(): RecentsBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as { api?: RecentsBridge }).api
}

async function runInitialImport(
  userId: string,
  teamId: string,
  bridge: RecentsBridge,
  state: ScopeSyncState,
): Promise<'ok' | 'stop'> {
  const local = readSessionHistory(userId, teamId)

  if (local.length === 0 || !bridge.mexericaImportSessionRecents) return 'ok'
  const importedMap = new Map(local.map((visit) => [visit.sessionId, visit.openedAt]))

  try {
    const res = await bridge.mexericaImportSessionRecents(teamId, local)

    markSessionHistoryImported(userId, teamId)
    dropPendingSessionMutations(
      userId,
      teamId,
      (item) => item.kind === 'record' && importedMap.get(item.sessionId) === item.openedAt,
    )
    commitRemoteSnapshot(userId, teamId, res, state)
    if (readPendingSessionMutations(userId, teamId).length === 0) state.needsRefresh = false

    return 'ok'
  } catch (error) {
    if (isRouteUnsupported(error)) state.unsupported = true

    return 'stop'
  }
}

async function replayForgets(
  userId: string,
  teamId: string,
  forgets: readonly PendingSessionMutation[],
  bridge: RecentsBridge,
  state: ScopeSyncState,
): Promise<'ok' | 'stop'> {
  if (forgets.length === 0) return 'ok'
  if (!bridge.mexericaForgetSessionRecents) return 'stop'
  const ids = forgets.map((item) => item.sessionId)
  const idSet = new Set(ids)
  const match = (item: PendingSessionMutation) =>
    item.kind === 'forget' && idSet.has(item.sessionId)

  try {
    const res = await bridge.mexericaForgetSessionRecents(teamId, ids)

    dropPendingSessionMutations(userId, teamId, match)
    commitRemoteSnapshot(userId, teamId, res, state)

    return 'ok'
  } catch (error) {
    if (isRouteUnsupported(error)) {
      state.unsupported = true

      return 'stop'
    }
    if (!isDefinitiveError(error)) return 'stop'
    dropPendingSessionMutations(userId, teamId, match)

    return 'ok'
  }
}

async function replayRecords(
  userId: string,
  teamId: string,
  records: readonly Extract<PendingSessionMutation, { kind: 'record' }>[],
  bridge: RecentsBridge,
  state: ScopeSyncState,
): Promise<'ok' | 'stop'> {
  for (const rec of records) {
    if (!bridge.mexericaRecordSessionRecent) return 'stop'
    const match = (item: PendingSessionMutation) =>
      item.kind === 'record' && item.sessionId === rec.sessionId && item.openedAt === rec.openedAt

    try {
      const res = await bridge.mexericaRecordSessionRecent(teamId, rec.sessionId, rec.openedAt)

      dropPendingSessionMutations(userId, teamId, match)
      commitRemoteSnapshot(userId, teamId, res, state)
    } catch (error) {
      if (isRouteUnsupported(error)) {
        state.unsupported = true

        return 'stop'
      }
      if (!isDefinitiveError(error)) return 'stop'
      dropPendingSessionMutations(userId, teamId, match)
      if (errorCode(error) === 'not_found' || errorCode(error) === 'forbidden') {
        writeSessionHistory(
          userId,
          teamId,
          readSessionHistory(userId, teamId).filter((visit) => visit.sessionId !== rec.sessionId),
        )
      }
    }
  }

  return 'ok'
}

/**
 * Serializes all remote recents operations (import, pending replay, list refresh) for one
 * `(userId, teamId)` scope so offline mutations are replayed on reconnect and stale GET responses
 * can never overwrite newer confirmed writes.
 */
function runScopeSync(userId: string, teamId: string, refresh: boolean): Promise<SessionVisit[]> {
  if (!userId || !teamId) return Promise.resolve(readSessionHistory(userId, teamId))
  const bridge = recentsBridge()
  const state = scopeState(userId, teamId)

  if (!bridge || state.unsupported) return Promise.resolve(readSessionHistory(userId, teamId))
  if (refresh) state.needsRefresh = true
  if (state.running) return state.running

  const run = (async () => {
    try {
      for (let pass = 0; pass < 8 && !state.unsupported; pass += 1) {
        if (!isSessionHistoryImported(userId, teamId)) {
          if ((await runInitialImport(userId, teamId, bridge, state)) === 'stop') break
        }
        const pending = readPendingSessionMutations(userId, teamId)

        if (pending.length > 0) {
          const forgets = pending.filter((item) => item.kind === 'forget')
          const records = pending.filter(
            (item): item is Extract<PendingSessionMutation, { kind: 'record' }> =>
              item.kind === 'record',
          )

          if ((await replayForgets(userId, teamId, forgets, bridge, state)) === 'stop') break
          if ((await replayRecords(userId, teamId, records, bridge, state)) === 'stop') break
          continue
        }
        if (!state.needsRefresh || !bridge.mexericaListSessionRecents) break
        state.needsRefresh = false
        try {
          const res = await bridge.mexericaListSessionRecents(teamId)

          if (!isSessionHistoryImported(userId, teamId)) markSessionHistoryImported(userId, teamId)
          commitRemoteSnapshot(userId, teamId, res, state)
        } catch (error) {
          if (isRouteUnsupported(error)) state.unsupported = true
          break
        }
        if (readPendingSessionMutations(userId, teamId).length === 0 && !state.needsRefresh) break
      }

      return readSessionHistory(userId, teamId)
    } finally {
      state.running = null
    }
  })()

  state.running = run

  return run
}

/** Resets in-memory sync state (for tests). */
export function resetSessionHistorySyncState(): void {
  syncStates.clear()
}

/**
 * Syncs this person's recent sessions for `teamId` with the backend: imports legacy local history
 * once, replays any persisted offline mutations, then refreshes from the server.
 */
export function syncSessionHistory(userId: string, teamId: string): Promise<SessionVisit[]> {
  return runScopeSync(userId, teamId, true)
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

  if (!bridge?.mexericaForgetSessionRecents || scopeState(userId, teamId).unsupported) return
  upsertPendingSessionMutations(
    userId,
    teamId,
    unique.map((sessionId) => ({ kind: 'forget', sessionId })),
  )
  void runScopeSync(userId, teamId, false)
}

export function recordSessionVisit(userId: string, teamId: string, sessionId: string): void {
  const openedAt = Date.now()
  const entries = readSessionHistory(userId, teamId)

  writeSessionHistory(
    userId,
    teamId,
    [{ sessionId, openedAt }, ...entries.filter((entry) => entry.sessionId !== sessionId)].slice(
      0,
      SESSION_HISTORY_LIMIT,
    ),
  )
  if (!userId || !teamId) return
  const bridge = recentsBridge()

  if (!bridge?.mexericaRecordSessionRecent || scopeState(userId, teamId).unsupported) return
  upsertPendingSessionMutations(userId, teamId, [{ kind: 'record', sessionId, openedAt }])
  void runScopeSync(userId, teamId, false)
}
