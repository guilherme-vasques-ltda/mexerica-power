// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { randomBytes } from 'node:crypto'

import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { registerBindingAccessRoutes } from '@/lib/byos/access-routes'
import { supabaseConnectLink } from '@/lib/byos/supabase'
import { requestedBindingShare } from '@/lib/byos/initial-access'
import { publicBackendUrl } from '@/lib/claude-code-preview/runtime-backend-url'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { logError } from '@/lib/observability'
import { composioUserId, deleteComposioAccount } from '@/lib/personal-credentials/composio'
import { isMexericaConnectorAvailable } from '@/mexerica/connector-availability'
import {
  disconnectComposioBinding,
  requireCanDisconnect,
  requireTeamRole,
  requireSupabaseIntegration,
} from '@/middleware/auth'
import { emptyTeamByosBindings, supabasePendingOAuth, teamByosBindings } from '@/models'
import {
  composioIntegrationView,
  registerComposioOAuthCancel,
} from '@/routes/connector-oauth-shared'

import type { SupabaseIntegrationVariables, TeamAuthVariables } from '@/middleware/auth'
import type { BindingAccess, SupabaseIntegrationBinding } from '@/models'

export const supabaseIntegrationsRoutes = new Hono<{ Variables: TeamAuthVariables }>()

// Supabase connects through a Composio-managed OAuth app, like Trello: Composio
// holds the grant and the agent reaches Supabase only through the read-only tool
// proxy in routes/agent-sessions/supabase.ts. No token is ever handed out.

supabaseIntegrationsRoutes.get('/', async (c) => {
  if (!isMexericaConnectorAvailable('supabase')) return c.json({ integrations: [] })
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const doc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { supabaseIntegrations: 1 } },
  )

  return c.json({ integrations: (doc?.supabaseIntegrations ?? []).map(composioIntegrationView) })
})

supabaseIntegrationsRoutes.post('/start-oauth', requireTeamRole('ADMINISTRATOR'), async (c) => {
  if (!isMexericaConnectorAvailable('supabase'))
    throw new AppError(503, 'connector_unavailable', 'Supabase is not available yet')

  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const requesterUserId = c.get('userId')
  const state = randomBytes(24).toString('hex')
  const expiresAt = new Date(Date.now() + 10 * 60_000)
  const base = publicBackendUrl()

  if (!base?.startsWith('https://'))
    throw new AppError(503, 'supabase_not_configured', 'A public HTTPS backend URL is required')
  const { share } = await requestedBindingShare(c)
  const requestedAccessAt = share ? new Date() : undefined
  const callback = new URL('/supabase-app/setup', base)

  callback.searchParams.set('state', state)
  const link = await supabaseConnectLink(
    composioUserId(teamId.toHexString(), requesterUserId),
    callback.href,
  )

  await supabasePendingOAuth().insertOne({
    ...(share ? { share, requestedAccessAt } : {}),
    _id: state,
    teamId,
    requesterUserId,
    composioAccountId: link.accountId,
    expiresAt,
  })

  return c.json({ state, authorizeUrl: link.authorizeUrl, expiresAt: expiresAt.toISOString() })
})

registerComposioOAuthCancel(supabaseIntegrationsRoutes, 'supabase', () => supabasePendingOAuth())

const integrationScoped = new Hono<{ Variables: SupabaseIntegrationVariables }>()

integrationScoped.use('*', requireSupabaseIntegration())
registerBindingAccessRoutes(integrationScoped, 'supabaseIntegrations', (c) =>
  c.get('supabaseBinding'),
)
integrationScoped.get('/', (c) => c.json(composioIntegrationView(c.get('supabaseBinding'))))
integrationScoped.delete(
  '/',
  requireTeamRole('ADMINISTRATOR'),
  requireCanDisconnect('supabaseAccess'),
  async (c) => {
    await disconnectComposioBinding(
      c,
      parseObjectId(c.get('teamId'), 'teamId'),
      'supabaseIntegrations',
      c.get('supabaseBinding'),
      { key: 'supabase', name: 'Supabase' },
    )

    return c.body(null, 204)
  },
)
supabaseIntegrationsRoutes.route('/:integrationId', integrationScoped)

type Draft = Pick<
  SupabaseIntegrationBinding,
  'supabaseOrgId' | 'handle' | 'email' | 'composioAccountId' | 'composioUserId' | 'authorizedBy'
> & { requestedAccessAt?: Date }

export async function persistSupabaseBinding(
  teamId: ObjectId,
  draft: Draft,
  access: BindingAccess,
): Promise<Record<string, string>> {
  const { requestedAccessAt, ...grant } = draft
  const doc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { supabaseIntegrations: 1 } },
  )
  const existing = doc?.supabaseIntegrations?.find(
    (binding) =>
      binding.supabaseOrgId === draft.supabaseOrgId && binding.authorizedBy === draft.authorizedBy,
  )
  const existingAccess = existing?.access
  const replaceAccess =
    requestedAccessAt && (!existingAccess || existingAccess.updatedAt < requestedAccessAt)
  const binding: SupabaseIntegrationBinding = {
    ...grant,
    id: existing?.id ?? new ObjectId(),
    label: existing?.label ?? draft.handle,
    createdAt: existing?.createdAt ?? new Date(),
    access: replaceAccess
      ? { ...access, updatedAt: requestedAccessAt }
      : (existingAccess ?? access),
  }

  if (existing) {
    const result = await teamByosBindings().updateOne(
      {
        _id: teamId,
        supabaseIntegrations: {
          $elemMatch: {
            id: existing.id,
            composioAccountId: existing.composioAccountId,
            'access.updatedAt': existingAccess?.updatedAt ?? null,
          },
        },
      },
      { $set: { 'supabaseIntegrations.$': binding, updatedAt: new Date() } },
    )

    if (!result.matchedCount)
      throw new AppError(
        409,
        'supabase_reconnect_conflict',
        'Supabase connection changed during authorization. Try again.',
      )
    if (existing.composioAccountId !== binding.composioAccountId) {
      await deleteComposioAccount(existing.composioAccountId).catch((error: unknown) => {
        logError('supabase.previous_connection_cleanup_failed', error)
      })
    }
  } else {
    // `$push` owns supabaseIntegrations here, so the insert defaults must not set it too.
    const { supabaseIntegrations: _pushed, ...insertDefaults } = emptyTeamByosBindings()

    await teamByosBindings().updateOne(
      { _id: teamId },
      {
        $push: { supabaseIntegrations: binding },
        $set: { updatedAt: new Date() },
        $setOnInsert: insertDefaults,
      },
      { upsert: true },
    )
  }

  return {
    binding_id: binding.id.toHexString(),
    team_id: teamId.toHexString(),
    account_name: binding.label,
  }
}
