// What the person's answer to a cloud computer's card does. The server carries it out; no Agent hears.
import { setConversationArchived } from '@/lib/agent/db/archive'
import { resolveInputRequestRecord } from '@/lib/agent/db/pending-decision'
import { AppError } from '@/lib/errors'

import { cloudReason } from './availability'
import { startCloudComputer } from './computer'
import { endAsleep } from './deliver'
import { cloudWorkDeps } from './deps'
import { endingCardId, endingKind, isKeysCard } from './ending-card'
import { goWithoutKeys } from './keys'
import { lastSpans, openSpanOf } from './spans'
import { named, toTell, usedSince } from './undelivered'

import type { AgentConversation } from '@/lib/agent/db'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionAnswer } from '@/lib/agent/decision-answer'
import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkDeps } from './deps'

const UUID = 36

type Task = Pick<AgentConversation, 'sessionId' | 'userId'>

const noLongerOpen = () =>
  new AppError(409, 'decision_already_answered', 'This question is no longer open')

/** The machine the card is about, while it is still there and asleep. */
async function askedAbout(
  { sessionId, userId }: Task,
  requestId: string,
  deps: CloudWorkDeps,
): Promise<CloudMachine> {
  const id = requestId.slice(endingCardId(endingKind(requestId), '').length).slice(0, UUID)
  const row = await deps.lifecycle.machines.find(id)

  if (
    !row ||
    row.endingAt ||
    row.userId !== userId ||
    // Its own Task, or the one told of it after its Agent was deleted.
    ![row.workId, row.notice?.tasks[0], row.unkept?.told?.[0]].includes(sessionId) ||
    (await openSpanOf(row._id))
  )
    throw noLongerOpen()

  return row
}

/** On again, its files are kept as soon as the work is done, and its days count anew. */
async function turnOn({ teamId, userId, workId }: CloudMachine, deps: CloudWorkDeps) {
  if (!workId) throw noLongerOpen()
  const started = await startCloudComputer({ workId, teamId, userId }, deps)

  if (!('refused' in started)) {
    // The card closes only on a computer that is really there.
    if (await started.done) return
    throw new AppError(503, 'box_unavailable', 'The cloud computer could not start. Try again.')
  }
  throw new AppError(409, 'box_unavailable', 'The cloud computer cannot start now.', {
    place: 'cloud',
    reason: cloudReason(started.refused),
  })
}

/**
 * One that goes in a day is kept by being turned on; any other word leaves it to its day. One whose
 * files were never kept goes only by the second option, alone, and then at once.
 */
export async function answerEnding(
  task: Task,
  request: InputRequest,
  answer: DecisionAnswer | 'dismissed',
  actorId: string,
  deps: CloudWorkDeps = cloudWorkDeps(),
): Promise<void> {
  const { sessionId, userId } = task

  if (actorId !== userId)
    throw new AppError(403, 'forbidden', 'Only the owner can decide about this computer')
  if (isKeysCard(request)) {
    if (!(await goWithoutKeys(sessionId, userId, request.id, deps))) throw noLongerOpen()

    return
  }
  const idle = endingKind(request.id) === 'idle'
  const letGo =
    answer !== 'dismissed' &&
    !answer.text?.trim() &&
    answer.choices?.length === 1 &&
    answer.choices[0] === request.options?.[1]
  const close = () => resolveInputRequestRecord(sessionId, userId, request.id)

  // Carried out before the card closes: cut short in between, it is asked again, never lost.
  if (answer !== 'dismissed' && !(idle && letGo)) {
    const row = await askedAbout(task, request.id, deps)

    if (!letGo) {
      await turnOn(row, deps)
      // Done with no more: or it would be told to go again as soon as it sleeps.
      if (idle) await setConversationArchived(sessionId, false, { source: 'user', userId: actorId })
      // The sweep may have closed it already, seeing the computer on.
      await close()

      return
    }
    const { on } = await lastSpans(row._id)

    // Used since, it holds more than what the card spoke of. Nor a Task there that it did not name.
    if (
      !row.unkept ||
      usedSince(row.unkept.at, on) ||
      !named(row.unkept.told, await toTell(row)) ||
      !(await endAsleep(row, deps))
    )
      throw noLongerOpen()
  }
  if (!(await close())) throw noLongerOpen()
}
