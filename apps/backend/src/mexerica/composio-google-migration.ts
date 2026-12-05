import { ObjectId } from 'mongodb'

import { composioAuthConfigId } from '@/lib/composio'
import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'
import { composioUserId, UNVERIFIED_COMPOSIO_LOGIN } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'

import { catalogConnectionKey } from './composio-action-parts'
import { withMemberRow } from './composio-connection-slots'
import { composioConnections, ready, validComposioAccountId } from './composio-connections'
import { pairMembership } from './composio-departure-marks'
import { canonicalPair } from './composio-id-case'
import { googleToolkitOpen, migratedGoogleServices } from './composio-google-toolkits'
import { gmailInitialName } from './connection-name-sources'
import {
  closeConnectionPolicy,
  copyConnectionPolicies,
  ensureConnectionPolicyIndexes,
} from './connection-policy-store'

import type { ComposioConnection } from './composio-connections'
import type { ConnectionPolicyStore } from './connection-policy-store'
import type { GoogleCatalogFlags, GoogleCatalogService } from './composio-google-toolkits'
import type { PersonalCredential } from '@/models'
import type { ClientSession } from 'mongodb'

const SERVICE_NAMES: Record<GoogleCatalogService['toolkit'], string> = {
  googledrive: 'Google Drive',
  googlecalendar: 'Google Calendar',
  gmail: 'Gmail',
}

export const MIGRATION_ACTOR = 'google-catalog-migration'

type NameEntry = { id: string; name: string | null; number: number | null }

const nameStates = () =>
  db().collection<{ _id: string; entries: NameEntry[] }>('mexerica_connection_names')

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** The name and number the older record shows today, so the catalog row starts with them. */
async function inheritedName(credential: PersonalCredential) {
  const id = credential._id.toHexString()
  const state = await nameStates().findOne(
    { _id: `personal:${credential.userId}:${credential.provider}` },
    { projection: { entries: 1 } },
  )
  const entry = state?.entries.find((each) => each.id === id)

  if (entry && (entry.name !== null || entry.number !== null)) {
    return {
      ...(entry.name === null ? {} : { name: entry.name }),
      ...(entry.number === null ? {} : { number: entry.number }),
    }
  }
  if (credential.provider === 'gmail' && credential.mexericaGmailName) {
    return gmailInitialName(credential.mexericaGmailName)
  }
}

function migratedRow(
  credential: PersonalCredential & { teamId: string; composioAccountId: string },
  owner: { teamId: string; userId: string },
  service: GoogleCatalogService,
  authConfigId: string,
  membership: number,
  migratedName: ComposioConnection['migratedName'],
): ComposioConnection {
  const login = credential.login.trim()

  return {
    _id: new ObjectId(),
    teamId: owner.teamId,
    userId: owner.userId,
    space: 'personal',
    toolkit: service.toolkit,
    serviceName: SERVICE_NAMES[service.toolkit],
    // The account was opened under the older path's user id; Composio checks it on every call.
    composioUserId: composioUserId(credential.teamId, credential.userId),
    composioAccountId: credential.composioAccountId,
    authConfigId,
    membership,
    migratedFrom: { kind: 'personal', id: credential._id },
    ...(migratedName ? { migratedName } : {}),
    identity: login && login !== UNVERIFIED_COMPOSIO_LOGIN ? login : null,
    status: 'active',
    createdAt: credential.createdAt,
    updatedAt: new Date(),
  }
}

async function insertOnce(
  session: ClientSession,
  row: ComposioConnection,
  credential: PersonalCredential,
  policyTeamId: string,
) {
  const [still, moved] = await Promise.all([
    personalCredentials().countDocuments(
      { _id: credential._id, composioAccountId: credential.composioAccountId },
      { session },
    ),
    composioConnections().countDocuments(
      {
        $or: [{ 'migratedFrom.id': credential._id }, { composioAccountId: row.composioAccountId }],
      },
      { session },
    ),
  ])

  if (!still || moved) return
  await composioConnections().insertOne(row, { session })
  await copyConnectionPolicies(
    policyTeamId,
    `personal:${credential._id.toHexString()}`,
    catalogConnectionKey(row._id),
    MIGRATION_ACTOR,
    session,
  )
}

/**
 * Moves a member's Google Drive, Calendar and Gmail connections to the catalog for every
 * service whose switch is on, without connecting again: the catalog row names the same
 * account, so the older record stays for triggers and the profile. Each record moves once
 * (`migratedFrom` is unique), with its name, number and every bot's choice.
 */
export async function migrateGooglePersonal(
  teamId: string,
  userId: string,
  options: { flags?: GoogleCatalogFlags; authConfigId?: typeof composioAuthConfigId } = {},
): Promise<void> {
  const services = migratedGoogleServices(options.flags)
  const authConfig = options.authConfigId ?? composioAuthConfigId

  if (!services.length) return
  const credentials = (
    await personalCredentials()
      .find({
        userId,
        teamId,
        provider: { $in: services.map(({ provider }) => provider) },
        composioAccountId: { $exists: true },
      })
      .toArray()
  ).filter(
    (row): row is PersonalCredential & { teamId: string; composioAccountId: string } =>
      typeof row.teamId === 'string' && validComposioAccountId(row.composioAccountId),
  )

  if (!credentials.length) return
  const moved = new Set(
    (
      await composioConnections()
        .find(
          { 'migratedFrom.id': { $in: credentials.map(({ _id }) => _id) } },
          { projection: { migratedFrom: 1 } },
        )
        .toArray()
    ).map((row) => row.migratedFrom?.id.toHexString()),
  )
  const pending = credentials.filter(({ _id }) => !moved.has(_id.toHexString()))

  if (!pending.length) return
  await Promise.all([ready(), ensureConnectionPolicyIndexes()])
  const owner = await canonicalPair(teamId, userId)
  const prepared = await Promise.all(
    pending.map(async (credential) => {
      const service = services.find(({ provider }) => provider === credential.provider)!

      return {
        credential,
        service,
        authConfigId: await authConfig(service.toolkit),
        name: await inheritedName(credential),
      }
    }),
  )

  try {
    await withMemberRow(owner.userId, async (session, member) => {
      if (member?.removedAt) return
      const membership = await pairMembership(owner.teamId, owner.userId, session)

      if (membership.state !== 'active') return
      for (const { credential, service, authConfigId, name } of prepared) {
        await insertOnce(
          session,
          migratedRow(credential, owner, service, authConfigId, membership.generation, name),
          credential,
          teamId,
        )
      }
    })
  } catch (error) {
    // Another request moved the same record first.
    if (!isDuplicateKey(error)) throw error
  }
}

/** The lazy move, on the screens that list connections: a failure leaves the older path as it was. */
export const migrateGooglePersonalQuietly = (teamId: string, userId: string) =>
  migrateGooglePersonal(teamId, userId).catch((error: unknown) => {
    logEvent('warn', 'composio_google_migration.failed', {
      teamId,
      reason: error instanceof Error ? error.name : 'unknown',
    })
  })

/** The catalog row moved from an older personal record, if any. */
export const migratedFromPersonal = (id: ObjectId) =>
  composioConnections().findOne({ 'migratedFrom.id': id })

/** Deleting the older record through the older routes takes its catalog row with it. */
export async function forgetMigratedConnection(credential: {
  _id: ObjectId
  composioAccountId?: string
}) {
  if (!credential.composioAccountId) return
  await composioConnections().deleteOne({
    'migratedFrom.id': credential._id,
    composioAccountId: credential.composioAccountId,
  })
}

/**
 * Closing an older personal choice from an app one version behind closes the catalog row it
 * moved to, so a bot never keeps through the catalog what its owner just closed.
 */
export async function closeMigratedChoice(
  pair: { teamId: string; botId: string; connection: string },
  actor: string,
) {
  const id = /^personal:([0-9a-f]{24})$/u.exec(pair.connection)?.[1]

  if (!id) return
  const row = await migratedFromPersonal(ObjectId.createFromHexString(id))

  if (!row) return
  await closeConnectionPolicy({ ...pair, connection: catalogConnectionKey(row._id) }, actor)
}

/** A store whose closed choice of an older personal record also closes its catalog row's. */
export const closingMigratedStore = (inner: ConnectionPolicyStore): ConnectionPolicyStore => ({
  read: (pair) => inner.read(pair),
  async save(pair, policy, expectedRevision, actor) {
    const saved = await inner.save(pair, policy, expectedRevision, actor)

    if (saved?.mode === 'none') await closeMigratedChoice(pair, actor)

    return saved
  },
})

/** A member's catalog rows the screens show, after the lazy move: a moved row hides with its switch. */
export async function visibleCatalogRows(teamId: string, userId: string) {
  await migrateGooglePersonalQuietly(teamId, userId)
  const rows = await composioConnections()
    .find({ teamId, userId })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  return rows.filter((row) => googleToolkitOpen(row.toolkit))
}
