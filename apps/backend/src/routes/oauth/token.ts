// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { openConnection, renewConnection } from '@/lib/oauth/connections'
import {
  authCodeApprovedAt,
  getGrantUser,
  refreshTokenApprovedAt,
  consumeAuthCode,
  consumeRefreshToken,
  issueRefreshToken,
  refreshTokenIssuedAt,
} from '@/lib/oauth/store'
import {
  exchangeConversationToken,
  JWT_TOKEN_TYPE,
  TOKEN_EXCHANGE_GRANT,
} from '@/lib/oauth/token-exchange'
import { signAccessToken, verifyPkceS256 } from '@/lib/oauth/tokens'
import { signedOutMeanwhile } from '@/mexerica/apps-signed-out'
import { isMexericaDisposableEmail } from '@/mexerica/disposable-email'
import { ACCESS_TOKEN_TTL_SEC, baseUrl } from '@/routes/oauth/shared'

import type { Context, Hono } from 'hono'

function tokenError(c: Context, error: string, description: string) {
  return c.json({ error, error_description: description }, 400)
}

type Grant = { userId: string; clientId: string; resource: string; scope: string }

async function issueTokens(c: Context, record: Grant, grantId: string, approvedAt: Date) {
  const accessToken = signAccessToken({
    userId: record.userId,
    grantId,
    approvedAt,
    clientId: record.clientId,
    resource: record.resource,
    issuer: baseUrl(),
    scope: record.scope,
    ttlSec: ACCESS_TOKEN_TTL_SEC,
  })
  const refreshToken = await issueRefreshToken({
    clientId: record.clientId,
    userId: record.userId,
    grantId,
    approvedAt,
    scope: record.scope,
    resource: record.resource,
  })

  return c.json({
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SEC,
    refresh_token: refreshToken,
    scope: record.scope,
  })
}

export function registerOauthTokenRoute(oauthRoutes: Hono) {
  oauthRoutes.post('/token', async (c) => {
    // RFC 6749 §5.1: responses carrying tokens must not be cached.
    c.header('Cache-Control', 'no-store')
    c.header('Pragma', 'no-cache')
    // `all` keeps repeated fields (RFC 8693 `resource`) as arrays.
    const form = await c.req.parseBody({ all: true })
    // A repeated single-valued field keeps its last value, as before `all`.
    const get = (k: string) => {
      const value = form[k]
      const last = Array.isArray(value) ? value.at(-1) : value

      return typeof last === 'string' ? last : ''
    }
    const grantType = get('grant_type')

    if (grantType === TOKEN_EXCHANGE_GRANT) {
      const raw = form.resource
      const resources = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter(
        (value): value is string => typeof value === 'string',
      )
      const result = await exchangeConversationToken({
        subjectToken: get('subject_token'),
        subjectTokenType: get('subject_token_type'),
        resources,
        audience: get('audience') || undefined,
        teamId: get('team_id') || undefined,
        expiresIn: get('expires_in') || undefined,
        actor: get('actor') || undefined,
      })

      if (!result.ok) {
        return c.json({ error: result.error, error_description: result.description }, result.status)
      }

      return c.json({
        access_token: result.accessToken,
        issued_token_type: JWT_TOKEN_TYPE,
        token_type: 'Bearer',
        expires_in: result.expiresIn,
      })
    }

    if (grantType === 'authorization_code') {
      const code = get('code')
      const clientId = get('client_id')
      const redirectUri = get('redirect_uri')
      const codeVerifier = get('code_verifier')

      if (!code || !clientId || !redirectUri || !codeVerifier) {
        return tokenError(
          c,
          'invalid_request',
          'Missing code, client_id, redirect_uri, or code_verifier',
        )
      }

      const record = await consumeAuthCode(code)

      if (!record) return tokenError(c, 'invalid_grant', 'Authorization code is invalid or expired')
      if (record.clientId !== clientId) return tokenError(c, 'invalid_grant', 'client_id mismatch')
      if (record.redirectUri !== redirectUri)
        return tokenError(c, 'invalid_grant', 'redirect_uri mismatch')
      if (!verifyPkceS256(codeVerifier, record.codeChallenge)) {
        return tokenError(c, 'invalid_grant', 'PKCE verification failed')
      }
      // Like a session, a grant ends with its account: deleted, or signed out
      // everywhere (a password or two-factor reset) since it was issued.
      const account = await getGrantUser(record.userId, authCodeApprovedAt(record))

      if (!account) return tokenError(c, 'invalid_grant', 'Authorization code is no longer valid')
      if (isMexericaDisposableEmail(account.email))
        return tokenError(c, 'invalid_grant', 'This account is not allowed')

      const approvedAt = authCodeApprovedAt(record)
      const { userId } = record
      const startedAt = new Date()
      const grantId = await openConnection({ userId, clientId, redirectUri, approvedAt })

      if (
        !grantId ||
        (await signedOutMeanwhile({ userId, clientId, grantId, approvedAt, startedAt }))
      )
        return tokenError(c, 'invalid_grant', 'Authorization code is no longer valid')

      return issueTokens(c, record, grantId, approvedAt)
    }

    if (grantType === 'refresh_token') {
      const clientId = get('client_id')
      const refreshToken = get('refresh_token')

      if (!clientId || !refreshToken) {
        return tokenError(c, 'invalid_request', 'Missing client_id or refresh_token')
      }
      const record = await consumeRefreshToken(refreshToken)

      if (!record) return tokenError(c, 'invalid_grant', 'Refresh token is invalid or expired')
      if (record.clientId !== clientId) return tokenError(c, 'invalid_grant', 'client_id mismatch')
      const account = await getGrantUser(record.userId, refreshTokenApprovedAt(record))

      if (!account) return tokenError(c, 'invalid_grant', 'Refresh token is no longer valid')
      if (isMexericaDisposableEmail(account.email))
        return tokenError(c, 'invalid_grant', 'This account is not allowed')

      // Rotate: issue a fresh refresh token, invalidating the consumed one.
      const grantId = await renewConnection({
        userId: record.userId,
        clientId,
        grantId: record.grantId,
        issuedAt: refreshTokenIssuedAt(record),
      })

      if (!grantId) return tokenError(c, 'invalid_grant', 'Refresh token is no longer valid')

      return issueTokens(c, record, grantId, refreshTokenApprovedAt(record))
    }

    return tokenError(c, 'unsupported_grant_type', `Unsupported grant_type: ${grantType}`)
  })
}
