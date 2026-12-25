import type { AgentConversation } from '../../api/agent-types'

/** Whether any listed row announced the lifecycle field (MEP-52: presence is the announcement). */
export function hasLifecycleField(rows: readonly AgentConversation[] | undefined): boolean {
  return Boolean(rows?.some((row) => row.lifecycle !== undefined))
}
