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
  connectionVersion: string
  available: boolean
  charge: 'included' | 'metered'
  allowedForSkyberga: boolean
}

const samePlacement = (a: Placement, b: Placement) =>
  a.service === b.service && a.model === b.model && a.effort === b.effort

type Owner = { teamId: string; userId: string }
type Account = Pick<Connection, 'service' | 'connectionId' | 'connectionVersion' | 'charge'>

const sameAccountAs = (a: Account, b: Account) =>
  a.service === b.service &&
  a.connectionId === b.connectionId &&
  a.connectionVersion === b.connectionVersion &&
  a.charge === b.charge

export function choosePlanningAi(
  preference: PlanningPreference,
  owner: Owner,
  agentAccount: Account | undefined,
  connected: readonly Connection[],
  approved: readonly Approval[],
): Connection | undefined {
  if (preference !== 'fast') return
  const eligible = connected.filter(
    (connection) =>
      connection.ownerId === owner.userId &&
      connection.teamId === owner.teamId &&
      connection.available &&
      (connection.allowedForSkyberga ||
        (connection.charge === 'included' &&
          agentAccount &&
          sameAccountAs(connection, agentAccount))),
  )
  const bySpeed = approved.toSorted((a, b) => a.medianModelMs - b.medianModelMs)

  for (const charge of ['included', 'metered'] as const) {
    for (const candidate of bySpeed) {
      const found = eligible.find(
        (connection) => connection.charge === charge && samePlacement(connection, candidate),
      )

      if (found) return found
    }
  }
}

export function stillAllowed(
  preference: PlanningPreference,
  owner: Owner,
  agentAccount: Account | undefined,
  pinned: Connection,
  connected: readonly Connection[],
  approved: readonly Approval[],
): boolean {
  const sameAccount = connected.filter(
    (c) => c.runtimeId === pinned.runtimeId && sameAccountAs(c, pinned) && samePlacement(c, pinned),
  )

  return choosePlanningAi(preference, owner, agentAccount, sameAccount, approved) !== undefined
}
