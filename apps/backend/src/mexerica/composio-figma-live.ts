import { ObjectId } from 'mongodb'

import { canUseAllowList, isPrivateAccess } from '@/lib/byos/access'
import { teamByosBindings } from '@/models/team'

import { normalizeId, teamMembers } from './composio-departure-marks'
import { TEAM_CATALOG_SERVICES, isTeamCatalogKind, teamCatalogOn } from './composio-google-toolkits'

import type { ComposioConnection } from './composio-connections'
import type { TeamCatalogKind } from './composio-google-toolkits'
import type {
  FigmaIntegrationBinding,
  TrelloIntegrationBinding,
} from '@/models/bindings-integrations'
import type { BindingAccess } from '@/models/common'
import type { ClientSession } from 'mongodb'

type MigratedFields = Pick<ComposioConnection, 'migratedFrom' | 'composioAccountId'> & {
  teamId: string
}
export type MovedBinding = FigmaIntegrationBinding | TrelloIntegrationBinding
export type TeamMembersDoc = Awaited<ReturnType<typeof teamMembers>>

export const isMigratedFigma = (row: Pick<ComposioConnection, 'migratedFrom'>) =>
  row.migratedFrom?.kind === 'figma'

/** The team binding kind a moved row came from (Figma, Trello), or none. */
export const movedBindingKind = (row: Pick<ComposioConnection, 'migratedFrom'>) => {
  const kind = row.migratedFrom?.kind

  return isTeamCatalogKind(kind) ? kind : undefined
}

export const isMovedBinding = (row: Pick<ComposioConnection, 'migratedFrom'>) =>
  movedBindingKind(row) !== undefined

/** A moved binding row while its switch is off: out of reach, never removed. */
export const movedBindingHidden = (row: Pick<ComposioConnection, 'migratedFrom'>) => {
  const kind = movedBindingKind(row)

  return kind !== undefined && !teamCatalogOn(kind)
}

/** The team's bindings of one kind, keyed by id. */
export async function teamBindings(kind: TeamCatalogKind, teamId: string, session?: ClientSession) {
  const team = normalizeId(teamId)
  const field = TEAM_CATALOG_SERVICES[kind].bindings

  if (!ObjectId.isValid(team)) return new Map<string, MovedBinding>()
  const doc = await teamByosBindings().findOne(
    { _id: new ObjectId(team) },
    { projection: { [field]: 1 }, ...(session ? { session } : {}) },
  )
  const bindings: MovedBinding[] = doc?.[field] ?? []

  return new Map(bindings.map((binding) => [binding.id.toHexString(), binding]))
}

/**
 * Whether the older binding lets this member's bot reach it, as its own route decides for a
 * conversation token: a member now, on its list, and a viewer only on a private one.
 */
export function bindingLets(
  access: BindingAccess | undefined,
  doc: TeamMembersDoc,
  member: string,
) {
  const user = normalizeId(member)
  const mine = doc?.deletedAt
    ? undefined
    : doc?.members.find((each) => each.userId.toHexString() === user && !each.deletedAt)

  if (!mine || (mine.role === 'VIEWER' && !isPrivateAccess(access))) return false

  return canUseAllowList(access?.memberAllowList ?? [], user)
}

/**
 * A moved binding row (Figma, Trello) runs only while its switch is on and its binding still
 * names the same account and, for a bot's owner, still lets them: what the older screen takes
 * away is out of the catalog at once. Read fresh on every call.
 */
export async function liveBindingRows<T extends MigratedFields>(rows: T[], member?: string) {
  const moved = rows.filter((row) => {
    const kind = movedBindingKind(row)

    return kind !== undefined && teamCatalogOn(kind)
  })

  if (!rows.some(isMovedBinding)) return rows
  const key = (row: T) => `${normalizeId(row.teamId)}:${movedBindingKind(row)}`
  const bindings = new Map(
    await Promise.all(
      [...new Map(moved.map((row) => [key(row), row])).values()].map(
        async (row) => [key(row), await teamBindings(movedBindingKind(row)!, row.teamId)] as const,
      ),
    ),
  )
  const teams = [...new Set(moved.map((row) => normalizeId(row.teamId)))]
  const docs = new Map(
    member
      ? await Promise.all(teams.map(async (team) => [team, await teamMembers(team)] as const))
      : [],
  )

  return rows.filter((row) => {
    if (!isMovedBinding(row)) return true
    const binding = bindings.get(key(row))?.get(row.migratedFrom!.id.toHexString())

    if (!binding || binding.composioAccountId !== row.composioAccountId) return false

    return !member || bindingLets(binding.access, docs.get(normalizeId(row.teamId)) ?? null, member)
  })
}

/** A stopped row's account stays while a binding of its kind still uses it: the older route goes on. */
export async function notHeldByBinding<
  T extends Pick<ComposioConnection, 'migratedFrom' | 'composioAccountId'>,
>(teamId: string, rows: T[], session: ClientSession) {
  const kinds = [...new Set(rows.map(movedBindingKind).filter((kind) => kind !== undefined))]

  if (!kinds.length) return rows
  const held = new Set<string>()

  for (const kind of kinds) {
    for (const binding of (await teamBindings(kind, teamId, session)).values())
      held.add(binding.composioAccountId)
  }

  return rows.filter((row) => !held.has(row.composioAccountId))
}
