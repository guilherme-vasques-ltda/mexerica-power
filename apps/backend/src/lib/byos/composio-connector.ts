import { config } from '@/config'
import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

/** Connects and re-checks a provider account that Composio holds; `slug` also prefixes the error codes. */
export function composioConnector(
  slug: string,
  label: string,
  authKind?: Parameters<typeof composioAuthConfigId>[1],
) {
  function authConfig(): Promise<string> {
    if (!config.byos.composio.apiKey) {
      throw new AppError(
        503,
        `${slug}_not_configured`,
        `${label} connection is not configured on this server`,
      )
    }

    return composioAuthConfigId(slug, authKind)
  }

  async function connectLink(userId: string, callbackUrl: string) {
    const link = await composioRequest<{ redirect_url: string; connected_account_id: string }>(
      'POST',
      '/connected_accounts/link',
      { auth_config_id: await authConfig(), user_id: userId, callback_url: callbackUrl },
    )

    if (
      typeof link.connected_account_id !== 'string' ||
      !/^ca_[A-Za-z0-9_-]+$/u.test(link.connected_account_id)
    )
      throw new AppError(502, `${slug}_invalid_account`, `Invalid ${label} connected account`)
    let redirect: URL

    try {
      redirect = new URL(link.redirect_url)
    } catch {
      throw new AppError(502, `${slug}_invalid_link`, `Invalid ${label} connection link`)
    }

    if (
      redirect.protocol !== 'https:' ||
      redirect.hostname !== 'connect.composio.dev' ||
      redirect.port ||
      redirect.username ||
      redirect.password
    ) {
      throw new AppError(502, `${slug}_invalid_link`, `Invalid ${label} connection link`)
    }

    return { authorizeUrl: redirect.href, accountId: link.connected_account_id }
  }

  async function verifyConnection(accountId: string, userId: string) {
    const account = await composioRequest<{
      user_id?: string
      status?: string
      toolkit?: { slug?: string }
      auth_config?: { id?: string }
    }>('GET', `/connected_accounts/${encodeURIComponent(accountId)}`)

    if (
      account.status !== 'ACTIVE' ||
      account.user_id !== userId ||
      account.toolkit?.slug !== slug ||
      account.auth_config?.id !== (await authConfig())
    ) {
      throw new AppError(
        403,
        `${slug}_reconnect_required`,
        `${label} connection is inactive or does not match this authorization`,
      )
    }
  }

  return { connectLink, verifyConnection }
}

/** Composio's tool error for a revoked or expired token: `{"status":401,"err":"Invalid token"}`. */
export function composioTokenRevoked(error: unknown): boolean {
  if (typeof error !== 'string') return false
  try {
    const parsed: unknown = JSON.parse(error)

    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { status?: unknown }).status === 401
    )
  } catch {
    return false
  }
}
