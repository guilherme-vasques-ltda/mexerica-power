import { DECISION_ID } from './project-decisions.ts'

import type { DecisionLink } from './project-decisions.ts'

// People-only E-mail preview, behind the server capability. No send operation.
export const FOLLOW_UP_UI = 'berga-email-follow-ups'
export const FOLLOW_UP_TOOL = 'berga_email_follow_up'
export type FollowUpIntent =
  | { action: 'list' }
  | {
      action: 'prepare'
      mode?: Mode
      localTime?: string
      timeZone?: string
      reference?: string
    }

export type Mode = 'mine' | 'reply' | 'approval'
type Target = { accountId: string; messageId: string }
type Current = Target & { version: string }
type Schedule = { mode: Mode; dueAt: string; timeZone: string; reference?: string }
export type StockTerms = { item: string; variant: string; minimum: number; expiresAt: string }
export type StockRecord = { revision: number; observedAt: string; available: number }
export type FollowUpAction =
  | (Current & {
      action: 'stockReply'
      sourceId: string
      episode: string
      revision: number
      token: string
      peer: string
      from: string
      subject: string
      text: string
    })
  | (Current & {
      action: 'stockNotice'
      sourceId: string
      token?: string
      choice: 'on' | 'off' | 'later' | 'dismiss'
      episode?: string
      revision?: number
    })
  | { action: 'list' }
  | (Current & { action: 'dismiss' | 'detail' | 'retry' })
  | (Current & { action: 'snooze'; until: string })
  | (Current & { action: 'stockSource'; sourceId: string })
  | (Current & { action: 'recordStock'; sourceId: string; revision: number; available: number })
  | (Target &
      Schedule & {
        action: 'save'
        sentConsent: true
        peer: string
        version?: string
        localTime?: string
        reviewedCheck?: string
        decisionLink?: DecisionLink | null
        stockCondition?: StockTerms | null
      })
export type FollowUpCard = Current &
  Schedule & {
    stockNotice?: {
      canPrepare?: boolean
      canSave?: boolean
      enabled: boolean
      token?: string
      proof?: {
        episode: string
        revision: number
        available: number
        observedAt: string
        peer: string
      }
    }
    address: string
    state: 'pending' | 'review' | 'scheduled' | 'unavailable' | 'paused'
    peer?: string
    excerpt?: string
    nextAt: string
    checkedAt?: string
    linkedDecision?: DecisionLink
    decisionNeedsReview?: boolean
    stockCondition?: StockTerms & { sourceId: string }
  }
export function followUpRequest(body: FollowUpAction) {
  const safe = (value: string, max: number) => {
    if (typeof value !== 'string' || !value || value.length > max)
      throw new Error('Invalid mail request')

    return value
  }

  if (body.action === 'list') return { action: body.action }
  const target = { accountId: safe(body.accountId, 64), messageId: safe(body.messageId, 32) }

  if (body.action === 'dismiss' || body.action === 'retry' || body.action === 'detail')
    return { ...target, action: body.action, version: safe(body.version, 64) }
  if (body.action === 'snooze')
    return {
      ...target,
      action: body.action,
      version: safe(body.version, 64),
      until: safe(body.until, 40),
    }
  if (body.action === 'stockReply') {
    return {
      ...target,
      action: body.action,
      sourceId: safe(body.sourceId, 64),
      version: safe(body.version, 64),
      episode: safe(body.episode, 64),
      token: safe(body.token, 64),
      revision: body.revision,
      peer: safe(body.peer, 254),
      from: safe(body.from, 254),
      subject: body.subject,
      text: safe(body.text, 4000),
    }
  }
  if (body.action === 'stockNotice') {
    return {
      ...target,
      version: safe(body.version, 64),
      action: body.action,
      sourceId: safe(body.sourceId, 64),
      choice: body.choice,
      token: body.token,
      episode: body.episode,
      revision: body.revision,
    }
  }
  if (body.action === 'stockSource' || body.action === 'recordStock') {
    const source = { ...target, version: safe(body.version, 64), sourceId: safe(body.sourceId, 64) }

    if (body.action === 'stockSource') return { ...source, action: body.action }
    if (!Number.isSafeInteger(body.revision) || body.revision < 0)
      throw new Error('Invalid stock revision')

    return {
      ...source,
      action: body.action,
      revision: body.revision,
      available: stockQuantity(body.available, 0),
    }
  }
  if (
    body.action !== 'save' ||
    !body.sentConsent ||
    !['mine', 'reply', 'approval'].includes(body.mode)
  )
    throw new Error('Invalid mail request')

  const link = body.mode === 'approval' ? undefined : body.decisionLink
  const stock = body.stockCondition

  if (stock !== undefined && body.mode !== 'mine') throw new Error('Invalid stock condition')

  if (
    link &&
    (!DECISION_ID.test(link.projectId) ||
      !DECISION_ID.test(link.decisionId) ||
      !Number.isSafeInteger(link.version) ||
      link.version < 1)
  )
    throw new Error('Invalid project decision')

  return {
    ...target,
    action: body.action,
    ...(link !== undefined
      ? {
          decisionLink: link && {
            projectId: link.projectId,
            decisionId: link.decisionId,
            version: link.version,
          },
        }
      : {}),
    mode: body.mode,
    peer: safe(body.peer, 254),
    dueAt: safe(body.dueAt, 40),
    timeZone: safe(body.timeZone, 80),
    ...(body.localTime === undefined ? {} : { localTime: safe(body.localTime, 16) }),
    sentConsent: true,
    ...(body.reviewedCheck === undefined ? {} : { reviewedCheck: safe(body.reviewedCheck, 64) }),
    ...(body.version === undefined ? {} : { version: safe(body.version, 64) }),
    ...(body.mode === 'approval' ? { reference: safe(body.reference ?? '', 16) } : {}),
    ...(stock === undefined
      ? {}
      : {
          stockCondition: stock && {
            item: safe(stock.item.trim(), 80),
            variant: safe(stock.variant.trim(), 80),
            minimum: stockQuantity(stock.minimum, 1),
            expiresAt: safe(stock.expiresAt, 40),
          },
        }),
  }
}

export function stockQuantityValid(value: number, minimum: number) {
  return Number.isInteger(value) && value >= minimum && value <= 1_000_000
}

function stockQuantity(value: number, minimum: number) {
  if (!stockQuantityValid(value, minimum)) throw new Error('Invalid stock quantity')

  return value
}
