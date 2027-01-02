// Slack's deliveries for the personal Inbox, on an app of its own with its own signing secret.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { verifySlackSignature } from '@/lib/slack/api/client'

import { configuredProvider } from '../availability'

import { handleSlackDelivery } from './events'

import type { SlackEnvelope } from './events'
import type { InboxDeps } from '../types'

const MAX_BODY_BYTES = 256 * 1024

export function createSlackInboxEvents(
  deps: InboxDeps & { onWork?: (work: Promise<void>) => void } = {},
) {
  const routes = new Hono()

  routes.post(
    '/events',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) =>
        c.json({ error: { code: 'payload_too_large', message: 'Request body is too large' } }, 413),
    }),
    async (c) => {
      if (!configuredProvider('slack')) {
        throw new AppError(404, 'personal_inbox_unavailable', 'Not available on this server')
      }
      const rawBody = await c.req.text()
      const signed = verifySlackSignature(
        rawBody,
        c.req.header('X-Slack-Request-Timestamp'),
        c.req.header('X-Slack-Signature'),
        // Never absent: that would fall back to the Agents' app secret.
        config.mexericaPersonalInbox.slack.signingSecret ?? '',
      )

      if (!signed) throw new AppError(401, 'invalid_signature', 'Invalid Slack signature')
      let envelope: SlackEnvelope

      try {
        envelope = JSON.parse(rawBody) as SlackEnvelope
      } catch {
        throw new AppError(400, 'invalid_request', 'Not a Slack delivery')
      }
      if (envelope?.type === 'url_verification')
        return c.text(typeof envelope.challenge === 'string' ? envelope.challenge : '')
      if (envelope?.type === 'event_callback' || envelope?.type === 'app_rate_limited') {
        // Slack repeats a delivery that is not answered within seconds: answer, then work.
        const work = handleSlackDelivery(envelope, deps).catch((error: unknown) => {
          logError('mexerica.personal_inbox.slack.event', error)
        })

        deps.onWork?.(work)
      }

      return c.json({ ok: true })
    },
  )

  return routes
}
