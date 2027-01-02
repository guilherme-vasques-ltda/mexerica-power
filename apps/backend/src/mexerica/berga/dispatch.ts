import { randomBytes } from 'node:crypto'

import { assertDelegatedModels } from './delegation-model'
import { deliverLate, deliverResult } from './dispatch-deliver'
import { eligibleBot, isBergaOrigin } from './dispatch-deps'
import { logMethodWait, methodWait, prepareMethodChecks } from './dispatch-method'
import { parseSteps } from './dispatch-plan'
import { assertMember } from './dispatch-reads'
import { advance, ADVANCING } from './dispatch-run'
import { ingestReport } from './dispatch-step'
import { stopRequest } from './dispatch-stop'
import { bergaRequests, LIMITS, requestView } from './dispatch-store'
import { isBerga } from './marker'
import { projectsOfSteps } from './project-bots'
import { claimReviewMode, reserveRequest } from './request-slots'
import { assertDispatchReviewer } from './reviewer-dispatch'
import { reviewerOfOwnerTurn, reviewerTurnRefused } from './reviewer-pick'
import { BERGA_STEP_KEY_PREFIX } from './step-key'
import { openRepeats } from './until/request'

import type {
  BergaRequestDoc,
  BergaRequestView,
  BergaScope,
  BergaStep,
  StoredStep,
} from './dispatch-store'
import type { RequestSource } from './request-source'
import type { AgentConversation } from '@/lib/agent/db'
import type { TaskReport } from '@/lib/agent/task-reports'
import type { ThreadActor } from '@/lib/agent/thread-bridge'

import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { redisEnabled } from '@/lib/redis'
import { passChrome } from '@/mexerica/chrome-extension/model-lock'
import { sha256Hex } from '@/mexerica/sha256-hex'
import { stopPointsForJob } from '@/mexerica/stop-points/job'

export { setupBergaDispatch } from './dispatch-store'
export { bergaDispatchDeps } from './dispatch-deps'
export { listBergaRequests, listBergaOpenWork, listBergaOverviewRequests } from './dispatch-reads'
export type { BergaRequestView, BergaScope, BergaStep } from './dispatch-store'

async function originOf(
  actor: ThreadActor & { originChannelId?: string },
): Promise<AgentConversation> {
  // Lazy: the turn graph reaches this module through the BERGA tools.
  const { authorizeThreadActor } = await import('@/lib/agent/thread-bridge')
  const origin = await authorizeThreadActor(actor)

  if (!isBergaOrigin(origin))
    throw new AppError(
      403,
      'berga_origin_refused',
      "Only Berga's private chat or one of your own Bots can start a Berga request.",
    )

  if (
    actor.originChannelId &&
    (await ownerBotChat(origin.sessionId, actor.userId)) !== actor.originChannelId
  )
    throw new AppError(
      409,
      'berga_origin_changed',
      'The private chat changed. Ask again in the current chat.',
    )

  return origin
}

async function resume(
  existing: BergaRequestDoc,
  origin: AgentConversation,
  stepsHash: string,
  inline: boolean,
) {
  if (existing.originSessionId !== origin.sessionId || existing.stepsHash !== stepsHash)
    throw new AppError(
      409,
      'berga_request_conflict',
      'This turn already delegated different steps. Check it with berga_overview; send changed work from a new turn.',
    )
  await advance(existing._id, { inline })

  return view(existing._id, 'model')
}

async function view(id: string, audience: 'person' | 'model' = 'person') {
  const doc = await bergaRequests().findOne({ _id: id })

  if (!doc) throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')

  return requestView(doc, audience)
}

/** A turn key identifies one request across retries. The server verifies all identities. */
export async function dispatchBerga(
  actor: ThreadActor & {
    originChannelId?: string
    requestSource?: RequestSource
    callerTurnKey?: string
    ownerRequestId?: string
  },
  turnKey: string,
  steps: BergaStep[],
  /** Kept with a proposal its owner answers later; without them, those the origin is under now. */
  keptStopPoints?: string[],
  options?: { returnToOrigin?: true; title?: string; reviewBeforeSending?: true },
): Promise<BergaRequestView> {
  // Reports reach a request through the native report queue; without it nothing would come back.
  if (!redisEnabled())
    throw new AppError(
      503,
      'berga_queue_unavailable',
      'Berga delegation needs the server job queue (Redis), which is off on this server. Nothing was started.',
    )
  if (typeof turnKey !== 'string' || !turnKey.trim() || turnKey.length > LIMITS.turnKey)
    throw new AppError(400, 'berga_turn_invalid', 'A Berga request needs its turn key.')
  const parsed = parseSteps(steps)
  const origin = await originOf(actor)

  const reviewer = reviewerOfOwnerTurn(origin, turnKey, actor.callerTurnKey)
  const scope = { teamId: actor.teamId, userId: actor.userId }
  const id = sha256Hex(JSON.stringify([actor.userId, actor.teamId, origin.sessionId, turnKey]))
  const stepsHash = options?.reviewBeforeSending
    ? sha256Hex(JSON.stringify([parsed, reviewer, 'review']))
    : sha256Hex(JSON.stringify(reviewer ? [parsed, reviewer] : parsed))
  const existing = await bergaRequests().findOne({ _id: id })

  const inline = !options?.returnToOrigin && isBerga(origin)

  if (existing) return resume(existing, origin, stepsHash, inline)
  await claimReviewMode(id, !!options?.reviewBeforeSending, scope)
  const bots = new Map<string, AgentConversation>()

  for (const botId of new Set(parsed.map((step) => step.botId)))
    bots.set(botId, await eligibleBot(scope, botId, origin.sessionId))
  const projectOf = await projectsOfSteps(scope, parsed, bots)

  if (reviewer) await assertDispatchReviewer(scope, actor.locale, parsed, bots, reviewer)
  let deadlineCheckId: string | undefined

  if (parsed.some((step) => step.projectDeadline)) {
    if (!isBerga(origin) || actor.originChannelId || !actor.ownerRequestId)
      throw new AppError(403, 'forbidden', 'Ask Berga in a private turn.')
    const { deadlineBrief } = await import('./deadline-brief')

    deadlineCheckId = (await deadlineBrief(scope, parsed, [...bots.values()])).checkId
  }
  await assertDelegatedModels(scope, actor.locale, parsed, (botId) => bots.get(botId)?.title)
  const [repeats, methods] = await Promise.all([
    openRepeats(parsed, bots),
    prepareMethodChecks(scope, parsed),
  ])

  if (reviewer && !reviewerOfOwnerTurn(await originOf(actor), turnKey, actor.callerTurnKey))
    throw reviewerTurnRefused()
  const { delegationThreadId } = await import('@/lib/agent/delegation-thread-id')
  const nonce = randomBytes(12).toString('hex')
  const now = new Date()
  const stored: StoredStep[] = parsed.map((step, index) => {
    const key = `${BERGA_STEP_KEY_PREFIX}${id.slice(0, 16)}:${nonce}:${String(index)}`

    const check = methods[index]
    const project = projectOf.get(step.botId)

    return {
      ...step,
      ...(project ? { project } : {}),
      ...(check?.pin ? { methodPin: check.pin } : {}),
      ...(check?.problem ? { methodWait: methodWait(check.problem) } : {}),
      ...(reviewer ? { requiredReviewer: reviewer } : {}),
      ...(deadlineCheckId ? { deadlineCheckId } : {}),
      ...(repeats[index] ? { repeat: repeats[index] } : {}),
      index,
      key,
      sessionId: delegationThreadId({ ...actor, sessionId: step.botId }, key),
      status: check?.problem ? 'waiting' : 'pending',
    }
  })
  const first = parsed[0]?.title ?? ''
  const stopPoints = keptStopPoints ?? stopPointsForJob(origin)
  const draft: BergaRequestDoc = {
    _id: id,
    userId: actor.userId,
    teamId: actor.teamId,
    originSessionId: origin.sessionId,
    ...(actor.originChannelId ? { originChannelId: actor.originChannelId } : {}),
    ...(actor.requestSource ? { requestSource: actor.requestSource } : {}),
    turnKey,
    stepsHash,
    locale: actor.locale,
    title:
      options?.title || (parsed.length > 1 ? `${first} (+${String(parsed.length - 1)})` : first),
    ...(stopPoints.length ? { stopPoints } : {}),
    status: 'running',
    steps: stored,
    createdAt: now,
    updatedAt: now,
    deadlineAt: new Date(now.getTime() + LIMITS.deadlineMs),
  }

  if (options?.reviewBeforeSending) {
    const { confirmDistribution } = await import('./dispatch-review')

    await confirmDistribution(draft)
    await originOf(actor)
  }
  const raced = await reserveRequest(draft)

  if (raced) return resume(raced, origin, stepsHash, inline)
  for (const step of stored) if (step.methodWait) logMethodWait(step.methodWait, 'preparation')
  await advance(id, { inline })

  return view(id, 'model')
}

/** Stops new steps and asks every live step's Task to stop; reports any stop it could not confirm. */
export async function stopBerga(
  scope: BergaScope,
  requestId: string,
  opts: { model?: boolean } = {},
): Promise<BergaRequestView> {
  await assertMember(scope)
  const doc = await bergaRequests().findOne({ _id: requestId, ...scope })

  if (!doc) throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')
  await stopRequest(doc, scope)

  return view(doc._id, opts.model ? 'model' : 'person')
}

/**
 * Called by the native report delivery once it has checked the report. A
 * BERGA step's report goes into its request, which answers the origin chat,
 * instead of waking the specialist Bot. Anything else returns false.
 */
export async function deliverBergaReport(
  report: TaskReport,
  child: AgentConversation,
  parent: AgentConversation,
): Promise<boolean> {
  const key = child.delegation?.requestId

  if (!key?.startsWith(BERGA_STEP_KEY_PREFIX)) return false
  const doc = await bergaRequests().findOne({
    userId: report.userId,
    teamId: report.teamId,
    'steps.sessionId': child.sessionId,
  })
  const step = doc?.steps.find((candidate) => candidate.sessionId === child.sessionId)

  if (!doc || step?.key !== key || step.botId !== parent.sessionId) return false
  // The answer, and the steps that follow, carry what this one reported.
  await passChrome(doc.originSessionId, [child.sessionId])
  const changed = await ingestReport(doc, step, {
    id: report._id,
    status: report.status,
    summary: report.summary,
    ...(report.data ? { data: report.data } : {}),
    at: report.createdAt,
  })

  if (doc.status === 'running') await advance(doc._id)
  else if (changed) await deliverLate(doc._id, step.sessionId, report._id)

  return true
}

/** Global and idempotent: finishes what an interruption left, from what is stored. */
export async function recoverBergaDispatch(): Promise<void> {
  const running = await bergaRequests()
    .find(ADVANCING, { projection: { _id: 1 } })
    .sort({ updatedAt: 1 })
    .limit(100)
    .toArray()

  for (const { _id } of running)
    await advance(_id).catch((error: unknown) => {
      logError('berga.dispatch.recover_failed', error, { request_id: _id })
    })
  const undelivered = await bergaRequests()
    .find({
      status: { $ne: 'running' },
      'delivery.deliveredAt': { $exists: false },
      'delivery.droppedAt': { $exists: false },
    })
    .sort({ updatedAt: 1 })
    .limit(100)
    .toArray()

  for (const doc of undelivered)
    await deliverResult(doc).catch((error: unknown) => {
      logError('berga.dispatch.delivery_failed', error, { request_id: doc._id })
    })
}
