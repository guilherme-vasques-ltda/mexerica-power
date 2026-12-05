import { createHmac } from 'node:crypto'

import { EncryptJWT, jwtDecrypt } from 'jose'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

function sessionKey() {
  const secret = config.auth.jwtSecret

  if (!secret) throw new AppError(503, 'jwt_secret_unavailable', 'MCP sessions are unavailable')

  return createHmac('sha256', secret).update('mexerica-mcp-query-session-v1').digest()
}

const algorithms = { alg: 'dir', enc: 'A256GCM' } as const
const isSessionId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\x21-\x7e]{1,256}$/u.test(value)

export async function wrapQuerySession(audience: string, sid: string) {
  if (!isSessionId(sid)) throw new AppError(502, 'mcp_upstream_error', 'Invalid upstream session')

  return new EncryptJWT({ sid })
    .setProtectedHeader(algorithms)
    .setAudience(audience)
    .setExpirationTime('2h')
    .encrypt(sessionKey())
}

export async function openQuerySession(audience: string, token: string) {
  if (token.length <= 2_048) {
    try {
      const { payload } = await jwtDecrypt(token, sessionKey(), {
        audience,
        keyManagementAlgorithms: [algorithms.alg],
        contentEncryptionAlgorithms: [algorithms.enc],
        requiredClaims: ['exp'],
      })

      if (isSessionId(payload.sid)) return payload.sid
    } catch {
      throw new AppError(404, 'mcp_session_invalid', 'MCP session is unavailable; initialize again')
    }
  }

  throw new AppError(404, 'mcp_session_invalid', 'MCP session is unavailable; initialize again')
}
