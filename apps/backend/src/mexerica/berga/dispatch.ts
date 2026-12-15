import { createHash, randomBytes } from 'node:crypto'

import { z } from 'zod'

import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { redisEnabled } from '@/lib/redis'

import { deliverLate, deliverResult } from './dispatch-deliver'
import { eligibleBot, isBergaOrigin } from './dispatch-deps'
import { advance } from './dispatch-run'
import { ingestReport } from './dispatch-step'
import { stopRequest } from './dispatch-stop'
import { bergaRequests, LIMITS, requestView, reserveRequest } from './dispatch-store'
import { isBerga } from './marker'
import { BERGA_STEP_KEY_PREFIX } from './step-key'

import type {
  BergaRequestDoc,
  BergaRequestView,
  BergaScope,
  BergaStep,
  StoredStep,
} from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db'
import type { TaskReport } from '@/lib/agent/task-reports'
import type { ThreadActor } from '@/lib/agent/thread-bridge'

export { setupBergaDispatch } from './dispatch-store'
export { bergaDispatchDeps } from './dispatch-deps'
export type { BergaRequestView, BergaScope, BergaStep } from './dispatch-store'

/** Native delegation ids of BERGA steps start with this; the report hook reads nothing else. */
export { BERGA_STEP_KEY_PREFIX }

const option = z.string().trim().min(1).max(200).optional()
const stepsShape = z
  .array(
    z
      .object({
        botId: z.string().trim().min(1).max(100),
        title: z.string().trim().min(1).max(LIMITS.title),
        prompt: z.string().trim().min(1).max(LIMITS.prompt),
        runtimeId: option,
        model: option,
        effort: option,
        dependsOn: z.array(z.number().int().min(0)).max(LIMITS.steps).optional(),
      })
      .strict(),
  )
  .min(1)
  .max(LIMITS.steps)

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

function parseSteps(steps: unknown) {
  const parsed = stepsShape.safeParse(steps)

  if (!parsed.success)
    throw new AppError(
      400,
      'berga_steps_invalid',
      `Give 1 to ${String(LIMITS.steps)} steps, each with botId, a title up to ${String(LIMITS.title)} characters and a prompt up to ${String(LIMITS.prompt)}.`,
    )

  return parsed.data.map((step, index) => {
    const dependsOn = [...new Set(step.dependsOn ?? [])].sort((a, b) => a - b)

    // Only earlier steps, so the plan can never wait on itself.
    if (dependsOn.some((dep) => dep >= index))
      throw new AppError(
        400,
        'berga_steps_invalid',
        `Step ${String(index)} may depend only on earlier steps (indexes below ${String(index)}).`,
      )

    return { ...step, dependsOn }
  })
}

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

async function resume(existing: BergaRequestDoc, origin: AgentConversation, stepsHash: string) {
  if (existing.originSessionId !== origin.sessionId || existing.stepsHash !== stepsHash)
    throw new AppError(
      409,
      'berga_request_conflict',
      'This turn already delegated different steps. Check it with berga_overview; send changed work from a new turn.',
    )
  await advance(existing._id, { inline: isBerga(origin) })

  return view(existing._id)
}

async function view(id: string) {
  const doc = await bergaRequests().findOne({ _id: id })

  if (!doc) throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')

  return requestView(doc)
}

/** A turn key identifies one request across retries. The server verifies all identities. */
export async function dispatchBerga(
  actor: ThreadActor & { originChannelId?: string },
  turnKey: string,
  steps: BergaStep[],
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

  const scope = { teamId: actor.teamId, userId: actor.userId }
  const id = hash([actor.userId, actor.teamId, origin.sessionId, turnKey])
  const stepsHash = hash(parsed)
  const existing = await bergaRequests().findOne({ _id: id })

  if (existing) return resume(existing, origin, stepsHash)
  for (const botId of new Set(parsed.map((step) => step.botId)))
    await eligibleBot(scope, botId, origin.sessionId)
  const { delegationThreadId } = await import('@/lib/agent/thread-delegation')
  const nonce = randomBytes(12).toString('hex')
  const now = new Date()
  const stored: StoredStep[] = parsed.map((step, index) => {
    const key = `${BERGA_STEP_KEY_PREFIX}${id.slice(0, 16)}:${nonce}:${String(index)}`

    return {
      ...step,
      index,
      key,
      sessionId: delegationThreadId({ ...actor, sessionId: step.botId }, key),
      status: 'pending',
    }
  })
  const first = parsed[0]?.title ?? ''

  const raced = await reserveRequest({
    _id: id,
    userId: actor.userId,
    teamId: actor.teamId,
    originSessionId: origin.sessionId,
    ...(actor.originChannelId ? { originChannelId: actor.originChannelId } : {}),
    turnKey,
    stepsHash,
    locale: actor.locale,
    title: parsed.length > 1 ? `${first} (+${String(parsed.length - 1)})` : first,
    status: 'running',
    steps: stored,
    createdAt: now,
    updatedAt: now,
    deadlineAt: new Date(now.getTime() + LIMITS.deadlineMs),
  })

  if (raced) return resume(raced, origin, stepsHash)
  await advance(id, { inline: isBerga(origin) })

  return view(id)
}

async function assertMember(scope: BergaScope) {
  if (!(await getTeamMembership(scope.userId, scope.teamId)))
    throw new AppError(403, 'berga_forbidden', 'You are not a member of this team.')
}

/** Stops new steps and asks every live step's Task to stop; reports any stop it could not confirm. */
export async function stopBerga(scope: BergaScope, requestId: string): Promise<BergaRequestView> {
  await assertMember(scope)
  const doc = await bergaRequests().findOne({ _id: requestId, ...scope })

  if (!doc) throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')
  await stopRequest(doc, scope)

  return view(doc._id)
}

/** The person's own requests in this team, newest first, without prompts or results. */
export async function listBergaRequests(scope: BergaScope): Promise<BergaRequestView[]> {
  await assertMember(scope)
  const docs = await bergaRequests()
    .find({ userId: scope.userId, teamId: scope.teamId })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()

  return docs.map(requestView)
}

type ConversationScope = BergaScope & { sessionId: string }
const OPEN_WORK_LIMIT = LIMITS.openRequests + LIMITS.parkedRequests

function conversationWorkFilter({ userId, teamId, sessionId }: ConversationScope) {
  return {
    userId,
    teamId,
    $or: [
      { originSessionId: sessionId },
      {
        $or: [
          { originSessionId: '' },
          { originSessionId: { $exists: false } },
          { originSessionId: { $type: 'null' as const } },
        ],
        originChannelId: { $exists: false },
      },
    ],
  }
}

export async function listBergaOpenWork(scope: ConversationScope) {
  await assertMember(scope)
  const docs = await bergaRequests()
    .find(
      { ...conversationWorkFilter(scope), status: 'running' },
      {
        projection: {
          originSessionId: 1,
          status: 1,
          title: 1,
          pausedAt: 1,
          'steps.title': 1,
          'steps.status': 1,
        },
      },
    )
    .sort({ createdAt: -1, _id: -1 })
    .limit(OPEN_WORK_LIMIT + 1)
    .toArray()

  return {
    requests: docs.slice(0, OPEN_WORK_LIMIT).map((doc) => ({
      id: doc._id,
      originSessionId: doc.originSessionId,
      title: doc.title,
      status: doc.status,
      paused: Boolean(doc.pausedAt),
      steps: doc.steps.map(({ title, status }) => ({ title, status })),
    })),
    more: docs.length > OPEN_WORK_LIMIT,
  }
}

export async function listBergaOverviewRequests(scope: ConversationScope) {
  const open = await listBergaOpenWork(scope)
  const recent = await listBergaRequests(scope)
  const current = new Map(recent.map((request) => [request.id, request]))
  const missing = open.requests.filter(({ id }) => !current.has(id)).map(({ id }) => id)

  if (missing.length) {
    const confirmed = await bergaRequests()
      .find({ ...conversationWorkFilter(scope), _id: { $in: missing } })
      .toArray()

    if (confirmed.length !== missing.length) {
      throw new AppError(
        409,
        'berga_overview_changed',
        'Could not confirm the request list. Check it again before retrying any work.',
      )
    }
    for (const doc of confirmed) current.set(doc._id, requestView(doc))
  }
  const candidates = open.requests.map(({ id }) => current.get(id)!)
  const ordered = [
    ...candidates.filter(({ status }) => status === 'running'),
    ...candidates.filter(({ status }) => status !== 'running'),
    ...recent,
  ]
  const requests = [...new Map(ordered.map((request) => [request.id, request])).values()]

  return { requests, more: open.more }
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
  const changed = await ingestReport(doc, step, {
    id: report._id,
    status: report.status,
    summary: report.summary,
    at: report.createdAt,
  })

  if (doc.status === 'running') await advance(doc._id)
  else if (changed) await deliverLate(doc._id, step.sessionId, report._id)

  return true
}

/** Global and idempotent: finishes what an interruption left, from what is stored. */
export async function recoverBergaDispatch(): Promise<void> {
  const running = await bergaRequests()
    .find({ status: 'running', pausedAt: { $exists: false } }, { projection: { _id: 1 } })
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
