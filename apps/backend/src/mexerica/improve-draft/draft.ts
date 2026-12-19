// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomUUID } from 'node:crypto'

import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { computeDiff, IMPROVE_MAX_DIFF_LINES, lcsDiff, splitLines } from './diff'

import type { ImproveDiff, ImproveDiffLine } from './diff'

export { computeDiff, IMPROVE_MAX_DIFF_LINES }
export type { ImproveDiff, ImproveDiffLine }

export const IMPROVE_TRACKS = ['workflow', 'domain'] as const
export const IMPROVE_TARGETS = ['skill', 'bot_instructions', 'keep_base'] as const
export const IMPROVE_STATUSES = ['pending', 'approved', 'rejected', 'kept_base'] as const
export const IMPROVE_SECURITY_STATUSES = ['pass', 'blocked', 'review', 'incomplete'] as const

export const BOT_INSTRUCTIONS_MAX_GROWTH = 300
export const BOT_INSTRUCTIONS_WARN_TOTAL = 4_000
export const IMPROVE_MAX_TEXT = 16_000
export const IMPROVE_MAX_TITLE = 120
export const IMPROVE_MAX_RATIONALE = 1_000
export const IMPROVE_MAX_EVIDENCE = 1_000

export type ImproveTrack = (typeof IMPROVE_TRACKS)[number]
export type ImproveTarget = (typeof IMPROVE_TARGETS)[number]
export type ImproveStatus = (typeof IMPROVE_STATUSES)[number]
export type ImproveSecurityStatus = (typeof IMPROVE_SECURITY_STATUSES)[number]

export type ImproveDraftStats = {
  beforeChars: number
  afterChars: number
  charDelta: number
  addedLines: number
  removedLines: number
  bloatWarning: boolean
}

export type ImproveSecurityOutcome = {
  status: ImproveSecurityStatus
  reason: string | null
  advisories?: string[]
}

export type ImproveDraftActor = {
  teamId: string
  userId: string
}

export const sessionIdSchema = z.string().regex(/^[\w:-][\w.:-]{0,127}$/u)
export const draftIdSchema = z.string().regex(/^[0-9a-f-]{8,64}$/iu)

export const createImproveDraftSchema = z
  .strictObject({
    sourceSessionId: sessionIdSchema,
    track: z.enum(IMPROVE_TRACKS),
    target: z.enum(IMPROVE_TARGETS),
    title: z
      .string()
      .trim()
      .min(1)
      .max(IMPROVE_MAX_TITLE)
      .regex(/^[^\n\r]+$/u),
    rationale: z.string().trim().min(1).max(IMPROVE_MAX_RATIONALE),
    evidence: z.string().trim().min(1).max(IMPROVE_MAX_EVIDENCE),
    currentText: z.string().max(IMPROVE_MAX_TEXT).default(''),
    proposedText: z.string().max(IMPROVE_MAX_TEXT).default(''),
  })
  .superRefine((data, ctx) => {
    if (data.target !== 'keep_base' && !data.proposedText.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['proposedText'],
        message: 'Proposed text is required unless keeping the base as is.',
      })
    }
  })

export const decideImproveDraftSchema = z.strictObject({
  decision: z.enum(['approve', 'reject']),
  revision: z.number().int().min(1).optional(),
  contentDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .optional(),
})

export type CreateImproveDraftInput = z.infer<typeof createImproveDraftSchema>
export type DecideImproveDraftInput = z.infer<typeof decideImproveDraftSchema>

export type ImproveDraftDoc = {
  _id: string
  teamId: string
  userId: string
  sourceSessionId: string
  revision: number
  track: ImproveTrack
  target: ImproveTarget
  status: ImproveStatus
  title: string
  rationale: string
  evidence: string
  currentText: string
  proposedText: string
  diff: ImproveDiff
  stats: ImproveDraftStats
  bloatWarning: boolean
  recommendSkill: boolean
  securityStatus: ImproveSecurityStatus
  securityReason: string | null
  advisories: string[]
  contentDigest: string
  createdAt: Date
  updatedAt: Date
  decidedAt?: Date
}

export type ImproveDraftView = {
  id: string
  sourceSessionId: string
  revision: number
  track: ImproveTrack
  target: ImproveTarget
  status: ImproveStatus
  title: string
  rationale: string
  evidence: string
  currentText: string
  proposedText: string
  diff: ImproveDiff
  stats: ImproveDraftStats
  bloatWarning: boolean
  recommendSkill: boolean
  securityStatus: ImproveSecurityStatus
  securityReason: string | null
  advisories: string[]
  contentDigest: string
  createdAt: string
  decidedAt: string | null
}

export function computeDraftStats(
  currentText: string,
  proposedText: string,
  target: ImproveTarget = 'bot_instructions',
): ImproveDraftStats {
  const beforeChars = currentText.length
  const afterChars = proposedText.length
  const charDelta = afterChars - beforeChars
  const diffLines =
    currentText === proposedText ? [] : lcsDiff(splitLines(currentText), splitLines(proposedText))
  let addedLines = 0
  let removedLines = 0

  for (const line of diffLines) {
    if (line.kind === 'add') addedLines += 1
    if (line.kind === 'remove') removedLines += 1
  }
  const bloatWarning =
    target === 'bot_instructions' &&
    (charDelta > BOT_INSTRUCTIONS_MAX_GROWTH || afterChars > BOT_INSTRUCTIONS_WARN_TOTAL)

  return { beforeChars, afterChars, charDelta, addedLines, removedLines, bloatWarning }
}

export function draftContentDigest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Creates an opt-in improvement draft; never applies changes automatically. */
export function createImproveDraft(
  actor: ImproveDraftActor,
  input: CreateImproveDraftInput,
  security: ImproveSecurityOutcome,
  now = new Date(),
): ImproveDraftDoc {
  const keepingBase = input.target === 'keep_base'
  const proposedText = keepingBase ? input.currentText : input.proposedText
  const stats = computeDraftStats(input.currentText, proposedText, input.target)
  const diff = computeDiff(input.currentText, proposedText)
  const bloatWarning = stats.bloatWarning

  return {
    _id: randomUUID(),
    teamId: actor.teamId,
    userId: actor.userId,
    sourceSessionId: input.sourceSessionId,
    revision: 1,
    track: input.track,
    target: input.target,
    status: keepingBase ? 'kept_base' : 'pending',
    title: input.title,
    rationale: input.rationale,
    evidence: input.evidence,
    currentText: input.currentText,
    proposedText,
    diff,
    stats,
    bloatWarning,
    recommendSkill: input.target === 'bot_instructions' && bloatWarning,
    securityStatus: keepingBase ? 'pass' : security.status,
    securityReason: keepingBase ? null : security.reason,
    advisories: keepingBase ? [] : (security.advisories ?? []),
    contentDigest: draftContentDigest(proposedText),
    createdAt: now,
    updatedAt: now,
    ...(keepingBase ? { decidedAt: now } : {}),
  }
}

/** Transitions a pending draft after explicit owner review; blocks unsafe approvals. */
export function decideImproveDraft(
  doc: ImproveDraftDoc,
  input: DecideImproveDraftInput,
  now = new Date(),
): ImproveDraftDoc {
  if (doc.status !== 'pending') {
    throw new AppError(409, 'draft_already_decided', 'This improvement draft is already decided.')
  }
  if (input.revision !== undefined && input.revision !== doc.revision) {
    throw new AppError(409, 'draft_changed', 'Review the latest draft before continuing.')
  }
  if (input.contentDigest !== undefined && input.contentDigest !== doc.contentDigest) {
    throw new AppError(
      409,
      'draft_digest_mismatch',
      'Review the latest draft text before approving.',
    )
  }
  if (input.decision === 'approve' && doc.securityStatus !== 'pass') {
    throw new AppError(
      409,
      'security_blocked',
      'This draft failed security checks and cannot be approved.',
    )
  }

  return {
    ...doc,
    status: input.decision === 'approve' ? 'approved' : 'rejected',
    revision: doc.revision + 1,
    updatedAt: now,
    decidedAt: now,
  }
}

export function improveDraftView(doc: ImproveDraftDoc): ImproveDraftView {
  return {
    id: doc._id,
    sourceSessionId: doc.sourceSessionId,
    revision: doc.revision,
    track: doc.track,
    target: doc.target,
    status: doc.status,
    title: doc.title,
    rationale: doc.rationale,
    evidence: doc.evidence,
    currentText: doc.currentText,
    proposedText: doc.proposedText,
    diff: doc.diff,
    stats: doc.stats,
    bloatWarning: doc.bloatWarning,
    recommendSkill: doc.recommendSkill,
    securityStatus: doc.securityStatus,
    securityReason: doc.securityReason,
    advisories: doc.advisories,
    contentDigest: doc.contentDigest,
    createdAt: doc.createdAt.toISOString(),
    decidedAt: doc.decidedAt ? doc.decidedAt.toISOString() : null,
  }
}
