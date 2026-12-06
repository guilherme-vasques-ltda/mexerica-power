import { ObjectId } from 'mongodb'

import { canUseAllowList, isPrivateAccess } from '@/lib/byos/access'
import { teamByosBindings } from '@/models/team'

import { normalizeId, teamMembers } from './composio-departure-marks'
import { figmaCatalogOn } from './composio-google-toolkits'

import type { ComposioConnection } from './composio-connections'
import type { FigmaIntegrationBinding } from '@/models/bindings-integrations'
import type { BindingAccess } from '@/models/common'
import type { ClientSession } from 'mongodb'

type MigratedFields = Pick<ComposioConnection, 'migratedFrom' | 'composioAccountId'> & {
  teamId: string
}
export type TeamMembersDoc = Awaited<ReturnType<typeof teamMembers>>

export const isMigratedFigma = (row: Pick<ComposioConnection, 'migratedFrom'>) =>
  row.migratedFrom?.kind === 'figma'

/** A moved Figma row while its switch is off: out of reach, never removed. */
export const figmaHidden = (row: Pick<ComposioConnection, 'migratedFrom'>) =>
  isMigratedFigma(row) && !figmaCatalogOn()

/** The team's Figma bindings, keyed by id. */
export async function figmaBindings(teamId: string, session?: ClientSession) {
  const team = normalizeId(teamId)

  if (!ObjectId.isValid(team)) return new Map<string, FigmaIntegrationBinding>()
  const doc = await teamByosBindings().findOne(
    { _id: new ObjectId(team) },
    { projection: { figmaIntegrations: 1 }, ...(session ? { session } : {}) },
  )

  return new Map(
    (doc?.figmaIntegrations ?? []).map((binding) => [binding.id.toHexString(), binding]),
  )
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
 * A moved Figma row runs only while its switch is on and its binding still names the same
 * account and, for a bot's owner, still lets them: what the older screen takes away is out of
 * the catalog at once. Read fresh on every call.
 */
export async function liveFigmaRows<T extends MigratedFields>(rows: T[], member?: string) {
  const moved = rows.filter(isMigratedFigma)

  if (!moved.length) return rows
  if (!figmaCatalogOn()) return rows.filter((row) => !isMigratedFigma(row))
  const teams = [...new Set(moved.map((row) => normalizeId(row.teamId)))]
  const bindings = new Map(
    await Promise.all(teams.map(async (team) => [team, await figmaBindings(team)] as const)),
  )
  const docs = new Map(
    member
      ? await Promise.all(teams.map(async (team) => [team, await teamMembers(team)] as const))
      : [],
  )

  return rows.filter((row) => {
    if (!isMigratedFigma(row)) return true
    const team = normalizeId(row.teamId)
    const binding = bindings.get(team)?.get(row.migratedFrom!.id.toHexString())

    if (!binding || binding.composioAccountId !== row.composioAccountId) return false

    return !member || bindingLets(binding.access, docs.get(team) ?? null, member)
  })
}

/** A stopped row's account stays while a Figma binding still uses it: the older route goes on. */
export async function notHeldByFigma<
  T extends Pick<ComposioConnection, 'migratedFrom' | 'composioAccountId'>,
>(teamId: string, rows: T[], session: ClientSession) {
  if (!rows.some(isMigratedFigma)) return rows
  const held = new Set(
    [...(await figmaBindings(teamId, session)).values()].map((each) => each.composioAccountId),
  )

  return rows.filter((row) => !held.has(row.composioAccountId))
}
