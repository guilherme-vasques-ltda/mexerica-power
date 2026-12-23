import { listRuntimeInstances } from '@/lib/claude-code-preview/runtime-catalog'

import { findBerga } from '../berga/identity'

import type { Scope } from '../berga/proposal-store'

const live = { findBerga, listRuntimeInstances }

/**
 * Whether a recording this person summarizes may be read by the Claude of someone else's computer:
 * the one their Berga runs on. Only their own team's list is read, and no name leaves the server.
 */
export async function summaryOnSharedComputer(
  { teamId, userId }: Scope,
  deps: {
    findBerga: (scope: Scope) => Promise<{ runtimeId?: string } | null>
    listRuntimeInstances: typeof listRuntimeInstances
  } = live,
): Promise<boolean> {
  const id = (await deps.findBerga({ teamId, userId }))?.runtimeId

  if (!id) return false
  const found = (await deps.listRuntimeInstances(teamId, userId)).find((entry) => entry.id === id)

  return (
    found?.provider === 'claude-code' &&
    found.local !== undefined &&
    found.local.ownerUserId !== userId
  )
}
