import { ObjectId } from 'mongodb'

import { composioAuthConfigId } from '@/lib/composio'
import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'
import { composioUserId, UNVERIFIED_COMPOSIO_LOGIN } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'

import { withMemberRow } from './composio-connection-slots'
import {
  MAX_CONNECTIONS_PER_MEMBER,
  PERSONAL_ROWS,
  composioConnections,
  ready,
  validComposioAccountId,
} from './composio-connections'
import { pairMembership } from './composio-departure-marks'
import { canonicalPair } from './composio-id-case'
import { inUseCatalogRows } from './composio-google-live'
import { leavingAmong } from './composio-team-connections'
import {
  countedCatalogRows,
  migratedGoogleServices,
  migratedGoogleToolkits,
} from './composio-google-toolkits'
import { gmailInitialName } from './connection-name-sources'

import type { ComposioConnection } from './composio-connections'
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
): Promise<boolean> {
  const still = await personalCredentials().countDocuments(
    { _id: credential._id, composioAccountId: credential.composioAccountId },
    { session },
  )
  const moved = await composioConnections().countDocuments(
    { $or: [{ 'migratedFrom.id': credential._id }, { composioAccountId: row.composioAccountId }] },
    { session },
  )

  if (!still || moved) return false
  // No bot choice is copied: the catalog row starts closed for every bot, so it never runs
  // what the older rules (selection, provider, account) kept out; its owner opens it again.
  await composioConnections().insertOne(row, { session })

  return true
}

/**
 * Moves a member's Google Drive, Calendar and Gmail connections to the catalog for every
 * service whose switch is on, without connecting again: the catalog row names the same
 * account, so the older record stays for triggers and the profile. Each record moves once
 * (`migratedFrom` is unique), with its name and number, and only for a member who has had one
 * membership in the team: an older record names none, so it could belong to an earlier one.
 * A move never takes a member past the cap of catalog connections, counted under the same
 * lock as every other connection write: what does not fit stays on the older path.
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
  await ready()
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
      // A deletion asked for moves nothing, even when its first pass stopped before the mark.
      if (member?.removedAt || (await leavingAmong([owner.userId], session)).size) return
      const membership = await pairMembership(owner.teamId, owner.userId, session)

      if (membership.state !== 'active' || membership.entries !== 1) return
      let count = await composioConnections().countDocuments(
        { ...owner, ...countedCatalogRows(migratedGoogleToolkits(options.flags)) },
        { session },
      )

      for (const { credential, service, authConfigId, name } of prepared) {
        if (count >= MAX_CONNECTIONS_PER_MEMBER) {
          logEvent('warn', 'composio_google_migration.over_limit', { teamId })

          return
        }
        const row = migratedRow(
          credential,
          owner,
          service,
          authConfigId,
          membership.generation,
          name,
        )

        if (await insertOnce(session, row, credential)) count++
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

/** A member's catalog rows the screens show, after the lazy move: a moved row hides with its switch. */
export async function visibleCatalogRows(teamId: string, userId: string) {
  await migrateGooglePersonalQuietly(teamId, userId)
  const rows = await composioConnections()
    .find({ teamId, userId, ...PERSONAL_ROWS })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  return inUseCatalogRows(rows)
}
