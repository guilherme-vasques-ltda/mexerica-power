import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { withTransaction } from '@/lib/db'
import {
  absent,
  eligible,
  fenceAccounts,
  fenceTeam,
  readTask,
} from '@/mexerica/shared-tasks/access'
import { sharedTasks } from '@/mexerica/shared-tasks/collection'
import {
  fenceQuestionBindings,
  personQuestionCounterpart,
  questionAnswer,
  questionConflict,
  questionField,
} from '@/mexerica/shared-tasks/person-question'
import { checkTaskCapacity } from '@/mexerica/shared-tasks/store'

import { applyDecision } from './machine'
import { fenceQuestionProject, privateQuestionRoom } from './person-question-access'
import { workflowRuns } from './store'
import { PERSON_QUESTION_TEMPLATE } from './templates'
import { transitionUpdate } from './transition-write'

import type { WorkflowRun } from './store'
import type { WritingActor } from '@/mexerica/shared-tasks/access'
import type { ClientSession, UpdateFilter } from 'mongodb'

const version = z.number().int().positive()
const objectId = z.string().regex(/^[a-f0-9]{24}$/u)

export const personQuestionCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('ask'),
    version,
    assigneeId: objectId,
    joinedAt: z.string().datetime(),
    question: z.string().trim().min(1).max(160),
    field: questionField,
  }),
  z.strictObject({ action: z.literal('continue'), version }),
])

type Command = z.infer<typeof personQuestionCommand>
type Scope = { projectId: string; runId: string }

export function canAskPerson(run: WorkflowRun) {
  const { stages } = run.definitionSnapshot
  const expected = PERSON_QUESTION_TEMPLATE.stages

  return (
    run.status === 'waiting_approval' &&
    !run.repair &&
    run.stageIndex === 0 &&
    stages.length === expected.length &&
    stages.every(
      (stage, index) => stage.key === expected[index]?.key && stage.kind === expected[index]?.kind,
    )
  )
}

export async function changePersonQuestion(
  actor: WritingActor,
  scope: Scope,
  command: Command,
  now: Date,
) {
  const counterpart = personQuestionCounterpart(actor)

  if (!counterpart) throw absent()
  const id = new ObjectId(scope.runId)
  const teamId = actor.teamId.toHexString()

  await withTransaction(async (session) => {
    const { team, binding } = await fenceTeam(actor, session)
    const run = await workflowRuns().findOne(
      { _id: id, teamId, projectId: scope.projectId },
      { session },
    )

    if (!run) throw absent()
    if (run.version !== command.version || !canAskPerson(run)) throw questionConflict()
    await fenceQuestionProject(run, actor.userId, team, session)
    const room = await privateQuestionRoom(
      run,
      run.stageIndex + 1,
      actor.userId.toHexString(),
      session,
    )

    if (!room) throw questionConflict()
    if (command.action === 'ask') {
      const target = eligible(team, counterpart)

      if (
        !target ||
        target.joinedAt.toISOString() !== command.joinedAt ||
        target.userId.toHexString() !== command.assigneeId
      )
        throw absent()
      if (run.personQuestionId) throw questionConflict()
      const checkDeadline = await fenceAccounts(session, [binding.userId, target.userId])

      await checkTaskCapacity(actor, binding, target, counterpart, session)
      const taskId = new ObjectId()

      await updateQuestionRun(
        run,
        {
          $set: {
            personQuestionId: taskId,
            personQuestionBy: actor.userId.toHexString(),
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        session,
      )
      await sharedTasks().insertOne(
        {
          _id: taskId,
          teamId: actor.teamId,
          sender: { userId: binding.userId, joinedAt: binding.joinedAt, seenVersion: 1 },
          assignee: { userId: target.userId, joinedAt: target.joinedAt, seenVersion: 0 },
          title: command.question,
          description: '',
          status: 'todo',
          revision: 1,
          updatedAt: now,
          history: [{ type: 'create', by: 'sender', at: now }],
          receipts: [],
          question: { runId: run._id, field: command.field },
        },
        { session },
      )
      await checkDeadline()

      return
    }
    if (!run.personQuestionId) throw questionConflict()
    const task = await readTask(actor, binding, run.personQuestionId, session)
    const field = task.question?.field
    const value = task.question?.answer

    if (!task.sender.userId.equals(actor.userId) || !task.question?.runId.equals(run._id))
      throw absent()
    if (task.status !== 'done' || !field || value === undefined) throw questionConflict()
    const checkDeadline = await fenceQuestionBindings(task, team, session)
    const result = applyDecision(
      run,
      run.definitionSnapshot,
      'approve',
      now,
      actor.userId.toHexString(),
    )

    if (!result.ok) throw questionConflict()
    const answer = questionAnswer(field, value)

    if (answer === undefined) throw questionConflict()
    const update = transitionUpdate(result.state, now, { askedByOthers: true })

    await updateQuestionRun(
      run,
      {
        ...update,
        $set: {
          ...update.$set,
          reviewedAnswer: {
            stageIndex: result.state.stageIndex,
            room,
            text: `${task.title}\n${answer}`,
          },
        },
        $unset: { ...update.$unset, personQuestionId: '', personQuestionBy: '' },
      },
      session,
    )
    await checkDeadline()
  })
}

async function updateQuestionRun(
  run: WorkflowRun,
  update: UpdateFilter<WorkflowRun>,
  session: ClientSession,
) {
  const saved = await workflowRuns().updateOne(
    { _id: run._id, teamId: run.teamId, version: run.version },
    update,
    { session },
  )

  if (!saved.matchedCount) throw questionConflict()
}
