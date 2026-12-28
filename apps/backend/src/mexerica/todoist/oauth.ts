// Todoist's OAuth: this server registers itself once per use (Dynamic Client Registration), then
// the usual code flow with PKCE, rotating refresh tokens and revocation.
import { codeChallenge } from '../google-calendar/google-oauth'

import { send, TodoistError } from './http'

import type { TodoistFetch } from './http'
import type { TodoistPurpose } from './store'

const AUTHORIZE_URL = 'https://app.todoist.com/oauth/authorize'

export const WRITE_SCOPE = 'data:read_write'
export const DELETE_SCOPE = 'data:delete'

/** The sync never deletes, so it never asks for the permission to. */
export const SCOPES: Record<TodoistPurpose, readonly string[]> = {
  bots: [WRITE_SCOPE, DELETE_SCOPE],
  sync: [WRITE_SCOPE],
}

const CLIENT_NAME: Record<TodoistPurpose, string> = {
  bots: 'Mexerica (Bots)',
  sync: 'Mexerica (Minhas tarefas)',
}

export type TodoistClient = { clientId: string; clientSecret: string }

export type TodoistTokens = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number | null
  scopes: string[]
}

export async function registerClient(
  purpose: TodoistPurpose,
  redirectUri: string,
  fetchImpl?: TodoistFetch,
): Promise<TodoistClient> {
  const body = (await send(
    '/oauth/register',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_name: CLIENT_NAME[purpose],
        redirect_uris: [redirectUri],
        scope: SCOPES[purpose].join(' '),
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'client_secret_post',
      }),
    },
    fetchImpl,
  )) as { client_id?: unknown; client_secret?: unknown } | null

  if (typeof body?.client_id !== 'string' || typeof body.client_secret !== 'string') {
    throw new TodoistError(502, 'register')
  }

  return { clientId: body.client_id, clientSecret: body.client_secret }
}

export function authorizeUrl(args: {
  purpose: TodoistPurpose
  clientId: string
  redirectUri: string
  state: string
  verifier: string
}): string {
  const params = new URLSearchParams({
    client_id: args.clientId,
    // Todoist separates the scopes of this request with commas.
    scope: SCOPES[args.purpose].join(','),
    state: args.state,
    redirect_uri: args.redirectUri,
    response_type: 'code',
    code_challenge: codeChallenge(args.verifier),
    code_challenge_method: 'S256',
  })

  return `${AUTHORIZE_URL}?${params.toString()}`
}

async function tokenRequest(
  body: Record<string, string>,
  fetchImpl: TodoistFetch | undefined,
  now: number,
): Promise<TodoistTokens> {
  const raw = (await send(
    '/oauth/access_token',
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(body).toString(),
    },
    fetchImpl,
  )) as Record<string, unknown> | null

  if (typeof raw?.access_token !== 'string') throw new TodoistError(502, 'token')

  return {
    accessToken: raw.access_token,
    refreshToken: typeof raw.refresh_token === 'string' ? raw.refresh_token : null,
    expiresAt: typeof raw.expires_in === 'number' ? now + raw.expires_in * 1000 : null,
    // Spaces for a client registered this way, commas for one made in Todoist's console.
    scopes: typeof raw.scope === 'string' ? raw.scope.split(/[\s,]+/u).filter(Boolean) : [],
  }
}

export const exchangeCode = (
  client: TodoistClient,
  args: { code: string; redirectUri: string; verifier: string },
  fetchImpl?: TodoistFetch,
  now = Date.now(),
) =>
  tokenRequest(
    {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      grant_type: 'authorization_code',
      code: args.code,
      redirect_uri: args.redirectUri,
      code_verifier: args.verifier,
    },
    fetchImpl,
    now,
  )

/**
 * A refresh token works once. When the answer is lost, asking again at once is safe: for a minute
 * Todoist treats the repeat as a retry. Later than that it would end the whole authorization.
 */
export async function refreshTokens(
  client: TodoistClient,
  refreshToken: string,
  fetchImpl?: TodoistFetch,
  now = Date.now(),
): Promise<TodoistTokens> {
  const ask = () =>
    tokenRequest(
      {
        client_id: client.clientId,
        client_secret: client.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      },
      fetchImpl,
      now,
    )

  try {
    return await ask()
  } catch (error) {
    if (error instanceof TodoistError && error.unanswered) return ask()
    throw error
  }
}

/** Whether Todoist took the request to end one token. It answers the same for a token it ignores. */
export async function revokeToken(
  client: TodoistClient,
  token: string,
  kind: 'access_token' | 'refresh_token',
  fetchImpl?: TodoistFetch,
): Promise<boolean> {
  const basic = Buffer.from(`${client.clientId}:${client.clientSecret}`).toString('base64')

  try {
    await send(
      '/api/v1/revoke',
      {
        method: 'POST',
        headers: {
          authorization: `Basic ${basic}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          token,
          token_type_hint: kind,
        }).toString(),
      },
      fetchImpl,
    )

    return true
  } catch {
    return false
  }
}
