import { randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'

import { raceDeadline } from '../autopilot-gateway'

import { inviteStillPending, inviteSourceAccessible } from './invites'
import { askCouncilModel, councilModelInput, parseCouncilAnswer, withCouncilAnswer } from './model'
import { councilOrigin, councilRoute, participantsStillEligible } from './policy'
import {
  expiredCouncilRound,
  nextCouncilStage,
  settleCouncilRound,
  stoppedCouncilRound,
} from './round'
import { councils, councilStopCutoff, isOpen, saveRound, scopeOf } from './store'
import { OPEN_STATUSES } from './types'

import type { CouncilDocument, CouncilRound } from './types'

const CALL_TIMEOUT_MS = 90_000
const CLAIM_LEASE_MS = CALL_TIMEOUT_MS + 15_000
const POLL_MS = 2_000
const CONCURRENCY = 8

export const councilWorkerDeps = {
  now: () => new Date(),
  ask: askCouncilModel,
  origin: councilOrigin,
  route: councilRoute,
  participants: participantsStillEligible,
}

type WorkerDeps = typeof councilWorkerDeps
type Claim = NonNullable<CouncilRound['claim']>

async function stillAuthorized(doc: CouncilDocument, deps: WorkerDeps) {
  const scope = scopeOf(doc)
  const { originSessionId, current, invite } = doc
  const cutoff = await councilStopCutoff(scope)
  if (cutoff && current.createdAt <= cutoff) return false
  if (!(await deps.origin(scope, originSessionId))) return false
  if (invite) {
    const allowed =
      current.mode === 'standard'
        ? await inviteStillPending(scope, invite, originSessionId, deps.now())
        : await inviteSourceAccessible(scope, invite, originSessionId)
    if (!allowed) return false
  }

  const route = await deps.route(scope, current.routeId)

  return (
    Boolean(route && route.stamp === current.routeStamp) &&
    (await deps.participants(scope, originSessionId, current.participants, current.draft.locale))
  )
}

async function claimStep(doc: CouncilDocument, deps: WorkerDeps) {
  const { current } = doc
  const now = deps.now()
  if (!isOpen(current)) return null
  if (current.deadlineAt <= now) {
    await saveRound(doc, expiredCouncilRound(current))

    return null
  }
  if (current.claim) {
    if (current.claim.leaseUntil <= now)
      await saveRound(doc, { ...current, claim: undefined, interruptionUnconfirmed: true })

    return null
  }
  if (current.status === 'paused' || current.status === 'awaiting_evidence') return null
  const stage = nextCouncilStage(current)
  if (!stage) {
    await saveRound(doc, settleCouncilRound(current, now))

    return null
  }
  if (!(await stillAuthorized(doc, deps))) {
    await saveRound(doc, stoppedCouncilRound(current, deps.now()))

    return null
  }
  const started = deps.now()
  if (current.deadlineAt <= started) {
    await saveRound(doc, expiredCouncilRound(current))

    return null
  }
  const claim: Claim = {
    token: randomUUID(),
    stage,
    leaseUntil: new Date(
      Math.min(current.deadlineAt.getTime(), started.getTime() + CLAIM_LEASE_MS),
    ),
  }
  const saved = await saveRound(doc, {
    ...current,
    status: 'running',
    statusSince: started,
    claim,
    attempts: [...current.attempts, stage],
  })

  return saved ? { saved, claim } : null
}

const claimedDocument = (doc: CouncilDocument, token: string) =>
  councils().findOne({
    _id: doc._id,
    ...scopeOf(doc),
    originSessionId: doc.originSessionId,
    decisionId: doc.decisionId,
    'current.version': doc.current.version,
    'current.claim.token': token,
  })

async function saveAnswer(
  doc: CouncilDocument,
  claim: Claim,
  answer: ReturnType<typeof parseCouncilAnswer>,
  uncertain: boolean,
  deps: WorkerDeps,
) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const latest = await claimedDocument(doc, claim.token)
    if (!latest) return
    const { current } = latest
    if (current.deadlineAt <= deps.now()) {
      if (await saveRound(latest, expiredCouncilRound(current))) return
      continue
    }
    if (!(await stillAuthorized(latest, deps))) {
      if (await saveRound(latest, stoppedCouncilRound(current, deps.now()))) return
      continue
    }
    const settledAt = deps.now()
    if (current.deadlineAt <= settledAt) {
      if (await saveRound(latest, expiredCouncilRound(current))) return
      continue
    }
    const updated = withCouncilAnswer(
      {
        ...current,
        claim: undefined,
        interruptionUnconfirmed: current.interruptionUnconfirmed || uncertain,
      },
      answer,
    )
    const round = nextCouncilStage(updated) ? updated : settleCouncilRound(updated, settledAt)
    if (await saveRound(latest, round)) return
  }
}

async function checkClaim(doc: CouncilDocument, claim: Claim, deps: WorkerDeps) {
  const latest = await claimedDocument(doc, claim.token)

  return latest && latest.current.deadlineAt > deps.now() && (await stillAuthorized(latest, deps))
}

/** Each persisted stage token permits at most one gateway POST. An abandoned token is never replayed. */
export async function runCouncilStep(
  doc: CouncilDocument,
  deps = councilWorkerDeps,
  signal?: AbortSignal,
) {
  if (signal?.aborted) return
  const reserved = await claimStep(doc, deps)
  if (!reserved) return
  const { claim, saved } = reserved
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()

  const watcher = setInterval(() => {
    void checkClaim(saved, claim, deps).then((active) => {
      if (!active) abort()
    }, abort)
  }, POLL_MS)
  watcher.unref()
  let text: string | null = null
  let sent = false
  try {
    if (!controller.signal.aborted && (await checkClaim(saved, claim, deps))) {
      const remaining = saved.current.deadlineAt.getTime() - deps.now().getTime()
      const reversedOrder =
        claim.stage === 'judge' && Number.parseInt(saved._id.slice(-1), 16) % 2 === 1
      const input = councilModelInput(saved.current, claim.stage, reversedOrder)

      text = await raceDeadline(
        () => {
          if (controller.signal.aborted) return Promise.resolve(null)
          sent = true

          return deps.ask(scopeOf(saved), input, saved.current.routeId, controller.signal)
        },
        Math.min(CALL_TIMEOUT_MS, remaining),
        { onTimeout: abort },
      )
    }
  } catch {
    // Errors can happen after transmission. The reserved attempt stays consumed.
  } finally {
    clearInterval(watcher)
    signal?.removeEventListener('abort', abort)
  }

  await saveAnswer(
    saved,
    claim,
    text ? parseCouncilAnswer(claim.stage, text) : null,
    sent && text === null,
    deps,
  )
}

const dueSteps = (now: Date) =>
  councils()
    .find({
      $or: [
        { 'current.status': { $in: [...OPEN_STATUSES] }, 'current.deadlineAt': { $lte: now } },
        {
          'current.status': { $in: ['queued', 'running'] },
          'current.claim.token': { $exists: false },
        },
        {
          'current.status': { $in: ['running', 'paused'] },
          'current.claim.leaseUntil': { $lte: now },
        },
      ],
    })
    .sort({ 'current.deadlineAt': 1, _id: 1 })
    .limit(CONCURRENCY * 2)
    .toArray()

let worker: { close: () => Promise<unknown> } | undefined

export function startCouncilWorker() {
  if (worker) return
  const controller = new AbortController()
  const active = new Map<string, Promise<void>>()
  let scan: Promise<void> | undefined

  const tick = () => {
    if (scan || controller.signal.aborted || active.size >= CONCURRENCY) return
    scan = dueSteps(new Date())
      .then((docs) => {
        if (controller.signal.aborted) return
        const ready = docs.filter((doc) => !active.has(doc._id)).slice(0, CONCURRENCY - active.size)

        for (const doc of ready) {
          const work = runCouncilStep(doc, councilWorkerDeps, controller.signal)
            .catch((error: unknown) =>
              logError('mexerica.berga.council_step_failed', error, { request_id: doc._id }),
            )
            .finally(() => active.delete(doc._id))

          active.set(doc._id, work)
        }
      })
      .catch((error: unknown) => logError('mexerica.berga.council_worker_failed', error))
      .finally(() => {
        scan = undefined
      })
  }
  const timer = setInterval(tick, POLL_MS)
  timer.unref()
  worker = {
    close: async () => {
      clearInterval(timer)
      controller.abort()
      await scan
      await Promise.allSettled(active.values())
    },
  }
  tick()
}

export async function stopCouncilWorker() {
  const running = worker
  worker = undefined
  await running?.close()
}
