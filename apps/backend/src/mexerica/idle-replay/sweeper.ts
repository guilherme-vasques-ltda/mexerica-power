// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { setImmediate, setTimeout as sleep } from 'node:timers/promises'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentRuns } from '@/lib/agent/run-admission'
import { logEvent } from '@/lib/observability'
import { localAdmissionBlocked, readSessionAdmission } from '@/mexerica/session-admission-snapshot'

type AgentRun = NonNullable<ReturnType<typeof agentRuns.get>>

const SWEEP_MS = 60_000
const SCAN_LIMIT = 512
const CHECK_LIMIT = 8
const RECONNECT_GRACE_MS = 60_000

export async function conversationIdle(
  run: Pick<AgentRun, 'userId' | 'sessionId'>,
  cutoff: number,
) {
  return Boolean(
    await agentConversations().findOne(
      {
        sessionId: run.sessionId,
        userId: run.userId,
        lastActiveAt: { $lte: new Date(cutoff) },
        'inputRequests.status': { $ne: 'open' },
        'approvalCards.status': { $ne: 'waiting' },
        'claudeCodePreviewContext.activeTurnKey': { $exists: false },
        'claudeCodePreviewContext.activeScheduledTriggerId': { $exists: false },
        $or: [
          { runtimeOperation: { $exists: false } },
          { 'runtimeOperation.expiresAt': { $lte: new Date() } },
        ],
      },
      { projection: { _id: 1 } },
    ),
  )
}

const defaults = {
  idle: conversationIdle,
  clear: async (run: AgentRun) =>
    (await readSessionAdmission(run.userId, run.sessionId)) === 'clear',
  current: (run: AgentRun) =>
    agentRuns.get(run.key) === run && !localAdmissionBlocked(run.userId, run.sessionId),
}

function settled(run: AgentRun) {
  return (
    run.done && !run.awaitingDecision && !run.awaitingAuthorization && run.subscribers.size === 0
  )
}

function candidate(run: AgentRun, cutoff: number) {
  return settled(run) && run.lastAccessAt <= cutoff && run.idleReplay?.candidate()
}

export async function relieveIdleRun(run: AgentRun, cutoff: number, deps = defaults) {
  if (!candidate(run, cutoff) || !(await deps.idle(run, cutoff))) return
  if (!(await deps.clear(run))) return
  const apply = await run.idleReplay?.prepare()

  if (!apply || !(await deps.idle(run, cutoff)) || !(await deps.clear(run))) return
  if (deps.current(run) && candidate(run, cutoff)) return apply()
}

let relieving: Promise<unknown> = Promise.resolve()

/**
 * A saved turn's replay shrinks once nobody has read it for `graceMs`, so a client that dropped
 * near the end still gets every frame whole. One turn at a time, however many ended together.
 */
export async function relieveFinishedRun(run: AgentRun, graceMs = RECONNECT_GRACE_MS) {
  if (!config.mexericaIdleMemoryMinutes) return
  for (let wait = graceMs; wait > 0; wait = run.lastAccessAt + graceMs - Date.now())
    await sleep(wait, undefined, { ref: false })
  const relief = relieving.then(() => shrink(run))

  relieving = relief.catch(() => undefined)

  return relief
}

async function shrink(run: AgentRun) {
  const { lastAccessAt } = run
  const idle = () => settled(run) && run.lastAccessAt === lastAccessAt
  const yes = () => Promise.resolve(true)

  await setImmediate()
  if (!idle()) return
  await run.idleReplay?.trim(idle)

  return relieveIdleRun(run, lastAccessAt, { ...defaults, idle: yes, clear: yes })
}

export function startIdleReplaySweeper() {
  const minutes = config.mexericaIdleMemoryMinutes

  if (!minutes) return
  let cursor = agentRuns.values()
  let sweeping = false
  const stop = new AbortController()
  const deps = {
    ...defaults,
    current: (run: AgentRun) => !stop.signal.aborted && defaults.current(run),
  }
  const sweep = async () => {
    if (sweeping) return
    sweeping = true
    const cutoff = Date.now() - minutes * 60_000
    const sessions = new Set<string>()
    let items = 0
    let estimatedBytes = 0
    let checked = 0
    let skipped = 0

    try {
      for (let i = 0; i < SCAN_LIMIT && checked < CHECK_LIMIT; i++) {
        if (stop.signal.aborted) break
        const next = cursor.next()

        if (next.done) {
          cursor = agentRuns.values()
          break
        }
        const run = next.value

        if (!candidate(run, cutoff)) continue
        checked++
        const result = await relieveIdleRun(run, cutoff, deps).catch(() => {
          skipped++
        })

        if (!result) continue
        sessions.add(run.sessionId)
        items += result.items
        estimatedBytes += result.estimatedBytes
      }
      if (items || skipped)
        logEvent('info', 'mexerica.idle_memory.sweep', {
          sessions: sessions.size,
          items,
          estimated_bytes: estimatedBytes,
          checks_unavailable: skipped,
        })
    } finally {
      sweeping = false
    }
  }
  const timer = setInterval(() => void sweep(), SWEEP_MS)

  timer.unref()

  return () => {
    stop.abort()
    clearInterval(timer)
  }
}
