// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { MongoServerError } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { encryptGoogleOAuthClientSecret } from '@/lib/byos/secrets'
import { callbackUrl } from '@/lib/personal-credentials/exchange'
import { GOOGLE_PROVIDERS } from '@/lib/personal-credentials/google'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'
import { directGoogleOAuthEnabled, requireDirectGoogleOAuth } from '@/mexerica/google-direct-oauth'
import { endTeamGoogleGrants } from '@/mexerica/google-team-grants'
import { teamByosBindings } from '@/models'

import type { TeamAuthVariables } from '@/middleware/auth'

// The team's own Google OAuth client, which its members' Gmail and Google
// Drive Personal Credentials connect and refresh through. Members can see
// whether one is set; only admins change it, and the secret is never returned.
// Refresh tokens belong to the client that issued them, so members' grants
// end with the client: revoked at Google first, then forgotten here, so no
// stored token outlives the client it could never be refreshed through.
// Grants issued before `since`: those of the client being replaced, and after
// the write, any a member finished with it meanwhile; none the next client issues.
const clearTeamGrants = (teamId: string, since: Date) => endTeamGoogleGrants(teamId, since)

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
    redirectUris: GOOGLE_PROVIDERS.map(callbackUrl).filter((uri) => uri !== null),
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
    const readAt = new Date()
    const before = await teamByosBindings().findOne(
      { _id },
      { projection: { 'googleOAuthClient.clientId': 1 } },
    )
    const now = new Date()
    const replaced = Boolean(
      before?.googleOAuthClient && before.googleOAuthClient.clientId !== clientId,
    )

    // A new secret for the same client keeps the grants; a different client
    // cannot refresh them. Ended before the write, so a failure leaves the team
    // exactly as it was and saving again retries the whole change.
    if (replaced) await clearTeamGrants(teamId, readAt)

    const written = teamByosBindings().findOneAndUpdate(
      { _id, ...unchanged(before?.googleOAuthClient?.clientId) },
      {
        $set: {
          googleOAuthClient: {
            clientId,
            encryptedClientSecret: encryptGoogleOAuthClientSecret(clientSecret),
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
    if (replaced) await clearTeamGrants(teamId, new Date())

    return c.json({ clientId })
  },
)

googleOAuthClientRoutes.delete('/', requireTeamRole('ADMINISTRATOR'), async (c) => {
  requireDirectGoogleOAuth()
  const teamId = c.get('teamId')
  const _id = parseObjectId(teamId, 'teamId')
  const readAt = new Date()
  const before = await teamByosBindings().findOne(
    { _id },
    { projection: { 'googleOAuthClient.clientId': 1 } },
  )

  // Before the removal, for the same reason as a replacement.
  await clearTeamGrants(teamId, readAt)
  const res = await teamByosBindings().updateOne(
    { _id, ...unchanged(before?.googleOAuthClient?.clientId) },
    { $unset: { googleOAuthClient: '' } },
  )

  if (before && !res.matchedCount) throw clientChanged()
  await clearTeamGrants(teamId, new Date())

  return c.body(null, 204)
})
