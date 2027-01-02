// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PlanningPreference } from '../../../../../packages/skyberga/src/planning-ai.ts'

type Placement = {
  service: string
  model: string
  effort: string
}

type Approval = Placement & { medianModelMs: number }

type Connection = Placement & {
  teamId: string
  ownerId: string
  runtimeId: string
  connectionId: string
  available: boolean
  charge: 'included' | 'metered'
  allowedForSkyberga: boolean
}

const samePlacement = (a: Placement, b: Placement) =>
  a.service === b.service && a.model === b.model && a.effort === b.effort

type Owner = { teamId: string; userId: string }

export function choosePlanningAi(
  preference: PlanningPreference,
  owner: Owner,
  connected: readonly Connection[],
  approved: readonly Approval[],
): Connection | undefined {
  if (preference !== 'fast') return
  const eligible = connected.filter(
    (connection) =>
      connection.ownerId === owner.userId &&
      connection.teamId === owner.teamId &&
      connection.available &&
      (connection.charge === 'included' || connection.allowedForSkyberga),
  )

  for (const candidate of approved.toSorted((a, b) => a.medianModelMs - b.medianModelMs)) {
    const found = eligible.find((connection) => samePlacement(connection, candidate))

    if (found) return found
  }
}

export function stillAllowed(
  owner: Owner,
  pinned: Connection,
  connected: readonly Connection[],
  approved: readonly Approval[],
): boolean {
  const sameAccount = connected.filter(
    (c) =>
      c.runtimeId === pinned.runtimeId &&
      c.connectionId === pinned.connectionId &&
      c.charge === pinned.charge &&
      samePlacement(c, pinned),
  )

  return choosePlanningAi('fast', owner, sameAccount, approved) !== undefined
}
