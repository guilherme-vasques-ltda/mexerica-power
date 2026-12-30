import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { sharedTasksDueAccounts, taskAccess } from '@/mexerica/shared-tasks/access'
import { retainedSharedTasks, sharedTasks } from '@/mexerica/shared-tasks/collection'
import {
  personQuestionCounterpart,
  questionAnswer,
  questionBindingsCurrent,
} from '@/mexerica/shared-tasks/person-question'
import { taskRecipients } from '@/mexerica/shared-tasks/reads'

import { canAskPerson } from './person-question'
import { privateQuestionRoom } from './person-question-access'

import type { RunViewer } from './recovery'
import type { WorkflowRun } from './store'

export async function pilotQuestionRecipient(teamId: string, userId: string) {
  if (!ObjectId.isValid(teamId) || !ObjectId.isValid(userId)) return
  const actor = { teamId: new ObjectId(teamId), userId: new ObjectId(userId) }

  if (!personQuestionCounterpart(actor)) return
  try {
    const [recipient] = await taskRecipients(actor, async () => {})

    return recipient
  } catch (error) {
    if (error instanceof AppError && error.status === 404) return
    throw error
  }
}

export async function presentPersonQuestion(run: WorkflowRun, viewer: RunViewer) {
  const blocked = run.personQuestionId ? { personQuestion: { status: 'waiting' } } : {}

  if (!canAskPerson(run)) return run.status === 'waiting_approval' ? blocked : {}
  const userId = viewer.userId

  if (
    !viewer.personQuestionHuman ||
    !viewer.canDecide ||
    !userId ||
    !ObjectId.isValid(userId) ||
    !ObjectId.isValid(run.teamId)
  )
    return blocked
  if (!run.personQuestionId) {
    const recipient = await pilotQuestionRecipient(run.teamId, userId)

    return recipient && (await privateQuestionRoom(run, run.stageIndex + 1, userId))
      ? { personQuestion: { status: 'available', version: run.version, recipient } }
      : {}
  }
  if (run.personQuestionBy !== userId) return blocked
  const actor = { teamId: new ObjectId(run.teamId), userId: new ObjectId(userId) }

  if (!personQuestionCounterpart(actor)) return blocked
  try {
    const { team } = await taskAccess(actor)

    const task = await sharedTasks().findOne({
      ...retainedSharedTasks,
      _id: run.personQuestionId,
      teamId: actor.teamId,
      'sender.userId': actor.userId,
      'question.runId': run._id,
    })

    const unavailable = { personQuestion: { status: 'unavailable' } }

    if (!(await privateQuestionRoom(run, run.stageIndex + 1, userId))) return unavailable
    if (!task?.question || !questionBindingsCurrent(task, team) || task.status === 'cancelled')
      return unavailable
    const accounts = [task.sender.userId, task.assignee.userId]

    if ((await sharedTasksDueAccounts(accounts)).size > 0) return unavailable

    const answer =
      task.question.answer === undefined
        ? undefined
        : questionAnswer(task.question.field, task.question.answer)

    return {
      personQuestion: {
        status: answer === undefined ? 'waiting' : 'answered',
        question: task.title,
        ...(answer === undefined ? {} : { answer, version: run.version }),
      },
    }
  } catch (error) {
    if (error instanceof AppError && error.status === 404) return blocked
    throw error
  }
}
