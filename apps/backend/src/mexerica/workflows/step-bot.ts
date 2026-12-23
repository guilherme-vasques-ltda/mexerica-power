// Workflows (MEP-1791): which conversation the current step of a run wakes. It is the workflow's own,
// unless a person handed that one step to another of their Bots.
import { agentConversations } from '@/lib/agent/db'

import type { StepBot } from './policy'
import type { WorkflowRun } from './store'

type StepRun = Pick<WorkflowRun, 'teamId' | 'definitionSnapshot' | 'stageIndex' | 'stepBots'>
type Room = { teamId: string; userId: string; sessionId: string }

export function handedBot(
  run: Pick<StepRun, 'definitionSnapshot' | 'stageIndex' | 'stepBots'>,
): StepBot | undefined {
  const key = run.definitionSnapshot.stages[run.stageIndex]?.key

  return run.stepBots?.find((row) => row.stageKey === key)
}

/** The conversation the current step wakes, and the person its Bot acts for there. */
export function stepRoom(run: StepRun): Room {
  const { createdBy, sessionId } = run.definitionSnapshot
  const handed = handedBot(run)

  return {
    teamId: run.teamId,
    userId: handed?.userId ?? createdBy,
    sessionId: handed?.sessionId ?? sessionId,
  }
}

/** A conversation of that project the person owns: the only kind they may put to work in it. */
export const ownInProject = (projectId: string, { teamId, userId, sessionId }: Room) =>
  agentConversations().findOne({ sessionId, teamId, userId, mexericaProjectId: projectId })
