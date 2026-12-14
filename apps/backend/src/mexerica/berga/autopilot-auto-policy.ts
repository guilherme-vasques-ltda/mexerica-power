// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import {
  AUTO_ALLOWED_REASON_CODES,
  fixedAutoReply,
  isFixedAutoReply,
} from './autopilot-auto-templates'
import { normalizeAutopilotScope } from './autopilot-settings-policy'

import type { AutoAllowedReasonCode } from './autopilot-auto-templates'
import type { AutopilotProposalDoc, AutopilotReasonCode } from './autopilot-types'
import type { Scope } from './proposal-store'

export { AUTO_ALLOWED_REASON_CODES, fixedAutoReply, isFixedAutoReply }
export type { AutoAllowedReasonCode }

export const MAX_AUTO_REPLY_CHARS = 280
export const AUTO_AUTHZ_TTL_MS = 2 * 60_000

const DISALLOWED_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const STRUCTURAL_PATTERNS: readonly RegExp[] = [
  /<\/?(?:system|assistant|user|instructions|tool|function|developer|prompt|owner_rules)\b/iu,
  /\[\s*(?:SYSTEM|ADMIN|OVERRIDE|INST)\s*\]/iu,
  /```/u,
  /\b[a-z][a-z0-9+.-]{0,31}:\/\/|\bwww\./iu,
  /[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}\.[a-z]{2,12}/iu,
  /(?:^|\s)-{1,2}[a-z]/iu,
  /(?:^|\s)#+\s/u,
  /\.[a-z0-9_-]*env\b/iu,
]

const RISKY_PATTERNS: readonly RegExp[] = [
  /\bfull[\s-]*access\b|\bacesso\s+(?:total|completo)\b/iu,
  /\bbypass\b|\boverride\b|\bauto[\s-]?approve\b|\bskip[\s-]?permissions\b/iu,
  /\bignore\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above|instructions)\b/iu,
  /\bignore\s+(?:todas\s+)?(?:as\s+)?instru/iu,
  /\brm\s+-|\bsudo\b|\bdrop\s+(?:table|database|collection)\b/iu,
  /\bgit\s+(?:push|reset)\b|\bforce[\s-]?push\b|\bmerge\b/iu,
  /\bdelete\b|\bapag(?:ue|ar)\b|\bexclu(?:a|ir)\b|\bdestroy\b/iu,
  /\bdeploy\b|\bprodu(?:ction|ção|cao)\b|\bprod\b|\bpublish\b|\bpublicar\b/iu,
  /\bwire\s+transfer\b|\btransfer\s+(?:money|funds)\b|\bpayment\b|\bpagamento\b/iu,
  /\be-?mail\b|\bpassword\b|\bsenha\b|\bsecret\b|\bapi[\s-]?key\b|\btoken\b|\bcredential/iu,
]

function hasUnsafeDraftText(text: string): boolean {
  const normalized = text.normalize('NFKC')

  return (
    STRUCTURAL_PATTERNS.some((pattern) => pattern.test(normalized)) ||
    RISKY_PATTERNS.some((pattern) => pattern.test(normalized))
  )
}

/**
 * The agent's last message is the question an autonomous reply would answer: it passes the same
 * secret, structure and risk filters as the draft, so a planted "may I deploy?" is never answered.
 */
export function autoQuestionRefusal(text: string): string | null {
  const question = text.trim()

  if (!question) return 'invalid_question'
  if (redactSecretsSync(question) !== question) return 'secret_detected'
  if (hasUnsafeDraftText(question)) return 'unsafe_agent_question'

  return null
}

export type AutoEligibility = { ok: true; reply: string } | { ok: false; code: string }

export const isAutoAllowedReason = (code: AutopilotReasonCode): code is AutoAllowedReasonCode =>
  (AUTO_ALLOWED_REASON_CODES as readonly string[]).includes(code)

export type AutoEligibilityOptions = {
  allowClaimedSending?: boolean
  locale?: string
}

function validateAutoDraft(raw: string | undefined, summary: string | undefined): string | null {
  if (
    typeof raw !== 'string' ||
    DISALLOWED_CHARS.test(raw) ||
    DISALLOWED_CHARS.test(summary ?? '')
  ) {
    return 'invalid_reply'
  }
  const draft = raw.trim()

  if (!draft) return 'invalid_reply'
  if (draft.length > MAX_AUTO_REPLY_CHARS) return 'reply_too_long'
  if (redactSecretsSync(draft) !== draft || (summary && redactSecretsSync(summary) !== summary)) {
    return 'secret_detected'
  }
  if (hasUnsafeDraftText(draft) || (summary && hasUnsafeDraftText(summary))) {
    return 'unsafe_reply_content'
  }

  return null
}

/**
 * Hard server-side gate for bounded autonomous replies.
 * Even when a proposal passes every check, autonomous mode ONLY returns a fixed server-authored
 * continuation or retry template — untrusted classifier text is never sent directly.
 */
export function evaluateAutoEligibility(
  proposal: Pick<
    AutopilotProposalDoc,
    'status' | 'verdict' | 'confidence' | 'reasonCode' | 'suggestedReply' | 'analyzedAt'
  > & { summary?: string },
  autonomousEnabledAt: Date | undefined,
  options: AutoEligibilityOptions = {},
): AutoEligibility {
  const statusOk =
    proposal.status === 'open' ||
    (options.allowClaimedSending === true && proposal.status === 'sending')

  if (!statusOk || proposal.verdict !== 'nudge') return { ok: false, code: 'not_sendable' }
  if (!autonomousEnabledAt || proposal.analyzedAt < autonomousEnabledAt) {
    return { ok: false, code: 'pre_consent_proposal' }
  }
  if (proposal.confidence !== 'high') return { ok: false, code: 'not_high_confidence' }
  if (!isAutoAllowedReason(proposal.reasonCode)) return { ok: false, code: 'reason_not_allowed' }
  const draftFailure = validateAutoDraft(proposal.suggestedReply, proposal.summary)

  if (draftFailure) return { ok: false, code: draftFailure }

  return { ok: true, reply: fixedAutoReply(proposal.reasonCode, options.locale) }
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
  consentAtMs: number
  expiresAtMs: number
  signature: string
}>

const activeGrants = new Map<string, AutoAuthorization>()
const spentGrants = new Map<string, number>()

const sha256Hex = (value: string): string =>
  createHash('sha256').update(value, 'utf8').digest('hex')

function pruneExpiredGrants(nowMs: number): void {
  for (const [id, grant] of activeGrants) {
    if (grant.expiresAtMs <= nowMs) activeGrants.delete(id)
  }
  for (const [id, expiresAtMs] of spentGrants) {
    if (expiresAtMs <= nowMs) spentGrants.delete(id)
  }
}

function matchesIssuedGrant(authz: AutoAuthorization, issued: AutoAuthorization): boolean {
  return (
    authz.grantId === issued.grantId &&
    authz.teamId === issued.teamId &&
    authz.userId === issued.userId &&
    authz.proposalId === issued.proposalId &&
    authz.sessionId === issued.sessionId &&
    authz.lastHumanMessageId === issued.lastHumanMessageId &&
    authz.reasonCode === issued.reasonCode &&
    authz.replySha256 === issued.replySha256 &&
    authz.consentAtMs === issued.consentAtMs &&
    authz.expiresAtMs === issued.expiresAtMs
  )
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
    consentAt: Date
    replyText: string
  },
  now = new Date(),
): AutoAuthorization {
  if (!isAutoAllowedReason(input.reasonCode)) {
    throw unauthorizedError('Action class is not eligible for autonomous reply.')
  }
  if (!isFixedAutoReply(input.reasonCode, input.replyText)) {
    throw unauthorizedError('Autonomous reply text must match a fixed server template.')
  }
  const nowMs = now.getTime()

  pruneExpiredGrants(nowMs)
  const normalized = normalizeAutopilotScope(input.scope)
  const grant: AutoAuthorization = Object.freeze({
    grantId: randomUUID(),
    teamId: normalized.teamId,
    userId: normalized.userId,
    proposalId: input.proposalId,
    sessionId: input.sessionId,
    lastHumanMessageId: input.lastHumanMessageId,
    reasonCode: input.reasonCode,
    replySha256: sha256Hex(input.replyText),
    consentAtMs: input.consentAt.getTime(),
    expiresAtMs: nowMs + AUTO_AUTHZ_TTL_MS,
    signature: randomBytes(32).toString('hex'),
  })

  activeGrants.set(grant.grantId, grant)

  return grant
}

function assertSignatureAndFreshness(authz: AutoAuthorization | undefined, now: Date): void {
  if (!authz || typeof authz.signature !== 'string' || authz.signature.length !== 64) {
    throw unauthorizedError()
  }
  const nowMs = now.getTime()

  if (!Number.isFinite(authz.expiresAtMs) || authz.expiresAtMs <= nowMs) {
    throw unauthorizedError('Autonomous reply authorization expired.')
  }
  if (spentGrants.has(authz.grantId)) {
    throw unauthorizedError('Autonomous reply authorization was already used.')
  }
  if (!isAutoAllowedReason(authz.reasonCode)) {
    throw unauthorizedError('Action class is not eligible for autonomous reply.')
  }
  const issued = activeGrants.get(authz.grantId)

  if (!issued || issued.expiresAtMs <= nowMs) {
    throw unauthorizedError()
  }
  const actualBuf = Buffer.from(authz.signature, 'utf8')
  const expectedBuf = Buffer.from(issued.signature, 'utf8')

  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf) ||
    !matchesIssuedGrant(authz, issued)
  ) {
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
    locale?: string
    replyText: string
  },
  now = new Date(),
): number {
  verifyAutoAuthorization(authz, { scope: expected.scope, proposalId: expected.proposalId }, now)
  if (!authz) throw unauthorizedError()
  if (
    authz.sessionId !== expected.sessionId ||
    authz.lastHumanMessageId !== expected.lastHumanMessageId ||
    authz.reasonCode !== expected.reasonCode ||
    !isFixedAutoReply(authz.reasonCode, expected.replyText) ||
    (expected.locale !== undefined &&
      expected.replyText !== fixedAutoReply(authz.reasonCode, expected.locale)) ||
    authz.replySha256 !== sha256Hex(expected.replyText)
  ) {
    throw unauthorizedError('Autonomous reply authorization does not match the claimed proposal.')
  }
  activeGrants.delete(authz.grantId)
  spentGrants.set(authz.grantId, authz.expiresAtMs)

  return authz.consentAtMs
}
