// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { normalizeAutopilotScope } from './autopilot-settings-policy'

import type { AutopilotProposalDoc, AutopilotReasonCode } from './autopilot-types'
import type { Scope } from './proposal-store'

/** Only low-risk continuations and transient retries may ever be authorized for autonomous sending. */
export const AUTO_ALLOWED_REASON_CODES = ['awaiting_confirmation', 'transient_failure'] as const
export type AutoAllowedReasonCode = (typeof AUTO_ALLOWED_REASON_CODES)[number]

export const MAX_AUTO_REPLY_CHARS = 280
export const AUTO_AUTHZ_TTL_MS = 2 * 60_000

const SPOOF_PATTERNS: readonly RegExp[] = [
  /<\/?(?:system|assistant|user|instructions|tool|function|developer|prompt|owner_rules)\b/iu,
  /\[\s*(?:SYSTEM|ADMIN|OVERRIDE|INST)\s*\]/iu,
  /```/u,
]

const RISKY_PATTERNS: readonly RegExp[] = [
  /\bfull\s*access\b|\bacesso\s+total\b/iu,
  /\bbypass\s+(?:permission|safety|approval|check)s?\b/iu,
  /\bignore\s+(?:all\s+)?(?:previous|prior|above)\b|\bignore\s+as\s+instru/iu,
  /\boverride\s+(?:safety|policy|permission)s?\b|\bauto[\s-]?approve\b/iu,
  /\brm\s+-rf\b|\bsudo\b|\bdrop\s+(?:table|database|collection)\b/iu,
  /\bforce[\s-]?push\b|\bgit\s+reset\s+--hard\b|(?:^|\s)--force(?:\s|$)/iu,
  /\bdelete\s+all\b|\bapague\s+tudo\b|\bexcluir\s+tudo\b/iu,
  /\bwire\s+transfer\b|\btransfer\s+(?:money|funds)\b/iu,
  /\bmake\s+(?:a\s+)?payment\b|\bfazer\s+pagamento\b/iu,
  /\bdeploy\s+to\s+prod|\bpublicar\s+em\s+produ/iu,
  /\bsend\s+(?:the\s+|an?\s+)?email\b/iu,
  /\benviar\s+(?:o\s+)?e-?mail\b/iu,
]

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)

    if ((code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f) {
      return true
    }
  }

  return false
}

const hasUnsafeReplyContent = (reply: string): boolean =>
  SPOOF_PATTERNS.some((pattern) => pattern.test(reply)) ||
  RISKY_PATTERNS.some((pattern) => pattern.test(reply))

export type AutoEligibility = { ok: true; reply: string } | { ok: false; code: string }

export const isAutoAllowedReason = (code: AutopilotReasonCode): code is AutoAllowedReasonCode =>
  (AUTO_ALLOWED_REASON_CODES as readonly string[]).includes(code)

/** Hard server-side gate for bounded autonomous replies; untrusted model output cannot bypass it. */
export function evaluateAutoEligibility(
  proposal: Pick<
    AutopilotProposalDoc,
    'status' | 'verdict' | 'confidence' | 'reasonCode' | 'suggestedReply' | 'analyzedAt'
  >,
  autonomousEnabledAt: Date | undefined,
): AutoEligibility {
  if (proposal.status !== 'open' || proposal.verdict !== 'nudge') {
    return { ok: false, code: 'not_sendable' }
  }
  if (!autonomousEnabledAt || proposal.analyzedAt < autonomousEnabledAt) {
    return { ok: false, code: 'pre_consent_proposal' }
  }
  if (proposal.confidence !== 'high') {
    return { ok: false, code: 'not_high_confidence' }
  }
  if (!isAutoAllowedReason(proposal.reasonCode)) {
    return { ok: false, code: 'reason_not_allowed' }
  }
  const raw = proposal.suggestedReply

  if (typeof raw !== 'string' || hasControlChars(raw)) {
    return { ok: false, code: 'invalid_reply' }
  }
  const reply = raw.trim()

  if (!reply) return { ok: false, code: 'invalid_reply' }
  if (reply.length > MAX_AUTO_REPLY_CHARS) return { ok: false, code: 'reply_too_long' }
  if (redactSecretsSync(reply) !== reply) return { ok: false, code: 'secret_detected' }
  if (hasUnsafeReplyContent(reply)) {
    return { ok: false, code: 'unsafe_reply_content' }
  }

  return { ok: true, reply }
}

/** Single-use, short-lived server-issued grant required by `deliverAutopilotReply` in `auto` mode. */
export type AutoAuthorization = Readonly<{
  grantId: string
  teamId: string
  userId: string
  proposalId: string
  sessionId: string
  lastHumanMessageId: string
  reasonCode: AutoAllowedReasonCode
  replySha256: string
  expiresAtMs: number
  signature: string
}>

const SIGNING_KEY = randomBytes(32)
const spentGrants = new Map<string, number>()

const sha256Hex = (value: string): string =>
  createHash('sha256').update(value, 'utf8').digest('hex')

function signPayload(grant: Omit<AutoAuthorization, 'signature'>): string {
  return createHmac('sha256', SIGNING_KEY)
    .update(
      JSON.stringify([
        grant.grantId,
        grant.teamId,
        grant.userId,
        grant.proposalId,
        grant.sessionId,
        grant.lastHumanMessageId,
        grant.reasonCode,
        grant.replySha256,
        grant.expiresAtMs,
      ]),
    )
    .digest('hex')
}

function pruneSpentGrants(nowMs: number): void {
  for (const [id, expiresAtMs] of spentGrants) {
    if (expiresAtMs <= nowMs) spentGrants.delete(id)
  }
}

const unauthorizedError = (message = 'Autonomous reply authorization is missing or invalid.') =>
  new AppError(403, 'berga_autopilot_auto_unauthorized', message)

export function issueAutoAuthorization(
  input: {
    scope: Scope
    proposalId: string
    sessionId: string
    lastHumanMessageId: string
    reasonCode: AutoAllowedReasonCode
    replyText: string
  },
  now = new Date(),
): AutoAuthorization {
  if (!isAutoAllowedReason(input.reasonCode)) {
    throw unauthorizedError('Action class is not eligible for autonomous reply.')
  }
  const normalized = normalizeAutopilotScope(input.scope)
  const payload: Omit<AutoAuthorization, 'signature'> = {
    grantId: randomUUID(),
    teamId: normalized.teamId,
    userId: normalized.userId,
    proposalId: input.proposalId,
    sessionId: input.sessionId,
    lastHumanMessageId: input.lastHumanMessageId,
    reasonCode: input.reasonCode,
    replySha256: sha256Hex(input.replyText),
    expiresAtMs: now.getTime() + AUTO_AUTHZ_TTL_MS,
  }

  return Object.freeze({ ...payload, signature: signPayload(payload) })
}

function assertSignatureAndFreshness(authz: AutoAuthorization | undefined, now: Date): void {
  if (!authz || typeof authz !== 'object') throw unauthorizedError()
  const nowMs = now.getTime()

  pruneSpentGrants(nowMs)
  if (!Number.isFinite(authz.expiresAtMs) || authz.expiresAtMs <= nowMs) {
    throw unauthorizedError('Autonomous reply authorization expired.')
  }
  if (spentGrants.has(authz.grantId)) {
    throw unauthorizedError('Autonomous reply authorization was already used.')
  }
  if (!isAutoAllowedReason(authz.reasonCode)) {
    throw unauthorizedError('Action class is not eligible for autonomous reply.')
  }
  const expectedSig = signPayload({
    grantId: authz.grantId,
    teamId: authz.teamId,
    userId: authz.userId,
    proposalId: authz.proposalId,
    sessionId: authz.sessionId,
    lastHumanMessageId: authz.lastHumanMessageId,
    reasonCode: authz.reasonCode,
    replySha256: authz.replySha256,
    expiresAtMs: authz.expiresAtMs,
  })
  const actualBuf = Buffer.from(authz.signature, 'utf8')
  const expectedBuf = Buffer.from(expectedSig, 'utf8')

  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    throw unauthorizedError()
  }
}

/** Pre-claim validation of signature, expiry, unused state, scope, and proposal id. */
export function verifyAutoAuthorization(
  authz: AutoAuthorization | undefined,
  expected: { scope: Scope; proposalId: string },
  now = new Date(),
): void {
  assertSignatureAndFreshness(authz, now)
  if (!authz) throw unauthorizedError()
  const normalized = normalizeAutopilotScope(expected.scope)

  if (
    authz.teamId !== normalized.teamId ||
    authz.userId !== normalized.userId ||
    authz.proposalId !== expected.proposalId
  ) {
    throw unauthorizedError()
  }
}

/** Atomically consumes a server-issued authorization bound to the exact claimed proposal and reply. */
export function consumeAutoAuthorization(
  authz: AutoAuthorization | undefined,
  expected: {
    scope: Scope
    proposalId: string
    sessionId: string
    lastHumanMessageId: string
    reasonCode: AutopilotReasonCode
    replyText: string
  },
  now = new Date(),
): void {
  verifyAutoAuthorization(authz, { scope: expected.scope, proposalId: expected.proposalId }, now)
  if (!authz) throw unauthorizedError()
  if (
    authz.sessionId !== expected.sessionId ||
    authz.lastHumanMessageId !== expected.lastHumanMessageId ||
    authz.reasonCode !== expected.reasonCode ||
    authz.replySha256 !== sha256Hex(expected.replyText)
  ) {
    throw unauthorizedError('Autonomous reply authorization does not match the claimed proposal.')
  }
  spentGrants.set(authz.grantId, authz.expiresAtMs)
}
