// MEP-1981: the yes to a new session. The server signs what it asks about, so the answer covers one
// AI session of one owner, for a short while, and an app that never asks has nothing to answer with.
import { createHmac, timingSafeEqual } from 'node:crypto'

import { config } from '@/config'
import { liveAttachment } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db'

const PREFIX = 'mexerica-renewal-v1'
const LIFETIME_MS = 10 * 60_000

function signature(subject: string): string {
  const secret = config.auth.jwtSecret

  if (!secret) throw new AppError(503, 'jwt_secret_unavailable', 'MEXERICA_JWT_SECRET is required')

  return createHmac('sha256', secret).update(`${PREFIX}.${subject}`).digest('base64url')
}

const subjectOf = (session: AgentConversation, expiresAt: number) =>
  Buffer.from(
    JSON.stringify([
      session.sessionId,
      session.userId,
      liveAttachment(session)?.openabSessionId,
      expiresAt,
    ]),
  ).toString('base64url')

export function askRenewal(session: AgentConversation, now = Date.now()): string {
  const subject = subjectOf(session, now + LIFETIME_MS)

  return `${PREFIX}.${subject}.${signature(subject)}`
}

/** Which session an answer names. It only selects one of the caller's own: it proves nothing. */
export function renewalSession(token: string): string | undefined {
  try {
    const fields: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    )

    return Array.isArray(fields) && typeof fields[0] === 'string' ? fields[0] : undefined
  } catch {
    return undefined
  }
}

/** Whether `token` is this owner's yes to renewing the very AI session on record now. */
export function renewalAgreed(
  token: string | undefined,
  session: AgentConversation,
  now = Date.now(),
): boolean {
  const [prefix, subject, supplied, ...rest] = token?.split('.') ?? []

  if (prefix !== PREFIX || !subject || !supplied || rest.length > 0) return false
  const expected = Buffer.from(signature(subject))
  const actual = Buffer.from(supplied)

  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false
  const expiresAt = Number(
    (JSON.parse(Buffer.from(subject, 'base64url').toString('utf8')) as unknown[])[3],
  )

  return (
    expiresAt > now && Boolean(liveAttachment(session)) && subject === subjectOf(session, expiresAt)
  )
}
