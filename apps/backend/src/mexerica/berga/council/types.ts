import { z } from 'zod'

export type CouncilScope = { teamId: string; userId: string }

export const councilId = z.string().regex(/^[\w.:-]{1,128}$/u)
const text = (max: number) => z.string().trim().min(1).max(max)
const distinct = (items: string[]) =>
  new Set(items.map((item) => item.normalize('NFKC').toLowerCase())).size === items.length

const participantIds = z.array(councilId).length(2).refine(distinct)
const briefing = {
  question: text(1200),
  options: z.array(text(350)).min(2).max(5).refine(distinct),
  facts: z.array(text(700)).max(10),
  constraints: z.array(text(500)).max(8),
  participantIds: participantIds.optional(),
  locale: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,35}$/u)
    .optional(),
}

export const councilVersion = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const inviteTarget = z.object({ sessionId: councilId, questionId: councilId }).strict()
export const councilInvite = inviteTarget.extend({
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
})
export type CouncilInvite = z.infer<typeof councilInvite>
export const councilDraft = z
  .object({
    originSessionId: councilId,
    decisionId: councilId,
    invite: councilInvite.optional(),
    ...briefing,
  })
  .strict()
const reviewedPair = {
  participantIds,
  previewToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
}

export const councilConfirmation = councilDraft.extend(reviewedPair)
export const councilRevision = z
  .object({ version: councilVersion, ...briefing, ...reviewedPair })
  .strict()
export type CouncilDraft = z.infer<typeof councilDraft>
export type CouncilConfirmation = z.infer<typeof councilConfirmation>

const marginCriterion = z
  .object({
    kind: z.literal('margin').optional(),
    question: text(700),
    source: text(300),
    minimumMarginCents: z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000),
  })
  .strict()
const comparisonValue = z.number().min(-1_000_000_000_000).max(1_000_000_000_000)

export const councilCriterion = z.union([
  marginCriterion,
  z
    .object({
      kind: z.literal('threshold'),
      question: text(700),
      source: text(300),
      metric: text(200),
      unit: text(40),
      operator: z.enum(['gte', 'lte']),
      threshold: comparisonValue,
    })
    .strict(),
])
const amount = z.number().int().nonnegative().max(1_000_000_000)

export const councilObservation = z.union([
  z
    .object({ units: amount.max(1_000_000), unitRevenueCents: amount, unitCostCents: amount })
    .strict(),
  z.object({ value: comparisonValue }).strict(),
  z.object({ reason: z.enum(['missing', 'access_denied', 'stale', 'interrupted']) }).strict(),
])

export type CouncilCriterion = z.infer<typeof councilCriterion>
export type CouncilObservation = z.infer<typeof councilObservation>
export type CouncilEvidence = {
  criterion: CouncilCriterion
  agreedAt: string
  observation?: CouncilObservation
  observedAt?: string
  status: 'pending' | 'calculated' | 'reported' | 'not_verified'
  marginCents?: number
  meetsMinimum?: boolean
}

export const opinionSchema = z
  .object({
    proposal: text(1000),
    alternative: text(1000),
    assumption: text(1000),
    test: text(1000),
  })
  .strict()
export const critiqueSchema = z.object({ blindSpot: text(1200), objection: text(1200) }).strict()
export const replySchema = z
  .object({ position: z.enum(['kept', 'changed']), reason: text(1200) })
  .strict()
export const resultSchema = z
  .object({
    recommendation: text(1000),
    decisiveFact: text(1000),
    objection: text(1000),
    changeCondition: text(1000),
  })
  .strict()

export type CouncilOpinion = z.infer<typeof opinionSchema>
export type CouncilCritique = z.infer<typeof critiqueSchema>
export type CouncilReply = z.infer<typeof replySchema>
export type CouncilResult = z.infer<typeof resultSchema>
export type CouncilParticipant = { botId: string; name: string; summary: string; model: string }
export type CouncilBudget = { maxCalls: number; durationMs: number; cost: 'unavailable' }
export const COUNCIL_BUDGET: CouncilBudget = {
  maxCalls: 4,
  durationMs: 10 * 60_000,
  cost: 'unavailable',
}
export type CouncilStage = 'opinion_a' | 'opinion_b' | 'critic' | 'reply_a' | 'reply_b' | 'judge'
export const OPEN_STATUSES = ['queued', 'running', 'paused', 'awaiting_evidence'] as const
export type CouncilStatus =
  (typeof OPEN_STATUSES)[number] | 'completed' | 'partial' | 'failed' | 'stopped' | 'expired'

type CouncilPair<T> = { a?: T; b?: T }

export type CouncilRound = {
  version: number
  mode: 'standard' | 'review'
  status: CouncilStatus
  draft: Omit<CouncilDraft, 'originSessionId' | 'decisionId' | 'participantIds' | 'invite'>
  participants: CouncilParticipant[]
  routeId: string
  routeStamp?: string
  createdAt: Date
  statusSince: Date
  deadlineAt: Date
  attempts: CouncilStage[]
  claim?: { stage: CouncilStage; token: string; leaseUntil: Date }
  opinions: CouncilPair<CouncilOpinion>
  critique?: CouncilCritique
  replies?: CouncilPair<CouncilReply>
  result?: CouncilResult
  evidence?: CouncilEvidence
  interruptionUnconfirmed: boolean
}

export type CouncilDocument = CouncilScope & {
  journal?: import('../decision/policy').Journal
  _id: string
  originSessionId: string
  decisionId: string
  sequence: number
  invite?: CouncilInvite
  participantBotIds: string[]
  current: CouncilRound
  previous: CouncilRound[]
}

export type CouncilRequest = Pick<CouncilDocument, 'originSessionId' | 'decisionId' | 'invite'> &
  Pick<CouncilDraft, 'question' | 'options' | 'facts' | 'constraints'> &
  Pick<
    CouncilRound,
    | 'version'
    | 'mode'
    | 'status'
    | 'opinions'
    | 'critique'
    | 'replies'
    | 'result'
    | 'evidence'
    | 'participants'
    | 'interruptionUnconfirmed'
  > & {
    id: string
    budget: CouncilBudget
    reviewBudget: CouncilBudget
    callsUsed: number
    createdAt: string
    statusSince: string
    deadlineAt: string
    stage?: CouncilStage
    missing: CouncilStage[]
    reviewDue?: boolean
    sharedModel: boolean
  }
