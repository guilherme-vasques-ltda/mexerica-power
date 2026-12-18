// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { MongoServerError } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { encryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { GOOGLE_PROVIDERS } from '@/lib/personal-credentials/google'
import { revokeQuietly } from '@/lib/personal-credentials/revoke'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'
import { directGoogleOAuthEnabled, requireDirectGoogleOAuth } from '@/mexerica/google-direct-oauth'
import { revokeOrQueueGoogleGrant } from '@/mexerica/google-direct-revocations'
import { personalCredentials, teamByosBindings } from '@/models'

import type { TeamAuthVariables } from '@/middleware/auth'

// The team's own Google OAuth client, which its members' Gmail and Google
// Drive Personal Credentials connect and refresh through. Members can see
// whether one is set; only admins change it, and the secret is never returned.
// Refresh tokens belong to the client that issued them, so members' grants
// end with the client: revoked at Google first, then forgotten here, so no
// stored token outlives the client it could never be refreshed through.
async function clearTeamGrants(teamId: string): Promise<void> {
  const docs = await personalCredentials()
    .find({ teamId, provider: { $in: [...GOOGLE_PROVIDERS] } })
    .toArray()
  const revoked = new Set<string>()

  // One Google revoke ends that Google account's whole grant to the client,
  // covering every provider, so each of a member's Google accounts is revoked
  // once. A member can connect several accounts, and each has its own grant. A
  // Composio connection is one account per provider: each is deleted, pausing its Triggers.
  for (const doc of docs) {
    if (doc.composioAccountId) {
      await revokeQuietly(doc)
      continue
    }
    const account = `${doc.userId}:${doc.providerUserId}`

    if (revoked.has(account)) continue
    revoked.add(account)
    await revokeOrQueueGoogleGrant(doc)
  }
  // A grant Google did not confirm is queued for retry above, so no token that
  // can no longer be refreshed stays here, and none is forgotten unrevoked.
  await personalCredentials().deleteMany({ teamId, provider: { $in: [...GOOGLE_PROVIDERS] } })
}

// Each change applies only over the client it read, so two admins changing it
// at once cannot leave a client whose grants the other one never ended.
const unchanged = (clientId: string | undefined) =>
  clientId ? { 'googleOAuthClient.clientId': clientId } : { googleOAuthClient: { $exists: false } }

const clientChanged = () =>
  new AppError(
    409,
    'google_oauth_client_changed',
    'The Google OAuth client changed meanwhile; try again',
  )

export const googleOAuthClientRoutes = new Hono<{ Variables: TeamAuthVariables }>()

const clientSchema = z
  .object({
    clientId: z
      .string()
      .trim()
      .regex(/^[\w.-]+\.apps\.googleusercontent\.com$/u, 'Expected a Google OAuth client ID'),
    clientSecret: z.string().trim().min(1).max(200),
  })
  .strict()

googleOAuthClientRoutes.get('/', async (c) => {
  const directOAuth = directGoogleOAuthEnabled()
  const composio = Boolean(config.byos.composio.apiKey)

  if (!directOAuth) return c.json({ clientId: null, composio, directOAuth })
  const doc = await teamByosBindings().findOne(
    { _id: parseObjectId(c.get('teamId'), 'teamId') },
    { projection: { 'googleOAuthClient.clientId': 1 } },
  )

  // Without a client of its own, members can still connect through Composio when it is configured.
  return c.json({
    clientId: doc?.googleOAuthClient?.clientId ?? null,
    composio,
    directOAuth,
  })
})

googleOAuthClientRoutes.put(
  '/',
  requireTeamRole('ADMINISTRATOR'),
  zv('json', clientSchema),
  async (c) => {
    requireDirectGoogleOAuth()
    const { clientId, clientSecret } = c.req.valid('json')
    const teamId = c.get('teamId')
    const _id = parseObjectId(teamId, 'teamId')
    const before = await teamByosBindings().findOne(
      { _id },
      { projection: { 'googleOAuthClient.clientId': 1 } },
    )
    const now = new Date()

    // A new secret for the same client keeps the grants; a different client
    // cannot refresh them. Ended before the write, so a failure leaves the team
    // exactly as it was and saving again retries the whole change.
    if (before?.googleOAuthClient && before.googleOAuthClient.clientId !== clientId) {
      await clearTeamGrants(teamId)
    }

    const written = teamByosBindings().findOneAndUpdate(
      { _id, ...unchanged(before?.googleOAuthClient?.clientId) },
      {
        $set: {
          googleOAuthClient: {
            clientId,
            encryptedClientSecret: encryptLinearSecret(clientSecret),
            updatedAt: now,
            updatedBy: c.get('userId'),
          },
          updatedAt: now,
        },
        $setOnInsert: {
          awsRoles: [],
          gcpServiceAccounts: [],
          grafanaInstances: [],
          githubInstallations: [],
          cloudflareAccounts: [],
          tailscaleClients: [],
          zeaburProviders: [],
        },
      },
      { upsert: true },
    )

    await written.catch((error: unknown) => {
      throw error instanceof MongoServerError && error.code === 11000 ? clientChanged() : error
    })

    return c.json({ clientId })
  },
)

googleOAuthClientRoutes.delete('/', requireTeamRole('ADMINISTRATOR'), async (c) => {
  requireDirectGoogleOAuth()
  const teamId = c.get('teamId')
  const _id = parseObjectId(teamId, 'teamId')
  const before = await teamByosBindings().findOne(
    { _id },
    { projection: { 'googleOAuthClient.clientId': 1 } },
  )

  // Before the removal, for the same reason as a replacement.
  await clearTeamGrants(teamId)
  const res = await teamByosBindings().updateOne(
    { _id, ...unchanged(before?.googleOAuthClient?.clientId) },
    { $unset: { googleOAuthClient: '' } },
  )

  if (before && !res.matchedCount) throw clientChanged()

  return c.body(null, 204)
})
