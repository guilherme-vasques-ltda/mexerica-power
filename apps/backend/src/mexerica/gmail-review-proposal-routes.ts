// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// POST /teams/:teamId/composio/gmail-reviews (MEP-805): the agent's conversation
// token proposes a new Gmail message for its owner to review. Nothing is sent here;
// the answer carries no message text, only the proposal's id, status and deadline.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { LIMITS } from './approval-edit'
import { formatProvenanceStamp, resolveProvenanceForClaims } from './connector-provenance'
import { gmailReviewEnabled, liveGmailReviewService } from './gmail-review-live'
import { ownerClaims } from './personal-owner-access'
import { readCappedBody, readStrictJsonObject } from './strict-json'

import type { GmailReviewService } from './gmail-review-service'

const proposalSchema = z
  .object({
    requestId: z.string().uuid(),
    connectionId: z.string().min(1).max(40).optional(),
    recipient_email: z.string(),
    subject: z.string(),
    body: z.string(),
  })
  .strict()

export type ProposalRouteDeps = {
  claims: typeof ownerClaims
  service: Pick<GmailReviewService, 'propose'>
  enabled: () => boolean
  provenance?: typeof resolveProvenanceForClaims
}

const liveDeps: ProposalRouteDeps = {
  claims: ownerClaims,
  service: liveGmailReviewService,
  enabled: gmailReviewEnabled,
  provenance: resolveProvenanceForClaims,
}

export function createGmailReviewProposalRoutes(deps: ProposalRouteDeps = liveDeps) {
  const routes = new Hono()

  routes.post('/', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!deps.enabled()) {
      throw new AppError(404, 'gmail_review_disabled', 'Gmail review is not enabled on this server')
    }
    const raw = await readCappedBody(c.req.raw, LIMITS.decisionBytes)

    if (!raw) throw new AppError(413, 'payload_too_large', 'The message is too large')
    const read = readStrictJsonObject(raw, { maxBytes: LIMITS.decisionBytes, maxDepth: 1 })

    if (!read.ok) throw new AppError(400, 'invalid_request', 'The request is not valid')
    const parsed = proposalSchema.safeParse(read.value)

    if (!parsed.success) throw new AppError(400, 'invalid_request', 'The request is not valid')
    const input = parsed.data
    const claims = await deps.claims(
      c.req.header('Authorization') ?? '',
      'gmail',
      input.connectionId,
    )

    if (c.req.param('teamId') !== claims.tid) {
      throw new AppError(404, 'not_found', 'Not found')
    }
    if (!claims.jti) throw new AppError(403, 'forbidden', 'This token cannot propose a review')
    const provenance = await (deps.provenance ?? resolveProvenanceForClaims)(claims)
    const provenanceStamp = formatProvenanceStamp(provenance, 'text') ?? undefined
    const created = await deps.service.propose({
      origin: {
        sub: claims.sub,
        own: claims.own,
        sid: claims.sid,
        tid: claims.tid,
        hum: claims.hum === true,
        jti: claims.jti,
        iat: claims.iat,
        exp: claims.exp,
        ori: claims.ori,
      },
      selection: input.connectionId ?? null,
      requestId: input.requestId,
      mail: { to: input.recipient_email, subject: input.subject, body: input.body },
      ...(provenanceStamp ? { provenanceStamp } : {}),
    })

    return c.json(
      {
        approvalId: created.approvalId,
        status: created.status,
        expiresAt: created.expiresAt.toISOString(),
      },
      202,
    )
  })

  return routes
}
