import { z } from 'zod'

import { validTimeZone } from '../berga/brief-policy'

import { stockConditionBody, stockRecordBody } from './follow-up-stock-policy'

import type { StockCondition } from './follow-up-stock-policy'
import type { NoticeChoice } from './stock-notice'

const linkID = z.string().regex(/^[a-f0-9-]{36}$/u)
const decisionLink = z
  .object({ projectId: linkID, decisionId: linkID, version: z.number().int().positive().safe() })
  .strict()

export type DecisionLink = z.infer<typeof decisionLink>

export const gmailId = /^[a-f0-9]{1,32}$/u
const origin = { accountId: z.string().uuid(), messageId: z.string().regex(gmailId) }
const existing = { ...origin, version: z.string().uuid() }
const date = z.string().datetime()
const shared = {
  ...origin,
  version: z.string().uuid().optional(),
  sentConsent: z.literal(true),
  reviewedCheck: z.string().uuid().optional(),
  dueAt: date,
  localTime: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u)
    .optional(),
  timeZone: z.string().max(80).refine(validTimeZone),
  peer: z.string().email().max(254).toLowerCase(),
}

export const followUpBody = z.union([
  z
    .object({
      ...existing,
      action: z.literal('stockReply'),
      sourceId: z.string().uuid(),
      episode: z.string().uuid(),
      token: z.string().uuid(),
      revision: z.number().int().positive(),
      peer: z.string().email(),
      from: z.string().email(),
      subject: z.string().max(998),
      text: z.string().trim().min(1).max(4000),
    })
    .strict(),
  z
    .object({
      ...existing,
      action: z.literal('stockNotice'),
      sourceId: z.string().uuid(),
      token: z.string().uuid().optional(),
      choice: z.enum(['on', 'off', 'later', 'dismiss']),
      episode: z.string().uuid().optional(),
      revision: z.number().int().positive().optional(),
    })
    .strict(),
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('dismiss'), ...existing }).strict(),
  z.object({ action: z.literal('retry'), ...existing }).strict(),
  z.object({ action: z.literal('detail'), ...existing }).strict(),
  z.object({ action: z.literal('snooze'), ...existing, until: date }).strict(),
  z.object({ action: z.literal('stockSource'), ...existing, sourceId: z.string().uuid() }).strict(),
  z.object({ action: z.literal('recordStock'), ...existing, ...stockRecordBody }).strict(),
  z
    .object({
      action: z.literal('save'),
      ...shared,
      mode: z.literal('mine'),
      decisionLink: decisionLink.nullable().optional(),
      stockCondition: stockConditionBody.nullable().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('save'),
      ...shared,
      mode: z.literal('reply'),
      decisionLink: decisionLink.nullable().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('save'),
      ...shared,
      mode: z.literal('approval'),
      reference: z.string().regex(/^\d{1,16}$/u),
    })
    .strict(),
])
export type FollowUpAction = z.infer<typeof followUpBody>
export type FollowUpState = { followUps?: FollowUp[]; followUpVersion?: string }
export type FollowUp = {
  preparedEpisode?: string
  preparedDraft?: string
  noticeChoice?: NoticeChoice
  messageId: string
  threadId: string
  version: string
  consent: number
  mode: 'mine' | 'reply' | 'approval'
  reference?: string
  dueAt: string
  timeZone: string
  nextAt: string
  checkAt?: Date
  checkedAt?: string
  checkVersion?: string
  decisionLink?: DecisionLink
  deadlineEvidence?: string[]
  deadlineVersion?: string
  acceptedDeadlines?: string[]
  stockCondition?: StockCondition
  state?: 'pending' | 'review' | 'unavailable'
  failures?: number
  lease?: { id: string; until: Date }
}
