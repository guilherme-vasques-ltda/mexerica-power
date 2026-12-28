// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { appLink } from '@/mexerica/app-link'

import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import {
  exchangeCodeForTokens,
  getDefaultClientCredentials,
  getSetupRedirect,
  invalidateAsanaAccessToken,
} from '@/lib/byos/asana'
import { encryptAsanaSecret } from '@/lib/byos/secrets'
import { claimOAuthCallback, finishConnectorOAuth, reboundAccess } from '@/lib/connector-oauth'
import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { asanaPendingOAuth, teamByosBindings } from '@/models'

import type { AsanaAccountBinding, BindingAccess } from '@/models'
import type { Context } from 'hono'

export const asanaAppRoutes = new Hono()

// The Electron deep-link target. Matches jira-callback — same scheme,
// different hostname so the desktop can route by it.
const DESKTOP_CALLBACK = appLink('asana-callback')

const desktopCallback = (c: Context, params: Record<string, string>) =>
  desktopCallbackResponse(c, DESKTOP_CALLBACK, params)

asanaAppRoutes.get('/setup', async (c) => {
  const claim = await claimOAuthCallback(c, 'Asana', asanaPendingOAuth())

  if ('refused' in claim) return desktopCallback(c, claim.refused)
  const { state, code, pending } = claim

  const redirectUri = getSetupRedirect()
  const credentials = getDefaultClientCredentials()

  if (!redirectUri || !credentials) {
    return desktopCallback(c, {
      state,
      error: 'not_configured',
      error_description: 'Asana OAuth is no longer configured on the server',
    })
  }

  let tokens

  try {
    tokens = await exchangeCodeForTokens(
      credentials.clientId,
      credentials.clientSecret,
      code,
      redirectUri,
    )
  } catch (e) {
    return desktopCallback(c, {
      state,
      error: 'exchange_failed',
      error_description: e instanceof Error ? e.message : 'Token exchange failed',
    })
  }

  const account = tokens.account

  if (!account) {
    return desktopCallback(c, {
      state,
      error: 'no_asana_account',
      error_description: 'Asana did not return the authorising account',
    })
  }

  const draft: AsanaBindingDraft = {
    accountGid: account.gid,
    accountName: account.name,
    accountEmail: account.email,
    scope: tokens.scope,
    encryptedAccessToken: encryptAsanaSecret(tokens.accessToken),
    encryptedRefreshToken: tokens.refreshToken ? encryptAsanaSecret(tokens.refreshToken) : null,
    accessTokenExpiresAt: tokens.expiresAt,
  }

  return desktopCallback(
    c,
    await finishConnectorOAuth({
      provider: 'asana',
      state,
      teamId: pending.teamId,
      requesterUserId: pending.requesterUserId,
      share: pending.share,
      draft,
      persist: persistAsanaBinding,
    }),
  )
})

type AsanaBindingDraft = Omit<AsanaAccountBinding, 'id' | 'label' | 'createdAt' | 'access'>

// Re-binding the same Asana account replaces the existing binding's
// credentials instead of accumulating duplicates. The original binding id is
// preserved.
export async function persistAsanaBinding(
  teamId: ObjectId,
  draft: AsanaBindingDraft,
  access: BindingAccess,
): Promise<Record<string, string>> {
  const accountLabel = draft.accountName ?? draft.accountEmail ?? `Asana user ${draft.accountGid}`
  const existingDoc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { asanaAccounts: 1 } },
  )
  const existing = (existingDoc?.asanaAccounts ?? []).find((a) => a.accountGid === draft.accountGid)

  const bindingId = existing?.id ?? new ObjectId()
  const binding: AsanaAccountBinding = {
    ...draft,
    id: bindingId,
    label: existing?.label ?? accountLabel,
    createdAt: existing?.createdAt ?? new Date(),
    ...reboundAccess(existing, access),
  }

  if (existing) {
    await teamByosBindings().updateOne(
      { _id: teamId },
      { $set: { 'asanaAccounts.$[el]': binding, updatedAt: new Date() } },
      { arrayFilters: [{ 'el.id': existing.id }] },
    )
    // Re-bind reuses the binding id but stores fresh tokens; drop the cached
    // access token so the next handout doesn't serve the pre-reconnect one.
    invalidateAsanaAccessToken(teamId, bindingId)
  } else {
    await teamByosBindings().updateOne(
      { _id: teamId },
      {
        $push: { asanaAccounts: binding },
        $set: { updatedAt: new Date() },
        $setOnInsert: {
          awsRoles: [],
          gcpServiceAccounts: [],
          grafanaInstances: [],
          githubInstallations: [],
          gitlabAccounts: [],
          cloudflareAccounts: [],
          linearWorkspaces: [],
          jiraSites: [],
        },
      },
      { upsert: true },
    )
  }

  return {
    binding_id: bindingId.toHexString(),
    team_id: teamId.toHexString(),
    account_name: accountLabel,
  }
}
