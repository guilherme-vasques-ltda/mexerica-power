import { defaultFetch, send } from './http'

import type { OAuthFetch } from './http'
import type { OfficialMcpProvider } from './providers'
import type { OfficialMcpGrant } from './store'

/** RFC 7009, best effort: a failure leaves the local deletion standing. */
export async function revokeGrant(
  provider: OfficialMcpProvider,
  input: { clientId: string; grant: OfficialMcpGrant },
  fetchImpl: OAuthFetch = defaultFetch,
): Promise<boolean> {
  const endpoint = provider.revoke

  if (!endpoint) return false
  const tokens: [string, string][] = input.grant.refreshToken
    ? [
        [input.grant.refreshToken, 'refresh_token'],
        [input.grant.accessToken, 'access_token'],
      ]
    : [[input.grant.accessToken, 'access_token']]
  let revoked = true

  for (const [token, hint] of tokens) {
    try {
      const { status } = await send(fetchImpl, endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token,
          token_type_hint: hint,
          client_id: input.clientId,
        }).toString(),
      })

      if (status !== 200) revoked = false
    } catch {
      revoked = false
    }
  }

  return revoked
}

/** Reads a token answer; one refused here is revoked where the provider asks for it. */
export async function accepted(
  provider: OfficialMcpProvider,
  clientId: string,
  body: Record<string, unknown> | null,
  fetchImpl: OAuthFetch,
  read: () => OfficialMcpGrant,
) {
  try {
    return read()
  } catch (error) {
    const text = (value: unknown) => (typeof value === 'string' ? value : '')
    const accessToken = text(body?.access_token)
    const refreshToken = text(body?.refresh_token) || null
    const grant = { accessToken, refreshToken, expiresAt: null, scopes: [] }

    if (provider.revokeRefused && accessToken)
      await revokeGrant(provider, { clientId, grant }, fetchImpl)
    throw error
  }
}
