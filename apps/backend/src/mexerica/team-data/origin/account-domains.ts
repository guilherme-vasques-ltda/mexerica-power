// The account domains (MEP-183): the person's sign-ins, personal rows and vault, by exact
// filters. A row about someone else, or a team's, is never matched by the person's id alone.
import { ObjectId } from 'mongodb'

import { cliTokens } from '@/lib/identity/cli-tokens'
import { users } from '@/lib/identity/shared'
import { closeSessionTunnels } from '@/mexerica/session-tunnels'
import { normalizeInviteeEmail } from '@/lib/team-invitations'
import { teamInvitations } from '@/models'

import { ANONYMIZED_AT } from '../../removed-person'

import { collection, stepsDomain } from './steps'

import type { Step } from './steps'
import type { Manifest, Target } from './types'

const byUser = (target: Target, ...names: string[]): Step[] =>
  names.map((name) => ({ collection: name, filter: { userId: target.id } }))

/** The account's address; none once it was anonymized (MEP-1272), when it names no one. */
async function email(target: Target) {
  const row = await users().findOne(
    { _id: target.oid },
    { projection: { email: 1, [ANONYMIZED_AT]: 1 } },
  )

  return row && !(ANONYMIZED_AT in row) ? row.email : undefined
}

/**
 * Invitations sent to the account's own address. One the person sent to someone else is not
 * theirs, and no other field is read as their address. Once the account is gone, the ones
 * found while it was still there are checked by id.
 */
async function invitations(target: Target, manifest?: Manifest): Promise<Step[]> {
  const address = await email(target)

  if (address)
    return [
      { collection: 'team_invitations', filter: { inviteeEmail: normalizeInviteeEmail(address) } },
    ]
  // Anonymizing erased the invitations to the address first: only the ones found before remain.
  if (!manifest && !(await anonymized(target)))
    throw new Error('The account is gone before its invitations were found')
  const found = (manifest?.refs?.invitations ?? []).map((ref) => new ObjectId(ref.id))

  return [{ collection: 'team_invitations', filter: { _id: { $in: found } } }]
}

const anonymized = async (target: Target) =>
  Boolean(await users().countDocuments({ _id: target.oid, [ANONYMIZED_AT]: { $exists: true } }))

async function identityRefs(target: Target) {
  const address = await email(target)
  const rows = address
    ? await teamInvitations()
        .find({ inviteeEmail: normalizeInviteeEmail(address) }, { projection: { _id: 1 } })
        .toArray()
    : []
  const sessions = await collection('user_sessions')
    .find({ userId: target.id }, { projection: { _id: 1 } })
    .toArray()

  return {
    invitations: rows.map((row) => ({ id: row._id.toHexString() })),
    sessions: sessions.map((row) => ({ id: String(row._id) })),
  }
}

/** The avatars of the person's CLI tokens are stored under each token's id. */
async function tokenAvatars(target: Target): Promise<Step> {
  const tokens = await cliTokens()
    .find({ userId: target.id }, { projection: { _id: 1 } })
    .toArray()

  return {
    collection: 'user_avatars',
    filter: { userId: { $in: [target.oid, ...tokens.map((token) => token._id)] } },
  }
}

/** Sign-ins first: the account is disabled, its sessions and tokens end, then the rest goes. */
export const accountIdentity = stepsDomain(
  'account-identity',
  'account',
  [
    'user_sessions',
    'cli_tokens',
    'user_avatars',
    'mfa_challenges',
    'mcp_oauth_auth_codes',
    'mcp_oauth_connections',
    'mcp_oauth_refresh_tokens',
    'native_auth_sessions',
    'device_logins',
    'team_invitations',
    'user_team_sidebar_favorites',
    'team_home_layouts',
  ],
  async (target, manifest) => [
    await tokenAvatars(target),
    ...byUser(target, 'user_sessions', 'cli_tokens'),
    ...byUser(
      target,
      'mfa_challenges',
      'mcp_oauth_auth_codes',
      'mcp_oauth_connections',
      'mcp_oauth_refresh_tokens',
      'native_auth_sessions',
    ),
    { collection: 'device_logins', filter: { 'approval.userId': target.id } },
    ...(await invitations(target, manifest)),
    // The team default layout has `userId: null` and stays.
    ...byUser(target, 'user_team_sidebar_favorites', 'team_home_layouts'),
  ],
  {
    refs: identityRefs,
    // A disabled account cannot sign in again, and no session or token issued before now is
    // accepted (auth.ts refuses `deletedAt` and `sessionsInvalidBefore`). The session rows go now,
    // with the lease: an open runtime tunnel rechecks only its row. Token rows go in erase.
    block: async (target, _manifest, session) => {
      await collection('user_sessions').deleteMany({ userId: target.id }, { session })
      await users().updateOne(
        { _id: target.oid, deletedAt: { $exists: false } },
        {
          $set: {
            deletedAt: target.now,
            sessionsInvalidBefore: Math.floor(target.now.getTime() / 1000),
          },
        },
        { session },
      )
    },
    // The runtime tunnels those sessions opened close on every replica; a missed message is
    // caught by the tunnel's own recheck of its session.
    effects: (target, manifest) => {
      const ids = (manifest.refs?.sessions ?? []).map((ref) => ref.id!)

      return ids.length
        ? [
            {
              key: `tunnels:${target.id}`,
              run: async () => {
                await closeSessionTunnels(target.id, ids)

                return true
              },
            },
          ]
        : []
    },
  },
)

/** Personal instructions and memories, the person's phones and their Live Activity tokens. */
export const accountPersonal = stepsDomain(
  'account-personal',
  'account',
  [
    'agent_instructions',
    'agent_memories',
    'push_devices',
    'push_live_activity_sessions',
    'computer_alert_subscriptions',
  ],
  (target) => [
    { collection: 'agent_instructions', filter: { scope: 'personal', userId: target.id } },
    { collection: 'agent_memories', filter: { scope: 'personal', ownerUserId: target.id } },
    ...byUser(target, 'push_devices', 'computer_alert_subscriptions'),
    {
      collection: 'push_live_activity_sessions',
      filter: { 'tokens.userId': target.id },
      pull: { tokens: { userId: target.id } },
    },
  ],
)

const LOCKED_UNTIL = new Date('9999-01-01T00:00:00Z')

/** The vault: locked against new writes, then its items, its devices, and the lock last. */
export const accountVault = stepsDomain(
  'account-vault',
  'account',
  ['vault_items', 'vault_devices', 'vault_locks'],
  (target) => [
    ...byUser(target, 'vault_items', 'vault_devices'),
    { collection: 'vault_locks', filter: { _id: target.id } },
  ],
  {
    block: async (target, _manifest, session) => {
      // A held lock makes every vault write refuse (vault.ts `exclusive`).
      await collection('vault_locks').updateOne(
        { _id: target.id as never },
        { $set: { token: `erasure:${target.jobId}`, until: LOCKED_UNTIL } },
        { upsert: true, session },
      )
    },
  },
)
