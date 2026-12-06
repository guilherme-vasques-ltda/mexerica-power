import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { composioAuthConfigId } from '@/lib/composio'
import { logEvent } from '@/lib/observability'

import { administratorNow, holdMemberRows, withTeamRow } from './composio-connection-slots'
import {
  MAX_CONNECTIONS_PER_TEAM,
  composioConnections,
  ready,
  validComposioAccountId,
} from './composio-connections'
import { membershipIn, normalizeId, teamMembers } from './composio-departure-marks'
import { bindingLets, liveBindingRows, teamBindings } from './composio-figma-live'
import { nameStates } from './composio-binding-rename'
import { followReconnects, forgetMigratedBinding, migrationActor } from './composio-figma-migrated'
import {
  TEAM_CATALOG_KINDS,
  TEAM_CATALOG_SERVICES,
  teamCatalogOn,
} from './composio-google-toolkits'
import { leavingAmong } from './composio-team-connections'
import { catalogConnectionKey } from './connection-policy'
import { connectionPolicyStoreIn, ensureConnectionPolicyIndexes } from './connection-policy-store'

import type { ComposioConnection } from './composio-connections'
import type { MovedBinding, TeamMembersDoc } from './composio-figma-live'
import type { CatalogMigrationFlags, TeamCatalogKind } from './composio-google-toolkits'
import type { BindingAccess } from '@/models/common'
import type { ClientSession } from 'mongodb'

type InheritedName = { name?: string; number?: number }

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** The name and number the binding had on the older screen, if any. */
async function inheritedName(
  kind: TeamCatalogKind,
  teamId: string,
  bindingId: string,
): Promise<InheritedName | undefined> {
  const state = await nameStates().findOne(
    { _id: `team:${normalizeId(teamId)}:shared:${kind}` },
    { projection: { entries: 1 } },
  )
  const entry = state?.entries.find((each) => each.id === bindingId)

  if (!entry || (entry.name === null && entry.number === null)) return undefined

  return {
    ...(entry.name === null ? {} : { name: entry.name }),
    ...(entry.number === null ? {} : { number: entry.number }),
  }
}

/** Who the binding lets today, as the catalog lists them: members now, no viewer, no one leaving. */
function listedFrom(access: BindingAccess | undefined, doc: TeamMembersDoc) {
  const list = access?.memberAllowList ?? []
  const candidates = list.includes('*')
    ? (doc?.members ?? [])
        .filter((each) => !each.deletedAt)
        .map((each) => each.userId.toHexString())
    : list

  return [...new Set(candidates.map(normalizeId))].filter((member) =>
    bindingLets(access, doc, member),
  )
}

/**
 * The listed members' live bots whose credential choice picked this binding (or every one) get
 * the same reach on the catalog: read only, as the older route. Writing takes their owner's choice.
 */
async function copyBotChoices(
  kind: TeamCatalogKind,
  team: string,
  binding: MovedBinding,
  row: ComposioConnection,
  session: ClientSession,
) {
  const listed = row.memberAllowList ?? []

  if (!listed.length) return
  const bots = await agentConversations()
    .find(
      {
        teamId: team,
        userId: { $in: listed },
        kind: { $ne: 'channel' },
        avatar: { $type: 'string' },
        archivedAt: { $exists: false },
        $or: [
          { [`credentialAccess.${TEAM_CATALOG_SERVICES[kind].picks}`]: binding.id.toHexString() },
          { 'credentialAccess.allCredentials': true },
        ],
      },
      { session, projection: { sessionId: 1 } },
    )
    .toArray()
  const store = connectionPolicyStoreIn(session)

  for (const bot of new Set(bots.map(({ sessionId }) => sessionId))) {
    await store.save(
      { teamId: team, botId: bot, connection: catalogConnectionKey(row._id) },
      { mode: 'selected', effects: ['read'] },
      0,
      migrationActor(kind),
    )
  }
}

/** What the catalog shows for the account: Figma's e-mail or handle, Trello's username. */
const bindingIdentity = (binding: MovedBinding) =>
  'username' in binding ? binding.username || null : (binding.email ?? (binding.handle || null))

/**
 * One binding becomes a team connection, in the team's transaction. The authorizer's role is
 * read here, after the locks: one demoted or leaving meanwhile leaves the row stopped, never open.
 */
async function moveOne(
  kind: TeamCatalogKind,
  team: string,
  bindingId: string,
  name: InheritedName | undefined,
  authConfigId: string,
  session: ClientSession,
) {
  const current = (await teamBindings(kind, team, session)).get(bindingId)

  if (!current || !validComposioAccountId(current.composioAccountId)) return false
  if (
    await composioConnections().countDocuments(
      {
        $or: [{ 'migratedFrom.id': current.id }, { composioAccountId: current.composioAccountId }],
      },
      { session },
    )
  ) {
    return false
  }
  const authorizer = normalizeId(current.authorizedBy)
  const admin = await administratorNow(team, authorizer, session)
  const doc = await teamMembers(team, session)
  const listed = listedFrom(current.access, doc)

  await holdMemberRows(listed, session)
  const leaving = await leavingAmong(listed, session)
  const members = listed.filter((member) => !leaving.has(member))
  const authorizerEntry = membershipIn(doc, authorizer)
  const stopped = !admin || authorizerEntry.state !== 'active'
  const now = new Date()
  const listedAs = Object.fromEntries(
    members.flatMap((member) => {
      const entry = membershipIn(doc, member)

      return entry.state === 'active' ? [[member, entry.generation]] : []
    }),
  )
  const row: ComposioConnection = {
    _id: new ObjectId(),
    teamId: team,
    space: 'team',
    toolkit: kind,
    serviceName: TEAM_CATALOG_SERVICES[kind].serviceName,
    composioUserId: current.composioUserId,
    composioAccountId: current.composioAccountId,
    authConfigId,
    ...(authorizerEntry.state === 'active' ? { membership: authorizerEntry.generation } : {}),
    migratedFrom: { kind, id: current.id },
    ...(name ? { migratedName: name } : {}),
    memberAllowList: Object.keys(listedAs),
    listedAs,
    listRevision: 0,
    authorizedBy: authorizer,
    identity: bindingIdentity(current),
    status: stopped ? 'needs_reconnect' : 'active',
    ...(stopped ? { orphanedAt: now } : {}),
    createdAt: current.createdAt,
    updatedAt: now,
  }

  await composioConnections().insertOne(row, { session })
  if (!stopped) await copyBotChoices(kind, team, current, row, session)

  return true
}

/**
 * Moves a team's Figma or Trello bindings to the catalog as team connections while its switch is on,
 * without connecting again: the same account, its name and number, the members the binding lets
 * today and the bots that picked it, read only. Each binding moves once (\`migratedFrom\` is
 * unique), all in one transaction under the team's lock, so a failure leaves nothing half-moved
 * and the next read starts over. Never past the team's cap.
 */
export async function migrateBindingTeam(
  kind: TeamCatalogKind,
  teamId: string,
  options: {
    flags?: CatalogMigrationFlags
    authConfigId?: typeof composioAuthConfigId
    afterMove?: () => Promise<void>
  } = {},
) {
  if (!teamCatalogOn(kind, options.flags)) return
  const team = normalizeId(teamId)
  const bindings = [...(await teamBindings(kind, team)).values()].filter((binding) =>
    validComposioAccountId(binding.composioAccountId),
  )
  const rows = await composioConnections()
    .find(
      { teamId: team, 'migratedFrom.kind': kind },
      { projection: { migratedFrom: 1, composioAccountId: 1 } },
    )
    .toArray()
  const moved = new Map(rows.map((row) => [row.migratedFrom!.id.toHexString(), row]))

  for (const row of rows) {
    if (!bindings.some((binding) => binding.id.equals(row.migratedFrom!.id))) {
      await forgetMigratedBinding(kind, team, row.migratedFrom!.id)
    }
  }
  const candidates = bindings.filter(
    (binding) =>
      moved.get(binding.id.toHexString())?.composioAccountId !== binding.composioAccountId,
  )

  if (!candidates.length) return
  await ready()
  await ensureConnectionPolicyIndexes()
  const authConfigId = await (options.authConfigId ?? composioAuthConfigId)(kind)
  const names = new Map(
    await Promise.all(
      candidates.map(
        async ({ id }) =>
          [id.toHexString(), await inheritedName(kind, team, id.toHexString())] as const,
      ),
    ),
  )

  try {
    await withTeamRow(team, async (session) => {
      const again = new Set(await followReconnects(kind, team, session))
      let count = await composioConnections().countDocuments(
        { teamId: team, space: 'team', orphanedAt: { $exists: false } },
        { session },
      )

      for (const binding of candidates) {
        const id = binding.id.toHexString()

        if (moved.has(id) && !again.has(id)) continue
        if (count >= MAX_CONNECTIONS_PER_TEAM) {
          logEvent('warn', `composio_${kind}_migration.over_limit`, { teamId: team })

          return
        }
        if (await moveOne(kind, team, id, names.get(id), authConfigId, session)) count++
        await options.afterMove?.()
      }
    })
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
  }
}

export const migrateFigmaTeam = (
  teamId: string,
  options: Parameters<typeof migrateBindingTeam>[2] = {},
) => migrateBindingTeam('figma', teamId, options)

/** The lazy move, on the screens that list team connections: a failure leaves the older path as it was. */
export async function migrateTeamBindingsQuietly(teamId: string) {
  for (const kind of TEAM_CATALOG_KINDS) {
    await migrateBindingTeam(kind, teamId).catch((error: unknown) => {
      logEvent('warn', `composio_${kind}_migration.failed`, {
        reason: error instanceof Error ? error.name : 'unknown',
      })
    })
  }
}

/** The team connections an administrator sees, after the lazy move: a moved row hides with its switch. */
export async function adminTeamRows(teamId: string) {
  await migrateTeamBindingsQuietly(teamId)

  return liveBindingRows(
    await composioConnections()
      .find({ teamId: normalizeId(teamId), space: 'team' })
      .sort({ createdAt: 1, _id: 1 })
      .toArray(),
  )
}
