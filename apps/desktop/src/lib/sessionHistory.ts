import {
  FORGET_BATCH_SIZE,
  SESSION_HISTORY_LIMIT,
  commitRemoteSnapshot,
  dropPendingSessionMutations,
  errorCode,
  isDefinitiveError,
  isRouteUnsupported,
  isSessionHistoryImported,
  markSessionHistoryImported,
  readPendingSessionMutations,
  readSessionHistory,
  recentsBridge,
  scopeSyncState,
  sessionHistoryKey,
  upsertPendingSessionMutations,
  withCrossWindowLock,
  writeSessionHistory,
} from './session-history/store.ts'

import type {
  PendingSessionMutation,
  RecentsBridge,
  ScopeSyncState,
  SessionRecentsSnapshot,
  SessionVisit,
} from './session-history/store.ts'

export {
  mergeSessionVisits,
  parseSessionHistory,
  readPendingSessionMutations,
  readSessionHistory,
  resetSessionHistorySyncState,
  sessionHistoryImportedKey,
  sessionHistoryKey,
  sessionHistoryPendingKey,
  sessionHistoryRevisionKey,
} from './session-history/store.ts'
export type { PendingSessionMutation, SessionRecentsSnapshot, SessionVisit }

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
  const allIds = forgets.map((item) => item.sessionId)

  for (let start = 0; start < allIds.length; start += FORGET_BATCH_SIZE) {
    const chunk = allIds.slice(start, start + FORGET_BATCH_SIZE)
    const chunkSet = new Set(chunk)
    const match = (item: PendingSessionMutation) =>
      item.kind === 'forget' && chunkSet.has(item.sessionId)

    try {
      const res = await bridge.mexericaForgetSessionRecents(teamId, chunk)

      dropPendingSessionMutations(userId, teamId, match)
      commitRemoteSnapshot(userId, teamId, res, state)
    } catch (error) {
      if (isRouteUnsupported(error)) {
        state.unsupported = true

        return 'stop'
      }
      if (!isDefinitiveError(error)) return 'stop'
      dropPendingSessionMutations(userId, teamId, match)
    }
  }

  return 'ok'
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

async function refreshFromServer(
  userId: string,
  teamId: string,
  bridge: RecentsBridge,
  state: ScopeSyncState,
): Promise<'continue' | 'done'> {
  if (!state.needsRefresh || !bridge.mexericaListSessionRecents) return 'done'
  state.needsRefresh = false
  try {
    const res = await bridge.mexericaListSessionRecents(teamId)

    if (!isSessionHistoryImported(userId, teamId)) markSessionHistoryImported(userId, teamId)
    commitRemoteSnapshot(userId, teamId, res, state)
  } catch (error) {
    if (isRouteUnsupported(error)) state.unsupported = true

    return 'done'
  }

  return readPendingSessionMutations(userId, teamId).length > 0 || state.needsRefresh
    ? 'continue'
    : 'done'
}

async function drainScopePasses(
  userId: string,
  teamId: string,
  bridge: RecentsBridge,
  state: ScopeSyncState,
): Promise<SessionVisit[]> {
  for (let pass = 0; pass < 8 && !state.unsupported; pass += 1) {
    if (
      !isSessionHistoryImported(userId, teamId) &&
      (await runInitialImport(userId, teamId, bridge, state)) === 'stop'
    ) {
      break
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
    if ((await refreshFromServer(userId, teamId, bridge, state)) === 'done') break
  }

  return readSessionHistory(userId, teamId)
}

/**
 * Serializes remote recents operations within and across windows (Web Locks + shared revision)
 * so offline mutations replay safely and stale responses never overwrite newer cache state.
 */
function runScopeSync(userId: string, teamId: string, refresh: boolean): Promise<SessionVisit[]> {
  if (!userId || !teamId) return Promise.resolve(readSessionHistory(userId, teamId))
  const bridge = recentsBridge()
  const state = scopeSyncState(userId, teamId)

  if (!bridge || state.unsupported) return Promise.resolve(readSessionHistory(userId, teamId))
  if (refresh) state.needsRefresh = true
  if (state.running) return state.running

  const lockName = `nuphos.sessionHistory.lock:${sessionHistoryKey(userId, teamId)}`
  const run = withCrossWindowLock(lockName, () =>
    drainScopePasses(userId, teamId, bridge, state),
  ).finally(() => {
    state.running = null
  })

  state.running = run

  return run
}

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

  if (!bridge?.mexericaForgetSessionRecents || scopeSyncState(userId, teamId).unsupported) return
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

  if (!bridge?.mexericaRecordSessionRecent || scopeSyncState(userId, teamId).unsupported) return
  upsertPendingSessionMutations(userId, teamId, [{ kind: 'record', sessionId, openedAt }])
  void runScopeSync(userId, teamId, false)
}
