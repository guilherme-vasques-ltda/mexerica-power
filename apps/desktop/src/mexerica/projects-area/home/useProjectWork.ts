import { useAgentSessions } from '../../../components/sidebar/agentSessions'
import { useAgentRuntimeStates } from '../../../lib/agentRuntimeStates'

import { projectWork } from './projectWork'

import type { AreaTask } from '../model'

/** A project's Trabalhos as a tree, kept up with what each one is doing. */
export function useProjectWork(teamId: string, tasks: readonly AreaTask[]) {
  const conversations = useAgentSessions(teamId).data ?? []

  return projectWork(tasks, conversations, useAgentRuntimeStates())
}
