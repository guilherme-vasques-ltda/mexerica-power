import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { internalTokenIssuer, signInternalToken } from '@/lib/internal-token'

import { signClaims, signedPayload } from './mcp-token'

const AUDIENCE = 'mexerica-trigger-read-only'
const scopedClaims = z.object({
  aud: z.literal(AUDIENCE),
  sub: z.string().min(1),
  own: z.string().min(1),
  sid: z.string().min(1),
  tid: z.string().min(1),
  readOnlyTurn: z.string().min(1),
  iss: z.string(),
  jti: z.string(),
  iat: z.number().int(),
  exp: z.number().int(),
})

/** This audience is only accepted at the read-tool endpoint, never by vending or exchange. */
export async function mintTriggerReadOnlyToken(args: {
  userId: string
  sessionId: string
  teamId: string
  turnKey: string
}) {
  const now = Math.floor(Date.now() / 1000)
  const claims = {
    aud: AUDIENCE,
    sub: args.userId,
    own: args.userId,
    sid: args.sessionId,
    tid: args.teamId,
    readOnlyTurn: args.turnKey,
    iss: internalTokenIssuer(),
    jti: randomUUID(),
    iat: now,
    exp: now + 60 * 60,
  }

  return (await signInternalToken(claims)) ?? signClaims(claims)
}

export function verifyTriggerReadOnlyToken(token: string, path: string) {
  const result = scopedClaims.safeParse(signedPayload(token))

  if (!result.success) return null
  const claims = result.data
  const expected = `/${claims.sid}/teams/${claims.tid}/trigger-read-only-mcp`

  return claims.exp > Math.floor(Date.now() / 1000) &&
    (path === expected || path === `/agent-sessions${expected}`)
    ? claims
    : null
}
