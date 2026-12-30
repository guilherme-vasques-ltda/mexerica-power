// What Workflows (MEP-1389) keep, for the registry: definitions and the runs started from them.
import { workflowRuns, workflows } from '../workflows/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const WORKFLOWS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_workflows',
    holds: "Each team's workflow definitions: stages, limits and their configuration",
    exported: false,
    why: "Workflows refer to this server's projects and conversations",
    eraseTeam: (teamId) => workflows().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => workflows().deleteMany({ createdBy: userId }),
  },
  {
    collection: 'mexerica_workflow_runs',
    holds: 'The runs of each workflow: stage progress, history, output and tokens',
    exported: false,
    why: "Runs refer to this server's projects and conversations",
    eraseTeam: (teamId) => workflowRuns().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: async (userId) => {
      await workflowRuns().deleteMany({ startedBy: userId })
      await workflowRuns().updateMany(
        { 'retryContext.userId': userId },
        { $unset: { retryContext: '' } },
      )
      await workflowRuns().updateMany(
        { 'retryContext.readers': userId },
        { $pull: { 'retryContext.readers': userId } },
      )
      // Someone else's run keeps that the step was handed over, and nothing of the person's Bot.
      await workflowRuns().updateMany(
        { 'stepBots.userId': userId },
        { $set: { 'stepBots.$[row].userId': '', 'stepBots.$[row].sessionId': '' } },
        { arrayFilters: [{ 'row.userId': userId }] },
      )
    },
    expiresWithin: '30 days after the run ends',
  },
]
