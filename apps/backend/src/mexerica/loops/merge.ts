// A linked PR needs no model turn. Resolve only the resource already bound to this conversation.
import { ownConversation, reminders } from '@/lib/agent/reminders'
import { AppError } from '@/lib/errors'
import { normalizeLanguage } from '@/mexerica/error-copy'

import { externalLinks, internal } from '../internal-audience'
import { briefWords } from '../berga/brief-copy'

import { endLoop } from './checks'
import { isLastCheck } from './policy'
import { loops } from './store'

import type { Loop } from './store'
import type { Reminder } from '@/lib/agent/reminders'

type Scope = Pick<Loop, 'userId' | 'teamId' | 'sessionId'>

async function linked(scope: Scope, matches: (url: string, id: string) => boolean) {
  const room = await ownConversation(scope.userId, scope.sessionId, scope.teamId)

  if (
    !room ||
    room.public ||
    room.participantIds?.length ||
    room.generalAccess !== 'none' ||
    !internal(room, scope.teamId, await externalLinks([room.sessionId]))
  )
    return
  const resource = room.linkedResources?.find(
    (r) =>
      r.kind !== 'issue' &&
      (r.provider === 'github' || r.provider === 'gitlab') &&
      matches(r.url, r.id),
  )

  if (resource) return { room, resource }
}

export async function mergeTarget(
  scope: Scope & {
    requestedBy: string
    locale?: string
    request: { at?: string; inMinutes?: number }
  },
  url: string,
) {
  const found =
    scope.userId === scope.requestedBy && (await linked(scope, (bound) => bound === url))

  if (!found || !found.resource.number)
    throw new AppError(
      400,
      'invalid_request',
      'Use the exact link of a pull or merge request linked to this private conversation.',
    )

  return {
    id: found.resource.id,
    onClose: scope.request.at === undefined && scope.request.inMinutes === undefined,
    locale: scope.locale ?? found.room.metadata?.locale ?? 'en',
    number: found.resource.number,
  }
}

async function readState(found: NonNullable<Awaited<ReturnType<typeof linked>>>) {
  const { refreshSessionResource } = await import('@/lib/agent/session-resources')
  const fresh = await refreshSessionResource(found.room, found.resource)

  return fresh.state
}

// Keep the original reminder as a durable outbox: retries use the same message id even after a crash.
export async function checkMerge(
  reminder: Reminder,
  now: Date,
  read = readState,
): Promise<Reminder | null> {
  const { sessionId, userId, teamId } = reminder
  const pending = { _id: reminder._id, status: 'pending' as const }
  const loop = await loops().findOne({
    sessionId,
    userId,
    teamId,
    requestedBy: userId,
    reminderId: reminder._id.toHexString(),
    'merge.id': { $exists: true },
  })
  const target = loop?.merge && (await linked(loop, (_, id) => id === loop.merge?.id))

  if (!loop?.merge || !target) {
    await reminders().updateOne(pending, { $set: { status: 'cancelled' } })

    return null
  }
  let outcome = loop.outcome

  if (loop.status === 'active') {
    const state = await read(target).catch(() => 'unknown')
    const checks = loop.checks + (loop.gateSkips ?? 0)
    const final = isLastCheck({ ...loop, checks }, now)
    const settled = state === 'merged' || state === 'closed'

    // A webhook is just a hint. Keep the original check and its budget on a stale hint.
    if (!settled && now < reminder.dueAt) {
      await reminders().updateOne(
        { ...pending, attempts: reminder.attempts, nextAttemptAt: reminder.nextAttemptAt },
        { $set: { nextAttemptAt: reminder.dueAt, attempts: 0 } },
      )

      return null
    }
    if (!settled && !final) {
      await reminders().updateOne(pending, {
        $set: { status: 'delivered', ackedAt: now, dispatchedAt: now, skippedByGate: true },
      })

      return null
    }
    const words = briefWords(normalizeLanguage(loop.merge.locale) ?? 'en')
    const result = words.say(
      state === 'merged'
        ? 'mergeDone'
        : state === 'closed'
          ? 'mergeClosed'
          : state === 'open'
            ? 'mergeOpen'
            : 'mergeUnknown',
    )

    outcome = 'PR #' + String(loop.merge.number) + ' · ' + result
    const ended = await endLoop(
      loop,
      settled ? 'resolved' : 'exhausted',
      outcome,
      now,
      ['active'],
      undefined,
      loop.updatedAt,
    )

    if (!ended) return null
  } else if (!outcome || !['resolved', 'exhausted'].includes(loop.status)) {
    await reminders().updateOne(pending, { $set: { status: 'cancelled' } })

    return null
  }

  if (!(await linked(loop, (_, id) => id === loop.merge?.id))) {
    await reminders().updateOne(pending, { $set: { status: 'cancelled' } })

    return null
  }

  return reminders().findOneAndUpdate(
    pending,
    { $set: { kind: 'text', text: outcome } },
    { returnDocument: 'after' },
  )
}
