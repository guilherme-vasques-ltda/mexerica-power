import { OfficialMcpOAuthError } from './http'
import { sha256 } from './store'

import type { OfficialMcpProvider } from './providers'
import type { OfficialMcpGrant } from './store'

const TOKEN = /^[A-Za-z0-9\-._~+/]+=*$/u

/** The tokens that can still be read in an answer outside the contract, to be revoked. */
function readable(access: unknown, refresh: unknown): OfficialMcpGrant | undefined {
  if (typeof access !== 'string' || !TOKEN.test(access) || access.length > 16_384) return undefined

  return {
    accessToken: access,
    refreshToken:
      typeof refresh === 'string' && refresh && refresh.length <= 16_384 ? refresh : null,
    expiresAt: null,
    scopes: [],
  }
}

/**
 * The grant in a token response, checked against the contract: a bearer token of sane shape and
 * no scope beyond what was asked. A response that names no scope was granted what was asked, except
 * under `exactGrant`, where the refused grant, or what can be read of it, is also handed on to be
 * revoked.
 */
export function grantOf(
  body: Record<string, unknown> | null,
  requested: readonly string[],
  previous?: Pick<OfficialMcpGrant, 'refreshToken' | 'scopes'>,
  now = Date.now(),
  exactGrant = false,
): OfficialMcpGrant {
  const access = body?.access_token
  const refresh = body?.refresh_token
  const expiresIn = body?.expires_in
  const scope = body?.scope

  if (
    typeof access !== 'string' ||
    !TOKEN.test(access) ||
    access.length > 16_384 ||
    typeof body?.token_type !== 'string' ||
    body.token_type.toLowerCase() !== 'bearer' ||
    (refresh !== undefined &&
      refresh !== null &&
      (typeof refresh !== 'string' || !refresh || refresh.length > 16_384)) ||
    (expiresIn !== undefined && (typeof expiresIn !== 'number' || expiresIn <= 0)) ||
    (scope !== undefined && typeof scope !== 'string')
  ) {
    if (!exactGrant) throw new OfficialMcpOAuthError('rejected')
    throw OfficialMcpOAuthError.overreach(readable(access, refresh))
  }
  const scopes =
    typeof scope === 'string'
      ? scope.split(' ').filter(Boolean)
      : (previous?.scopes ?? [...requested])

  const grant = {
    accessToken: access,
    refreshToken: typeof refresh === 'string' ? refresh : (previous?.refreshToken ?? null),
    expiresAt: typeof expiresIn === 'number' ? now + expiresIn * 1000 : null,
    scopes,
  }

  const within = scopes.every((granted) => requested.includes(granted))

  if (exactGrant && (!within || scope === undefined || scopes.length === 0))
    throw OfficialMcpOAuthError.overreach(grant)
  if (!within) throw new OfficialMcpOAuthError('rejected')

  return grant
}

/** The grant with the account it is for, where the provider names it. */
export function withAccount(
  provider: OfficialMcpProvider,
  body: Record<string, unknown> | null,
  grant: OfficialMcpGrant,
): OfficialMcpGrant {
  const sub = body?.sub

  return provider.namesAccount && typeof sub === 'string' && sub && sub.length <= 256
    ? { ...grant, account: sha256(`${provider.id}:${sub}`) }
    : grant
}
