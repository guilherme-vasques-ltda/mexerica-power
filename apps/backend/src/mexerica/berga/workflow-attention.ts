// The workflow runs that wait on the person: an approval, or a choice after a step failed.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { sharedTasks } from '@/mexerica/shared-tasks/collection'
import { projects } from '@/mexerica/projects/store'
import { canDecideOnRun } from '@/mexerica/workflows/management'
import { STAGE_FAILED } from '@/mexerica/workflows/recover'
import { currentStep } from '@/mexerica/workflows/repair/machine'
import { workflowRuns, workflows } from '@/mexerica/workflows/store'

import { clip } from './dispatch-store'

import type { BergaAttentionItem } from './attention'
import type { BergaScope } from './dispatch-store'
import type { NuphosTeamRole } from '@/lib/identity/types'

const KEPT = 50
const DETAIL = 300

const WAITS_FOR_PERSON = {
  $or: [
    { status: 'waiting_approval' as const },
    { status: 'paused' as const, reason: STAGE_FAILED },
  ],
}

/** Workflow runs waiting for approval, or for a choice after a failed step, in projects this person can decide on; none without a team role. */
export async function waitingWorkflowRuns(
  scope: BergaScope,
  role?: NuphosTeamRole,
): Promise<BergaAttentionItem[]> {
  if (!config.mexericaWorkflows || role === undefined) return []
  const projectIds = await workflowRuns().distinct('projectId', {
    teamId: scope.teamId,
    ...WAITS_FOR_PERSON,
  })

  if (projectIds.length === 0) return []
  const allowed = (
    await projects()
      .find({ teamId: scope.teamId, _id: { $in: projectIds } })
      .toArray()
  )
    .filter((project) => canDecideOnRun(project, scope.userId, role))
    .map((project) => project._id)

  if (allowed.length === 0) return []
  const relevant = await workflowRuns()
    .find({
      teamId: scope.teamId,
      projectId: { $in: allowed },
      $and: [
        WAITS_FOR_PERSON,
        { $or: [{ repair: { $exists: false } }, { 'repair.ownerUserId': scope.userId }] },
        { $or: [{ personQuestionId: { $exists: false } }, { personQuestionBy: scope.userId }] },
      ],
    })
    .sort({ stageStartedAt: -1, _id: -1 })
    .limit(KEPT)
    .toArray()

  if (relevant.length === 0) return []
  const definitions = await workflows()
    .find({
      teamId: scope.teamId,
      _id: { $in: [...new Set(relevant.map((run) => run.workflowId))] },
    })
    .toArray()
  const byId = new Map(definitions.map((definition) => [String(definition._id), definition]))

  const questionIds = relevant.flatMap((run) =>
    run.personQuestionId ? [run.personQuestionId] : [],
  )
  const questions =
    questionIds.length && ObjectId.isValid(scope.teamId)
      ? await sharedTasks()
          .find(
            {
              _id: { $in: questionIds },
              teamId: new ObjectId(scope.teamId),
              'question.runId': { $exists: true },
            },
            {
              projection: {
                status: 1,
                revision: 1,
                'sender.revokedAt': 1,
                'assignee.revokedAt': 1,
              },
            },
          )
          .toArray()
      : []
  const taskById = new Map(questions.map((task) => [task._id.toHexString(), task]))

  return relevant.flatMap((run): BergaAttentionItem[] => {
    const definition = byId.get(String(run.workflowId))

    if (!definition) return []
    const stage = run.definitionSnapshot.stages[run.stageIndex]
    const { failure } = run

    if (failure)
      return [
        {
          key: `workflow-failed:${run._id.toHexString()}:${failure.at.toISOString()}`,
          kind: 'workflow_failed',
          title: definition.name,
          ...(stage ? { detail: clip(stage.title, DETAIL) } : {}),
          sessionId: definition.sessionId,
          projectId: run.projectId,
          runId: run._id.toHexString(),
          at: failure.at.toISOString(),
        },
      ]
    if (run.personQuestionId) {
      const question = taskById.get(run.personQuestionId.toHexString())
      const state =
        !question ||
        question.sender?.revokedAt ||
        question.assignee?.revokedAt ||
        question.status === 'cancelled'
          ? 'unavailable'
          : question.status === 'done'
            ? 'answered'
            : 'waiting'

      return [
        {
          key: `workflow-question:${run._id.toHexString()}:${String(question?.revision ?? 0)}`,
          kind: 'workflow_question',
          title: definition.name,
          detail: state,
          projectId: run.projectId,
          runId: run._id.toHexString(),
          at: run.stageStartedAt.toISOString(),
        },
      ]
    }
    const step = run.repair && currentStep(run)
    const prompt = stage?.kind === 'human_approval' ? stage.prompt : step?.preview?.name
    const round = step
      ? `:${step.phase}:${String(step.preview?.version ?? 0)}`
      : run.round
        ? `:${String(run.round)}`
        : ''

    return [
      {
        key: `workflow:${run._id.toHexString()}:${String(run.stageIndex)}:${String(run.attempt)}${round}`,
        // A repair is approved on its card, for the version shown there. An app that only knows how
        // to approve from the list drops a kind it does not know.
        kind: run.repair ? ('workflow_repair' as const) : ('workflow_waiting' as const),
        title: definition.name,
        ...(prompt ? { detail: clip(prompt, DETAIL) } : {}),
        sessionId: definition.sessionId,
        projectId: run.projectId,
        runId: run._id.toHexString(),
        ...(!run.repair ? { approvalVersion: run.version } : {}),
        at: run.stageStartedAt.toISOString(),
      },
    ]
  })
}
