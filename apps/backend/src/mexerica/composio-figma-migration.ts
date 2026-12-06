import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { canEditAccess } from '@/lib/byos/access'
import { composioAuthConfigId } from '@/lib/composio'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { teamByosBindings } from '@/models'

import { administratorNow, holdMemberRows, withTeamRow } from './composio-connection-slots'
import {
  COMPOSIO_NAME_PREFIX,
  MAX_CONNECTIONS_PER_TEAM,
  composioConnections,
  ready,
  validComposioAccountId,
} from './composio-connections'
import { membershipIn, normalizeId, teamMembers } from './composio-departure-marks'
import { bindingLets, figmaBindings, liveFigmaRows } from './composio-figma-live'
import {
  FIGMA_MIGRATION_ACTOR,
  followReconnects,
  forgetMigratedFigma,
  nameStates,
} from './composio-figma-migrated'
import { figmaCatalogOn } from './composio-google-toolkits'
import { queueRevocation } from './composio-revocation-queue'
import { composioTeamNameSource, leavingAmong } from './composio-team-connections'
import { catalogConnectionKey } from './connection-policy'
import {
  closeConnectionPolicies,
  connectionPolicyStoreIn,
  ensureConnectionPolicyIndexes,
} from './connection-policy-store'
import { connectionNames } from './connection-names'
import { pullNames } from './team-data/sign-in-erasure'

import type { ComposioConnection } from './composio-connections'
import type { TeamMembersDoc } from './composio-figma-live'
import type { CatalogMigrationFlags } from './composio-google-toolkits'
import type { ConnectionRename } from './connection-names'
import type { BindingAccess, FigmaIntegrationBinding } from '@/models'
import type { ClientSession } from 'mongodb'

type InheritedName = { name?: string; number?: number }

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** The name and number the binding had on the older screen, if any. */
async function inheritedName(
  teamId: string,
  bindingId: string,
): Promise<InheritedName | undefined> {
  const state = await nameStates().findOne(
    { _id: `team:${normalizeId(teamId)}:shared:figma` },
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
  team: string,
  binding: FigmaIntegrationBinding,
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
          { 'credentialAccess.figmaIntegrationIds': binding.id.toHexString() },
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
      FIGMA_MIGRATION_ACTOR,
    )
  }
}

/**
 * One binding becomes a team connection, in the team's transaction. The authorizer's role is
 * read here, after the locks: one demoted or leaving meanwhile leaves the row stopped, never open.
 */
async function moveOne(
  team: string,
  bindingId: string,
  name: InheritedName | undefined,
  authConfigId: string,
  session: ClientSession,
) {
  const current = (await figmaBindings(team, session)).get(bindingId)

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
    toolkit: 'figma',
    serviceName: 'Figma',
    composioUserId: current.composioUserId,
    composioAccountId: current.composioAccountId,
    authConfigId,
    ...(authorizerEntry.state === 'active' ? { membership: authorizerEntry.generation } : {}),
    migratedFrom: { kind: 'figma', id: current.id },
    ...(name ? { migratedName: name } : {}),
    memberAllowList: Object.keys(listedAs),
    listedAs,
    listRevision: 0,
    authorizedBy: authorizer,
    identity: current.email ?? (current.handle || null),
    status: stopped ? 'needs_reconnect' : 'active',
    ...(stopped ? { orphanedAt: now } : {}),
    createdAt: current.createdAt,
    updatedAt: now,
  }

  await composioConnections().insertOne(row, { session })
  if (!stopped) await copyBotChoices(team, current, row, session)

  return true
}

/**
 * Moves a team's Figma bindings to the catalog as team connections while the switch is on,
 * without connecting again: the same account, its name and number, the members the binding lets
 * today and the bots that picked it, read only. Each binding moves once (\`migratedFrom\` is
 * unique), all in one transaction under the team's lock, so a failure leaves nothing half-moved
 * and the next read starts over. Never past the team's cap.
 */
export async function migrateFigmaTeam(
  teamId: string,
  options: {
    flags?: CatalogMigrationFlags
    authConfigId?: typeof composioAuthConfigId
    afterMove?: () => Promise<void>
  } = {},
) {
  if (!figmaCatalogOn(options.flags)) return
  const team = normalizeId(teamId)
  const bindings = [...(await figmaBindings(team)).values()].filter((binding) =>
    validComposioAccountId(binding.composioAccountId),
  )
  const rows = await composioConnections()
    .find(
      { teamId: team, 'migratedFrom.kind': 'figma' },
      { projection: { migratedFrom: 1, composioAccountId: 1 } },
    )
    .toArray()
  const moved = new Map(rows.map((row) => [row.migratedFrom!.id.toHexString(), row]))

  for (const row of rows) {
    if (!bindings.some((binding) => binding.id.equals(row.migratedFrom!.id))) {
      await forgetMigratedFigma(team, row.migratedFrom!.id)
    }
  }
  const candidates = bindings.filter(
    (binding) =>
      moved.get(binding.id.toHexString())?.composioAccountId !== binding.composioAccountId,
  )

  if (!candidates.length) return
  await ready()
  await ensureConnectionPolicyIndexes()
  const authConfigId = await (options.authConfigId ?? composioAuthConfigId)('figma')
  const names = new Map(
    await Promise.all(
      candidates.map(
        async ({ id }) => [id.toHexString(), await inheritedName(team, id.toHexString())] as const,
      ),
    ),
  )

  try {
    await withTeamRow(team, async (session) => {
      const again = new Set(await followReconnects(team, session))
      let count = await composioConnections().countDocuments(
        { teamId: team, space: 'team', orphanedAt: { $exists: false } },
        { session },
      )

      for (const binding of candidates) {
        const id = binding.id.toHexString()

        if (moved.has(id) && !again.has(id)) continue
        if (count >= MAX_CONNECTIONS_PER_TEAM) {
          logEvent('warn', 'composio_figma_migration.over_limit', { teamId: team })

          return
        }
        if (await moveOne(team, id, names.get(id), authConfigId, session)) count++
        await options.afterMove?.()
      }
    })
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
  }
}

/** The lazy move, on the screens that list team connections: a failure leaves the older path as it was. */
export const migrateFigmaTeamQuietly = (teamId: string) =>
  migrateFigmaTeam(teamId).catch((error: unknown) => {
    logEvent('warn', 'composio_figma_migration.failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    })
  })

/** The team connections an administrator sees, after the lazy move: a moved Figma row hides with its switch. */
export async function adminTeamRows(teamId: string) {
  await migrateFigmaTeamQuietly(teamId)

  return liveFigmaRows(
    await composioConnections()
      .find({ teamId: normalizeId(teamId), space: 'team' })
      .sort({ createdAt: 1, _id: 1 })
      .toArray(),
  )
}
