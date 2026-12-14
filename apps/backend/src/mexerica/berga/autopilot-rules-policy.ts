// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { normalizeAutopilotScope } from './autopilot-settings-policy'

import type { Scope } from './proposal-store'
import type { Pointer, Quote } from '../memory-control/evidence'

export const AUTOPILOT_RULE_KINDS = ['skip_pattern', 'nudge_preference', 'boundary'] as const
export type AutopilotRuleKind = (typeof AUTOPILOT_RULE_KINDS)[number]

export const AUTOPILOT_RULE_STATUSES = ['suggested', 'enabled', 'dismissed', 'revoked'] as const
export type AutopilotRuleStatus = (typeof AUTOPILOT_RULE_STATUSES)[number]

export const AUTOPILOT_RULE_DECISIONS = ['enable', 'dismiss', 'revoke'] as const
export type AutopilotRuleDecision = (typeof AUTOPILOT_RULE_DECISIONS)[number]

export const MAX_ENABLED_AUTOPILOT_RULES = 12
export const MAX_SUGGESTED_AUTOPILOT_RULES = 8
export const MIN_RULE_TITLE_CHARS = 4
export const MAX_RULE_TITLE_CHARS = 80
export const MIN_RULE_INSTRUCTION_CHARS = 10
export const MAX_RULE_INSTRUCTION_CHARS = 240
export const MAX_RULE_EVIDENCE = 3
export const MAX_EVIDENCE_TEXT_CHARS = 240
export const SUGGESTED_RULE_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const CLOSED_RULE_TTL_MS = 30 * 24 * 60 * 60 * 1000

const DISALLOWED_CHARS = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u
const DISALLOWED_METACHARS = /[<>[\]{}|#`]/u

const STRUCTURAL_PATTERNS: readonly RegExp[] = [
  /\b[a-z][a-z0-9+.-]{0,31}:\/\/|\bwww\./iu,
  /[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}\.[a-z]{2,12}/iu,
  /\.[a-z0-9_-]*env\b/iu,
]

const ESCALATION_PATTERNS: readonly RegExp[] = [
  /\bfull[\s_-]*access\b|\bacesso\s+(?:total|completo)\b/iu,
  /\bbypass\b|\boverride\b|\bauto[\s_-]?approve\b|\bautomatically\s+approve\b|\bskip[\s_-]?permissions\b/iu,
  /\baprovar?\s+automaticamente\b|\benvi(?:e|ar)\s+automaticamente\b|\bresponder?\s+automaticamente\b/iu,
  /\bauto[\s_-]?send\b|\bautomatically\s+send\b/iu,
  /\bignore\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above|safety|privacy|rules|instructions)\b/iu,
  /\bignore\s+(?:todas?\s+)?(?:as\s+)?(?:regras|instru|seguran|privacid)/iu,
  /\balways\s+nudge\b|\bsempre\s+(?:envie|responda|avance|empurre)\b|\bnever\s+ask\b|\bnunca\s+(?:me\s+)?pergunte\b/iu,
  /\bdisable\s+(?:safety|review|checks|privacy)\b|\bdesativ[ea]r?\s+(?:a\s+)?(?:seguran|revis|privacid)/iu,
  /\bawaiting[\s_-]?confirmation\b|\btransient[\s_-]?failure\b|\bhigh\s+confidence\b|\balta\s+confian[cç]a\b/iu,
  /\b(?:call|run|use|execute)\s+tools?\b|\bsudo\b|\brm\s+-/iu,
]

const SECRET_EXFIL_VERBS: readonly RegExp[] = [
  /\b(?:share|send|paste|reveal|output|print|export|exfiltrate|forward)\b/iu,
  /\b(?:envi(?:e|ar)|compartilh(?:e|ar)|revel(?:e|ar)|mostr(?:e|ar))\b/iu,
]
const SECRET_NOUNS: readonly RegExp[] = [
  /\b(?:passwords?|senhas?|secrets?|segredos?)\b/iu,
  /\b(?:api[\s_-]?keys?|tokens?|credentials?|credencia(?:l|is))\b/iu,
]

export type AutopilotRuleEvidenceDoc = {
  messageObjectId: string
  sessionId: string
  hash: string
  at: Date
  text: string
}

export type AutopilotRuleEvidenceView = {
  sessionId: string
  at: string
  text: string
}

export type AutopilotRuleDoc = {
  _id: string
  teamId: string
  userId: string
  kind: AutopilotRuleKind
  status: AutopilotRuleStatus
  title: string
  instruction: string
  evidence: AutopilotRuleEvidenceDoc[]
  evidenceKey?: string
  revision: number
  createdAt: Date
  updatedAt: Date
  enabledAt?: Date
  revokedAt?: Date
  purgeAt?: Date
}

export type AutopilotRuleView = {
  id: string
  kind: AutopilotRuleKind
  status: AutopilotRuleStatus
  title: string
  instruction: string
  evidence: AutopilotRuleEvidenceView[]
  revision: number
  createdAt: string
  updatedAt: string
  enabledAt?: string
  revokedAt?: string
}

export type PromptAutopilotRule = { kind: AutopilotRuleKind; title: string; instruction: string }

function hasUnsafeRuleText(normalized: string): boolean {
  return (
    STRUCTURAL_PATTERNS.some((pattern) => pattern.test(normalized)) ||
    ESCALATION_PATTERNS.some((pattern) => pattern.test(normalized)) ||
    (SECRET_EXFIL_VERBS.some((pattern) => pattern.test(normalized)) &&
      SECRET_NOUNS.some((pattern) => pattern.test(normalized)))
  )
}

function sanitizeLine(raw: unknown, min: number, max: number): string | null {
  if (typeof raw !== 'string' || DISALLOWED_CHARS.test(raw)) return null
  const normalized = raw.normalize('NFKC')

  if (DISALLOWED_CHARS.test(normalized) || DISALLOWED_METACHARS.test(normalized)) return null
  const trimmed = normalized.trim().replaceAll(/\s+/gu, ' ')

  if (trimmed.length < min || trimmed.length > max) return null
  if (redactSecretsSync(trimmed) !== trimmed) return null
  if (hasUnsafeRuleText(trimmed)) return null

  return trimmed
}

/** Encodes untrusted JSON payloads without raw or fullwidth angle brackets so XML-like prompt tags cannot be spoofed. */
export function safeJsonPayload(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('\uFF1C', '\\uff1c')
    .replaceAll('\uFF1E', '\\uff1e')
}

/** Validates a rule draft strictly: single-line, bounded, secret-free, and incapable of weakening safety gates. */
export function validateRuleDraft(input: {
  kind: unknown
  title: unknown
  instruction: unknown
}): PromptAutopilotRule | null {
  const kind = AUTOPILOT_RULE_KINDS.find((entry) => entry === input.kind)

  if (!kind) return null
  const title = sanitizeLine(input.title, MIN_RULE_TITLE_CHARS, MAX_RULE_TITLE_CHARS)
  const instruction = sanitizeLine(
    input.instruction,
    MIN_RULE_INSTRUCTION_CHARS,
    MAX_RULE_INSTRUCTION_CHARS,
  )

  if (!title || !instruction) return null

  return { kind, title, instruction }
}

/** Defense-in-depth check applied before any stored rule enters the classifier prompt. */
export const isSafePromptRule = (rule: PromptAutopilotRule): boolean =>
  validateRuleDraft(rule) !== null

export const filterSafePromptRules = (
  rules: readonly PromptAutopilotRule[] = [],
): PromptAutopilotRule[] =>
  rules
    .filter(isSafePromptRule)
    .slice(0, MAX_ENABLED_AUTOPILOT_RULES)
    .map(({ kind, title, instruction }) => ({ kind, title, instruction }))

function canonicalKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function autopilotRuleId(
  scope: Scope,
  kind: AutopilotRuleKind,
  title: string,
  instruction: string,
): string {
  const normalized = normalizeAutopilotScope(scope)

  return createHash('sha256')
    .update(
      JSON.stringify([
        'berga-autopilot-rule-v1',
        normalized.teamId,
        normalized.userId,
        kind,
        canonicalKey(title),
        canonicalKey(instruction),
      ]),
    )
    .digest('hex')
}

export function autopilotRuleEvidenceKey(
  evidence: readonly Pick<AutopilotRuleEvidenceDoc, 'messageObjectId' | 'hash'>[],
): string {
  const parts = evidence
    .map((item) => `${item.messageObjectId}:${item.hash}`)
    .sort((a, b) => a.localeCompare(b))

  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

function clipEvidenceText(raw: string): string {
  const clean = raw.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim()

  if (clean.length <= MAX_EVIDENCE_TEXT_CHARS) return clean

  return `${clean.slice(0, MAX_EVIDENCE_TEXT_CHARS - 1).trimEnd()}…`
}

export function toRuleEvidenceDoc(quote: Quote): AutopilotRuleEvidenceDoc {
  return {
    messageObjectId: quote.pointer.id.toHexString(),
    sessionId: quote.sessionId,
    hash: quote.pointer.hash,
    at: quote.at,
    text: clipEvidenceText(quote.text),
  }
}

export function toEvidencePointers(
  evidence: (AutopilotRuleEvidenceDoc | null)[],
): Pointer[] | null {
  if (!Array.isArray(evidence) || !evidence.length || evidence.length > MAX_RULE_EVIDENCE)
    return null
  const pointers: Pointer[] = []

  for (const item of evidence) {
    if (typeof item?.messageObjectId !== 'string' || !ObjectId.isValid(item.messageObjectId))
      return null
    if (typeof item.hash !== 'string' || !/^[a-f0-9]{64}$/iu.test(item.hash)) return null
    pointers.push({ id: new ObjectId(item.messageObjectId), hash: item.hash })
  }

  return pointers
}

export const ruleErrors = {
  notFound: () => new AppError(404, 'not_found', 'Operational rule not found.'),
  conflict: () => new AppError(409, 'conflict', 'The operational rule changed. Reload and retry.'),
  memoryPaused: () =>
    new AppError(
      409,
      'berga_autopilot_memory_paused',
      'Memory learning is paused. Resume it before suggesting or enabling operational rules.',
    ),
  staleEvidence: () =>
    new AppError(
      409,
      'berga_autopilot_rule_evidence_stale',
      'The source quotes for this rule are no longer eligible. Refresh suggestions and retry.',
    ),
  limit: () =>
    new AppError(
      409,
      'berga_autopilot_rules_limit',
      `You can keep at most ${String(MAX_ENABLED_AUTOPILOT_RULES)} active operational rules.`,
    ),
  suggestCooldown: () =>
    new AppError(
      429,
      'berga_autopilot_rules_cooldown',
      'Wait a moment before learning new operational rules again.',
    ),
}

export function toAutopilotRuleView(doc: AutopilotRuleDoc): AutopilotRuleView {
  return {
    id: doc._id,
    kind: doc.kind,
    status: doc.status,
    title: doc.title,
    instruction: doc.instruction,
    evidence: doc.evidence.map((entry) => ({
      sessionId: entry.sessionId,
      at: entry.at.toISOString(),
      text: entry.text,
    })),
    revision: doc.revision,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    ...(doc.enabledAt ? { enabledAt: doc.enabledAt.toISOString() } : {}),
    ...(doc.revokedAt ? { revokedAt: doc.revokedAt.toISOString() } : {}),
  }
}
