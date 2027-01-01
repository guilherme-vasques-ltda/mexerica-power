// Asana's authorization code flow with PKCE, for the person's own account and nothing else.
import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { revokeUnlessHeld } from '../accounts'
import { InboxError } from '../types'

import { isGid, listWorkspaces } from './api'
import { ask, ASANA, bodyOf, read } from './http'

import type { InboxDeps, InboxGrant, InboxProvider } from '../types'

export const ASANA_SCOPES = [
  'users:read',
  'workspaces:read',
  'tasks:read',
  'stories:read',
  'projects:read',
]
export const ASANA_WRITE_SCOPE = 'stories:write'

const asked = (write?: boolean) => [...ASANA_SCOPES, ...(write ? [ASANA_WRITE_SCOPE] : [])]

function client() {
  const { clientId, clientSecret } = config.mexericaPersonalInbox.asana

  if (!clientId || !clientSecret) throw new InboxError('failed')

  return { client_id: clientId, client_secret: clientSecret }
}

export const authorizeUrl: InboxProvider['authorizeUrl'] = (args) => {
  const params = new URLSearchParams({
    client_id: client().client_id,
    redirect_uri: args.redirectUri,
    response_type: 'code',
    scope: asked(args.write).join(' '),
    state: args.state,
    code_challenge: args.codeChallenge,
    code_challenge_method: 'S256',
  })

  return `${ASANA}/-/oauth_authorize?${params.toString()}`
}

const form = (fields: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
  body: new URLSearchParams(fields).toString(),
})

async function tokens(
  fields: Record<string, string>,
  deps: InboxDeps,
  previous: { refreshToken: string | null; scopes: string[] },
): Promise<{ grant: InboxGrant; gid?: string }> {
  const response = await ask('/-/oauth_token', form({ ...client(), ...fields }), deps)
  const body = await bodyOf(response)

  // Only this answer says the person's authorization is over; anything else may pass.
  if (body.error === 'invalid_grant') throw new InboxError('auth')
  if (!response.ok || typeof body.access_token !== 'string') throw new InboxError('failed')
  const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 3600

  const gid = (body.data as { gid?: unknown } | undefined)?.gid
  const grant = {
    accessToken: body.access_token,
    refreshToken:
      typeof body.refresh_token === 'string' ? body.refresh_token : previous.refreshToken,
    expiresAt: (deps.now?.() ?? Date.now()) + expiresIn * 1000,
    // What was granted when the answer says it; what this sign-in asked for when it does not.
    scopes:
      typeof body.scope === 'string' ? body.scope.split(' ').filter(Boolean) : previous.scopes,
  }

  return { grant, ...(isGid(gid) && { gid }) }
}

export const refresh: NonNullable<InboxProvider['refresh']> = async (held, deps) => {
  const fields = { grant_type: 'refresh_token', refresh_token: held.refreshToken ?? '' }

  return (await tokens(fields, deps, held)).grant
}

export const revoke: InboxProvider['revoke'] = async (grant, deps) => {
  const token = grant.refreshToken ?? grant.accessToken

  return (await ask('/-/oauth_revoke', form({ ...client(), token }), deps)).ok
}

async function whoAmI(accessToken: string, deps: InboxDeps) {
  const me = (await read('/api/1.0/users/me?opt_fields=name,email', accessToken, deps)).data as
    { gid?: unknown; name?: unknown; email?: unknown } | undefined

  if (typeof me?.gid !== 'string') throw new InboxError('failed')
  const person = typeof me.name === 'string' ? me.name : ''

  return { gid: me.gid, person, name: typeof me.email === 'string' ? me.email : person }
}

/** One authorization covers every workspace of the person, so the account is the person. */
export const exchange: InboxProvider['exchange'] = async (
  { code, redirectUri, verifier, write },
  deps,
) => {
  const { grant, gid } = await tokens(
    { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier },
    deps,
    { refreshToken: null, scopes: asked(write) },
  )
  // A sign-in that fails from here on must not leave its authorization standing at Asana.
  const revokeFor = (externalUserId: string) =>
    revokeUnlessHeld({ source: 'asana', externalUserId, workspaceId: '' }, () => grant, deps).catch(
      () => false,
    )
  const me = await whoAmI(grant.accessToken, deps).catch(async (error: unknown) => {
    // The token answer names the account. Without that, revoking could end it where it is in use.
    if (gid) await revokeFor(gid)
    else {
      logEvent('warn', 'mexerica.personal_inbox.grant_not_revoked', {
        source: 'asana',
        reason: 'identity_unknown',
      })
    }
    throw error
  })
  const account = { externalUserId: me.gid, workspaceId: '' }
  const workspaces = await listWorkspaces(grant.accessToken, deps).catch(async (error: unknown) => {
    await revokeFor(me.gid)
    throw error
  })

  return {
    grant,
    identity: {
      ...account,
      name: me.name,
      person: me.person,
      workspace: workspaces.rows.map(({ name }) => name).join(', '),
    },
  }
}
