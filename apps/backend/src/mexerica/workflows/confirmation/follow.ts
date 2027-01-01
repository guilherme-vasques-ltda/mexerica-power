// MEP-2636: the confirmations a person follows in the conversation their workflow belongs to.
// Read only, from the recorded runs; the instruction and the link leave the server here alone.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'

import { OPEN_RUN_STATUSES } from '../policy'
import { presentLiveRun } from '../present'
import { authorizedRunRoom } from '../step-bot'
import { workflowRuns, workflows } from '../store'

import { ownerPrivateBotChat } from './bot-chat'

import type { ConfirmationStage } from '../policy'
import type { WorkflowRun } from '../store'

const USED_SHOWN_MS = 24 * 60 * 60_000
const KEPT = 20

type Who = { teamId: string; userId: string; sessionId: string }

/** The step after the confirmation, only once it has begun: queued behind it is not begun. */
function startedAfter(run: WorkflowRun, index: number): string | null {
  const next = run.definitionSnapshot.stages[index + 1]
  const begun =
    run.status === 'completed' ||
    run.stageIndex > index + 1 ||
    (run.stageIndex === index + 1 &&
      (run.pendingEffectKey !== undefined || run.status === 'waiting_approval'))

  return next && begun ? next.title : null
}

async function followedRun(run: WorkflowRun, userId: string, now: Date) {
  const view = await presentLiveRun(run, now, { userId, canDecide: false })
  const { stages } = run.definitionSnapshot
  const used = view.confirmationHistory
    ?.filter((row) => row.usedAt && now.getTime() - Date.parse(row.usedAt) < USED_SHOWN_MS)
    .at(-1)
  const key = view.confirmationWait?.stageKey ?? used?.stageKey
  const index = stages.findIndex((stage) => stage.key === key)

  if (index === -1 || !run.confirmationRequest) return null
  const stage = stages[index] as ConfirmationStage
  const waiting = view.confirmationWait
  const nextStage = waiting ? null : startedAfter(run, index)

  return {
    stage,
    // Used, with the next step still to begin: worth looking again soon.
    starting: !waiting && !nextStage && run.status === 'running' && index + 1 < stages.length,
    wait: {
      runId: view.id,
      projectId: run.projectId,
      stageTitle: stage.title,
      instruction: stage.instruction ?? null,
      link: run.confirmationLink ?? null,
      reference: run.confirmationRequest,
      // A queued run only holds a preliminary deadline.
      deadline: waiting && run.status !== 'queued' ? view.stageDeadlineAt : null,
      status: waiting?.status ?? ('used' as const),
      nextStage,
    },
  }
}

/** The workflow's conversation behind the one on screen: itself, or the Agent of a private chat. */
async function workflowRoom({ teamId, userId, sessionId }: Who) {
  const room = await agentConversations().findOne({ sessionId, teamId, userId })

  if (room?.kind !== 'channel') return room
  const botId = room.agentSessionIds?.[0]
  const bot = botId
    ? await agentConversations().findOne({ sessionId: botId, teamId, userId })
    : null
  const chat = bot && (await ownerPrivateBotChat({ ...bot, teamId }))

  return chat?.sessionId === sessionId ? bot : null
}

export async function followedConfirmations(who: Who, now: Date) {
  const { teamId, userId } = who
  const none = { waits: [], upcoming: false }

  if (!config.mexericaWorkflowConfirmations) return none
  const room = await workflowRoom(who)
  const projectId = room?.mexericaProjectId

  if (!room || !projectId) return none
  const { sessionId } = room

  if (!(await authorizedRunRoom(projectId, { teamId, userId, sessionId }))) return none
  const runs = await workflowRuns()
    .find({
      teamId,
      projectId,
      'definitionSnapshot.sessionId': sessionId,
      'definitionSnapshot.createdBy': userId,
      confirmationRequest: { $exists: true },
      $or: [
        { status: { $in: [...OPEN_RUN_STATUSES] } },
        { status: 'completed', endedAt: { $gt: new Date(now.getTime() - USED_SHOWN_MS) } },
      ],
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(KEPT)
    .toArray()
  const flows = await workflows()
    .find({ teamId, _id: { $in: runs.map((run) => run.workflowId) }, enabled: true })
    .project<{ _id: ObjectId; name: string }>({ name: 1 })
    .toArray()
  const names = new Map(flows.map((flow) => [flow._id.toHexString(), flow.name]))
  const live = runs.filter((run) => names.has(run.workflowId.toHexString()))
  const found = await Promise.all(
    live.map(async (run) => {
      const row = await followedRun(run, userId, now)

      if (!row) return null
      const source = await agentTriggers().findOne(
        { _id: new ObjectId(row.stage.triggerId), teamId, userId },
        { projection: { name: 1 } },
      )

      return {
        starting: row.starting,
        wait: {
          ...row.wait,
          workflowName: names.get(run.workflowId.toHexString())!,
          source: source?.name ?? null,
        },
      }
    }),
  )
  const rows = found.filter((row) => row !== null)
  const waits = rows.map((row) => row.wait)
  const order = (row: (typeof waits)[number]) =>
    `${row.status === 'used' ? 1 : 0}${row.deadline ?? '~'}`

  waits.sort((a, b) => order(a).localeCompare(order(b)))

  return {
    waits,
    // A step about to begin, or a run that has yet to reach its wait: the app keeps looking.
    upcoming:
      rows.some((row) => row.starting) ||
      live.some((run) =>
        run.definitionSnapshot.stages
          .slice(run.stageIndex + 1)
          .some((stage) => stage.kind === 'confirmation_wait'),
      ),
  }
}
