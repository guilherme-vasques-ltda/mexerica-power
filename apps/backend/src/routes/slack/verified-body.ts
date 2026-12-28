import { AppError } from '@/lib/errors'
import { canVerifySlackRequests, verifySlackSignature } from '@/lib/slack/api'

import type { Context } from 'hono'

/** The raw body of a webhook, once its Slack signature checks out. */
export async function readVerifiedSlackBody(c: Context): Promise<string> {
  if (!canVerifySlackRequests()) {
    throw new AppError(503, 'slack_not_configured', 'SLACK_SIGNING_SECRET is not configured')
  }

  const rawBody = await c.req.text()
  const valid = verifySlackSignature(
    rawBody,
    c.req.header('X-Slack-Request-Timestamp'),
    c.req.header('X-Slack-Signature'),
  )

  if (!valid) throw new AppError(401, 'invalid_signature', 'Invalid Slack signature')

  return rawBody
}
