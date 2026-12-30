// Sends a previous report as evidence only, after checking who can read both conversations.
import { generalAccessOf, isBot, readsConversation } from '@/lib/agent/db/access'
import { logError } from '@/lib/observability'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { sameBoundary } from '@/mexerica/reserved-bots/boundary'

import { MAX_FAILURE_EXCERPT } from './stage-prompt'
import { ownInProject, stepRoom } from './step-bot'

import type { RunState } from './machine-shared'
import type { RetryContext } from './policy'
import type { WorkflowRun } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'

type Room = ReturnType<typeof stepRoom>

const ownerOnly = (room: AgentConversation) => isBot(room) || room.botTopicOf !== undefined
const teamReads = (room: AgentConversation) => !ownerOnly(room) && generalAccessOf(room) !== 'none'
const readersOf = (room: AgentConversation) => [
  room.userId,
  ...(ownerOnly(room) ? [] : (room.participantIds ?? [])),
]

function localRoom(room: AgentConversation, teamId: string, links: Set<string>): boolean {
  return (
    internal(room, teamId, links) &&
    !room.public &&
    room.kind !== 'channel' &&
    !room.originChannelIds?.length
  )
}

/** All destination readers must also read the source, including its owner. */
async function readersFor(
  run: WorkflowRun,
  origin: Room,
  destination: Room,
  earlier?: RetryContext['readers'],
): Promise<RetryContext['readers'] | undefined> {
  try {
    const [source, target, links, same] = await Promise.all([
      ownInProject(run.projectId, origin),
      ownInProject(run.projectId, destination),
      externalLinks([origin.sessionId, destination.sessionId]),
      sameBoundary(destination.sessionId, origin.sessionId),
    ])

    if (
      !source ||
      !target ||
      !same ||
      !localRoom(source, run.teamId, links) ||
      !localRoom(target, run.teamId, links)
    )
      return undefined
    const sourceReads = teamReads(source)

    if (teamReads(target) && (!sourceReads || earlier)) return undefined
    if (
      !readersOf(target).every(
        (reader) => readsConversation(source, reader) && (!earlier || earlier.includes(reader)),
      )
    )
      return undefined

    return earlier ?? (sourceReads ? null : readersOf(source))
  } catch (error) {
    logError('mexerica.workflow.failure_audience_failed', error, { run_id: run._id.toHexString() })

    return undefined
  }
}

/** Used before the old failure is cleared by the same conditional write that starts its retry. */
export async function carryFailure(run: WorkflowRun, next: RunState): Promise<RunState> {
  const cause = run.failure
  const origin = stepRoom(run)
  const said =
    cause?.stageKey === run.definitionSnapshot.stages[run.stageIndex]?.key
      ? cause?.said?.trim().slice(0, MAX_FAILURE_EXCERPT)
      : undefined
  const previous = run.retryContext?.effectKey === run.idempotencyKey ? run.retryContext : undefined
  const candidate = said
    ? {
        sessionId: origin.sessionId,
        userId: origin.userId,
        said,
        effectKey: next.idempotencyKey,
        readers: undefined,
      }
    : cause || !previous
      ? undefined
      : { ...previous, effectKey: next.idempotencyKey }

  if (!candidate) return next
  const destination = stepRoom({ ...run, ...next })
  const readers = await readersFor(
    run,
    { ...candidate, teamId: run.teamId },
    destination,
    candidate.readers,
  )

  const { retryContext: _, ...clean } = next

  return readers === undefined ? clean : { ...clean, retryContext: { ...candidate, readers } }
}

/** The owner may accept a team-readable report when the run has no result yet. */
export async function confirmedFailureOutput(
  run: WorkflowRun,
  userId: string,
): Promise<{ lastOutput?: string; lastOutputStage?: string }> {
  const failure = run.failure
  const room = stepRoom(run)

  if (!failure?.said || run.lastOutput !== undefined || room.userId !== userId) return {}
  const readers = await readersFor(run, room, room)

  return readers === null ? { lastOutput: failure.said, lastOutputStage: failure.stageKey } : {}
}

/** Reports belong to the conversation that received them, even when the run is visible. */
export async function mayReadFailure(run: WorkflowRun, userId: string): Promise<boolean> {
  if (!run.failure?.said) return false
  try {
    const source = await ownInProject(run.projectId, stepRoom(run))

    return source !== null && readsConversation(source, userId)
  } catch (error) {
    logError('mexerica.workflow.failure_read_check_failed', error, {
      run_id: run._id.toHexString(),
    })

    return false
  }
}

/** Late permission check for a wake-up immediately before building the model's messages. */
export async function failureForWake(run: WorkflowRun): Promise<string | undefined> {
  const report = run.retryContext

  if (!report || run.pendingEffectKey !== report.effectKey) return undefined

  const readers = await readersFor(
    run,
    { ...report, teamId: run.teamId },
    stepRoom(run),
    report.readers,
  )

  return readers === undefined ? undefined : report.said
}
