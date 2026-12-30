// POST /agent/chat with `sendOnce: true` (MEP-725): the message runs once however many times it
// arrives, and the answer is 202 only when it is stored or queued. Announced as `offlineSend` on
// /agent/mexerica-queue/capabilities; an app never sends the field to a server without it.
import { sentContentHash } from '@/lib/agent/sent-content-hash'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { fromSignedInApp } from '@/mexerica/berga/guard'

import { messageStored, takeDelivery } from './store'

import type { ReceiptScope } from './store'
import type { AuthVariables } from '@/middleware/auth'
import type { UIMessage } from 'ai'
import type { Context, MiddlewareHandler } from 'hono'

const STORED_WITHIN_MS = 15_000
const POLL_MS = 150
const ID = /^[\w-]{1,128}$/

/** What /agent/mexerica-queue/capabilities says about sends an app kept while offline. */
export const OFFLINE_SEND_CAPABILITY = { version: 1, resumeUploads: true } as const

type AppContext = Context<{ Variables: AuthVariables }>

/** The fields of a chat body this door reads. */
type OnceBody = {
  id?: unknown
  teamId?: string
  sendOnce?: boolean
  messages: UIMessage[]
  resume?: boolean
  resumeReason?: string
  continueAfterInterruption?: boolean
  decisionReplyTo?: unknown
}

type Deps = {
  enabled: () => boolean
  storedWithinMs: number
  stored: (scope: ReceiptScope) => Promise<boolean>
}

const live: Deps = {
  enabled: () => config.mexericaOfflineSend,
  storedWithinMs: STORED_WITHIN_MS,
  stored: messageStored,
}

async function storedSoon(scope: ReceiptScope, { stored, storedWithinMs }: Deps) {
  for (const until = Date.now() + storedWithinMs; ;) {
    if (await stored(scope)) return true
    if (Date.now() >= until) return false
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

/** `teamOf`: the team the body names, only when the caller is in it. */
export function sendOnce(
  teamOf: (c: AppContext, teamId?: string) => Promise<string | undefined>,
  overrides: Partial<Deps> = {},
): MiddlewareHandler<{ Variables: AuthVariables }> {
  const deps = { ...live, ...overrides }

  return async (c, next) => {
    // Unreadable JSON is the route's own refusal.
    const body = await c.req.json<OnceBody>().catch(() => null)

    if (c.req.method !== 'POST' || body?.sendOnce !== true) return next()
    const message = Array.isArray(body.messages) ? body.messages[0] : undefined

    if (!deps.enabled() || !fromSignedInApp(c))
      throw new AppError(409, 'send_once_unavailable', 'This server cannot confirm this message')
    if (
      typeof body.id !== 'string' ||
      !ID.test(body.id) ||
      body.messages.length !== 1 ||
      message?.role !== 'user' ||
      typeof message.id !== 'string' ||
      !ID.test(message.id) ||
      body.resume ||
      body.resumeReason ||
      body.continueAfterInterruption ||
      body.decisionReplyTo !== undefined
    )
      throw new AppError(400, 'invalid_request', 'Only one new message can be sent this way')
    const teamId = await teamOf(c, body.teamId)

    if (!teamId) throw new AppError(400, 'invalid_request', 'A message needs its team')
    const scope = {
      teamId,
      actorUserId: c.get('userId'),
      sessionId: body.id,
      messageId: message.id,
      contentHash: sentContentHash(c.get('userId'), message.parts, message.metadata),
    }
    const accepted = () => c.json({ status: 'accepted', messageId: scope.messageId }, 202)
    const delivery = await takeDelivery(scope)

    if (delivery === 'accepted') return accepted()
    if (delivery === 'busy')
      throw new AppError(409, 'send_in_progress', 'This message is still being received')
    try {
      await next()
    } catch (error) {
      await delivery.release()
      throw error
    }
    if (c.res.status === 202) {
      await delivery.accept()
      c.res = undefined
      c.res = accepted()

      return
    }
    if (!c.res.ok) {
      await delivery.release()

      return
    }
    // The turn started and goes on without this reader; what counts is that the message is kept.
    void c.res.body?.cancel().catch(() => {})
    if (!(await storedSoon(scope, deps)))
      throw new AppError(503, 'send_unconfirmed', 'This message is still being received')
    await delivery.accept()
    c.res = undefined
    c.res = accepted()
  }
}
