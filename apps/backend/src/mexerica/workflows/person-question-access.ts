import { config } from '@/config'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { projects } from '@/mexerica/projects/store'
import { absent, eligible } from '@/mexerica/shared-tasks/access'
import { questionConflict } from '@/mexerica/shared-tasks/person-question'

import { canDecideOnRun } from './management'
import { stepRoom } from './step-bot'
import { workflowRuns } from './store'

import type { WorkflowRun } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { SharedTask } from '@/mexerica/shared-tasks/collection'
import type { NuphosTeamDoc } from '@/lib/identity/shared'
import type { ClientSession, Filter, ObjectId } from 'mongodb'

export async function fenceQuestionProject(
  scope: { teamId: string; projectId: string },
  senderId: ObjectId,
  team: NuphosTeamDoc,
  session: ClientSession,
) {
  const sender = eligible(team, senderId)
  const project = await projects().findOneAndUpdate(
    { _id: scope.projectId, teamId: scope.teamId },
    { $inc: { decisionWriteSerial: 1 } },
    { session, projection: { visibility: 1, createdBy: 1, memberIds: 1 } },
  )

  if (!sender || !project || !canDecideOnRun(project, senderId.toHexString(), sender.role))
    throw absent()
}

export async function fenceQuestionRun(
  task: SharedTask,
  team: NuphosTeamDoc,
  session: ClientSession,
) {
  if (!config.mexericaWorkflows || !task.question) throw absent()
  const run = await workflowRuns().findOneAndUpdate(
    {
      _id: task.question.runId,
      teamId: task.teamId.toHexString(),
      personQuestionId: task._id,
      status: { $in: ['waiting_approval', 'paused'] },
    },
    { $inc: { version: 1 } },
    { session, projection: { teamId: 1, projectId: 1 } },
  )

  if (!run) throw questionConflict()
  await fenceQuestionProject(run, task.sender.userId, team, session)
}

export async function privateQuestionRoom(
  run: WorkflowRun,
  stageIndex: number,
  userId: string,
  session?: ClientSession,
) {
  const room = stepRoom({ ...run, stageIndex })

  if (
    room.userId !== userId ||
    room.sessionId !== run.definitionSnapshot.sessionId ||
    room.userId !== run.definitionSnapshot.createdBy
  )
    return null

  const filter: Filter<AgentConversation> = {
    ...room,
    mexericaProjectId: run.projectId,
    archivedAt: { $exists: false },
    kind: { $ne: 'channel' },
  }
  const conversation = session
    ? await agentConversations().findOneAndUpdate(
        filter,
        { $inc: { workflowQuestionWriteSerial: 1 } },
        { session },
      )
    : await agentConversations().findOne(filter)

  if (
    !conversation ||
    conversation.participantIds?.length ||
    conversation.originChannelIds?.length ||
    (!isBot(conversation) && !conversation.botTopicOf && generalAccessOf(conversation) !== 'none')
  )
    return null

  return internal(conversation, room.teamId, await externalLinks([room.sessionId])) ? room : null
}

/** Recheck before scheduling and before dispatching, including a turn that waited in the queue. */
export async function mayDeliverReviewedAnswer(run: WorkflowRun) {
  const answer = run.reviewedAnswer

  if (answer?.stageIndex !== run.stageIndex) return true
  if (!answer.room) return false
  try {
    const room = await privateQuestionRoom(run, run.stageIndex, answer.room.userId)

    return room?.sessionId === answer.room.sessionId
  } catch {
    return false
  }
}
