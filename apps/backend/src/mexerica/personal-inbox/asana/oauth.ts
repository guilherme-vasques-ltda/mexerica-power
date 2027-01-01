// Asana's authorization code flow with PKCE, for the person's own account and nothing else.
import { config } from '@/config'

import { InboxError } from '../types'

import { listWorkspaces } from './api'
import { ask, ASANA, bodyOf, read } from './http'

import type { InboxDeps, InboxGrant, InboxProvider } from '../types'

export const ASANA_SCOPES = [
  'users:read',
  'workspaces:read',
  'tasks:read',
  'stories:read',
  'projects:read',
]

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
    scope: ASANA_SCOPES.join(' '),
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
  previous: string | null,
): Promise<InboxGrant> {
  const response = await ask('/-/oauth_token', form({ ...client(), ...fields }), deps)
  const body = await bodyOf(response)

  // Only this answer says the person's authorization is over; anything else may pass.
  if (body.error === 'invalid_grant') throw new InboxError('auth')
  if (!response.ok || typeof body.access_token !== 'string') throw new InboxError('failed')
  const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 3600

  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : previous,
    expiresAt: (deps.now?.() ?? Date.now()) + expiresIn * 1000,
    scopes: ASANA_SCOPES,
  }
}

export const refresh: NonNullable<InboxProvider['refresh']> = (grant, deps) =>
  tokens(
    { grant_type: 'refresh_token', refresh_token: grant.refreshToken ?? '' },
    deps,
    grant.refreshToken,
  )

export const revoke: InboxProvider['revoke'] = async (grant, deps) => {
  const token = grant.refreshToken ?? grant.accessToken

  return (await ask('/-/oauth_revoke', form({ ...client(), token }), deps)).ok
}

/** One authorization covers every workspace of the person, so the account is the person. */
export const exchange: InboxProvider['exchange'] = async (
  { code, redirectUri, verifier },
  deps,
) => {
  const grant = await tokens(
    { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier },
    deps,
    null,
  )
  const me = (await read('/api/1.0/users/me?opt_fields=name,email', grant.accessToken, deps))
    .data as { gid?: unknown; name?: unknown; email?: unknown } | undefined

  if (typeof me?.gid !== 'string') throw new InboxError('failed')
  const person = typeof me.name === 'string' ? me.name : ''
  const workspaces = await listWorkspaces(grant.accessToken, deps)

  return {
    grant,
    identity: {
      externalUserId: me.gid,
      workspaceId: '',
      name: typeof me.email === 'string' ? me.email : person,
      person,
      workspace: workspaces.rows.map(({ name }) => name).join(', '),
    },
  }
}
