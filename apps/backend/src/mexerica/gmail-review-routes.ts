// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The owner's side of the Gmail review (MEP-805), under /agent: list and read the
// proposals of their own live conversation, and decide one. Only a person signed in
// with a session may call these: no CLI token (personal ones included), agent token,
// agent run or shared viewer. Another scope reads as not found.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { LIMITS } from './approval-edit'
import { gmailReviewEnabled, liveGmailReviewService } from './gmail-review-live'
import { liveConversationScope } from './gmail-review-scope'
import { gmailReviewStore } from './gmail-review-store'
import { readCappedBody } from './strict-json'

import type { GmailReviewService } from './gmail-review-service'
import type { GmailReview, GmailReviewStore, ReviewScope } from './gmail-review-store'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Ctx = Context<{ Variables: AuthVariables }>

export type ReviewRouteDeps = {
  /** The owner's scope in this live conversation of their team, or null. */
  conversationScope: (c: Ctx, userId: string, sessionId: string) => Promise<ReviewScope | null>
  store: Pick<GmailReviewStore, 'listPending' | 'listReceipts' | 'get'>
  service: Pick<GmailReviewService, 'decide'>
  enabled: () => boolean
  now: () => number
}

const liveDeps: ReviewRouteDeps = {
  conversationScope: liveConversationScope,
  store: gmailReviewStore,
  service: liveGmailReviewService,
  enabled: gmailReviewEnabled,
  now: () => Date.now(),
}

const ID = /^[A-Za-z0-9-]{1,64}$/u
const CURSOR = /^[A-Za-z0-9_-]{1,200}$/u
/** The reasons a receipt may show; anything else reads as its status. */
const SAFE_CODES = new Set([
  'rejected',
  'sent',
  'stale',
  'expired',
  'unknown',
  'failed_before_send',
  'check_unavailable',
  'execution_budget',
  'execution_deadline',
  'provider_refused',
])

/** Fixed texts: a refusal never echoes the request or a provider's words. */
const OUTCOME_TEXT = {
  invalid_request: 'The decision is not valid. Nothing was sent.',
  payload_too_large: 'The decision is too large. Nothing was sent.',
  invalid_field: 'A field is not accepted. Nothing was sent.',
  not_found: 'Not found',
  expired: 'This review expired. Nothing was sent. Ask for a new one.',
  already_decided: 'This review was already decided.',
  revision_mismatch: 'This review changed. Nothing was sent. Look at it again.',
  stale: 'The account or the action changed. Nothing was sent. Ask for a new review.',
  failed_before_send: 'The account could not be checked. Nothing was sent.',
  decision_unconfirmed: 'The decision could not be confirmed. Nothing was sent by this request.',
  client_upgrade_required:
    'Update Mexerica Desktop to review messages with a provenance footer. Nothing was sent.',
} satisfies Record<string, string>
const outcomeText = (code: string) =>
  Object.hasOwn(OUTCOME_TEXT, code)
    ? OUTCOME_TEXT[code as keyof typeof OUTCOME_TEXT]
    : 'Nothing was sent.'

const pendingView = (review: GmailReview) => ({
  approvalId: review._id,
  kind: review.kind,
  revision: review.revision,
  expiresAt: review.expiresAt.toISOString(),
  from: review.from,
  to: review.content?.to ?? '',
  ...(review.recipientSource ? { recipientSource: review.recipientSource } : {}),
  subject: review.content?.subject ?? '',
  body: review.content?.body ?? '',
  ...(review.provenanceStamp ? { provenanceStamp: review.provenanceStamp } : {}),
  status: 'pending' as const,
})

function receiptView(review: GmailReview, nowMs: number) {
  const lapsed = review.status === 'pending' && review.expiresAt.getTime() <= nowMs
  const status = lapsed ? 'expired' : review.status
  const at = lapsed ? review.expiresAt : (review.finishedAt ?? review.decidedAt ?? review.createdAt)

  return {
    approvalId: review._id,
    status,
    at: at.toISOString(),
    code: review.reason && SAFE_CODES.has(review.reason) ? review.reason : status,
  }
}

const showable = (review: GmailReview, nowMs: number) =>
  review.status === 'pending' && review.expiresAt.getTime() > nowMs && review.content
const supportsProvenanceFooter = (c: Ctx) => c.req.query('provenanceFooter') === '1'

export function createGmailReviewRoutes(deps: ReviewRouteDeps = liveDeps) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  /** A person's own sign-in session, never a token that acts for them. */
  async function scopeOf(c: Ctx): Promise<ReviewScope> {
    c.header('Cache-Control', 'no-store')
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'Sign in on this device to review this message')
    }
    const scope = await deps.conversationScope(c, c.get('userId'), c.req.param('sessionId') ?? '')

    if (!scope) throw new AppError(404, 'not_found', 'Conversation not found')

    return scope
  }

  routes.get('/conversations/:sessionId/gmail-reviews', async (c) => {
    const scope = await scopeOf(c)
    const cursor = c.req.query('cursor')

    if (cursor !== undefined && !CURSOR.test(cursor)) {
      throw new AppError(400, 'invalid_request', 'Invalid cursor')
    }
    const enabled = deps.enabled()
    const now = deps.now()
    const page = enabled
      ? await deps.store.listPending(scope, { limit: 20, ...(cursor ? { cursor } : {}) })
      : { items: [], nextCursor: null }
    const receipts = await deps.store.listReceipts(scope, 20)
    const pending = page.items.filter((review) => showable(review, now))
    const hasStamped = pending.some((review) => Boolean(review.provenanceStamp))

    return c.json({
      version: hasStamped ? 2 : 1,
      enabled,
      pending: pending.map(pendingView),
      nextCursor: page.nextCursor,
      receipts: receipts.map((review) => receiptView(review, now)),
    })
  })

  routes.get('/conversations/:sessionId/gmail-reviews/:approvalId', async (c) => {
    const scope = await scopeOf(c)
    const id = c.req.param('approvalId')
    const review = ID.test(id) ? await deps.store.get(scope, id) : null

    if (!review) throw new AppError(404, 'not_found', 'Not found')
    const now = deps.now()

    if (deps.enabled() && showable(review, now)) {
      if (review.provenanceStamp && !supportsProvenanceFooter(c)) {
        throw new AppError(409, 'client_upgrade_required', OUTCOME_TEXT.client_upgrade_required)
      }

      return c.json(pendingView(review))
    }

    return c.json(receiptView(review, now))
  })

  routes.post('/conversations/:sessionId/gmail-reviews/:approvalId/decision', async (c) => {
    const scope = await scopeOf(c)
    const id = c.req.param('approvalId')

    if (!ID.test(id)) throw new AppError(404, 'not_found', 'Not found')
    if (!deps.enabled()) {
      throw new AppError(
        409,
        'gmail_review_disabled',
        'Gmail review is turned off. Nothing was sent.',
      )
    }
    const raw = await readCappedBody(c.req.raw, LIMITS.decisionBytes)

    if (!raw) throw new AppError(413, 'payload_too_large', OUTCOME_TEXT.payload_too_large)
    const result = await deps.service.decide(scope, id, raw, {
      supportsProvenanceFooter: supportsProvenanceFooter(c),
    })

    if (result.status === 200) return c.json(result.body)
    const { code, ...details } = result.body as { code: string } & Record<string, unknown>

    throw new AppError(
      result.status,
      code,
      outcomeText(code),
      Object.keys(details).length ? details : undefined,
    )
  })

  return routes
}
