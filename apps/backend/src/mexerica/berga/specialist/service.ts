import { AppError } from '@/lib/errors'
import { redisEnabled } from '@/lib/redis'

import { dispatchBerga } from '../dispatch'
import { assertMember } from '../dispatch-reads'
import { bergaRequests } from '../dispatch-store'

import { alreadyProposed, eligibleSpecialists, latestRequest, privateOrigin } from './eligibility'
import { matchSpecialist, safeExcerpt } from './match'
import {
  claimOnce,
  deliverOnce,
  digest,
  receipts,
  reserve,
  selectionId,
  suggestionChanged,
} from './store'

import type { Origin } from './eligibility'
import type { BergaScope } from '../marker'

type Choice = { id: string; botId: string; locale: string } & (
  { action: 'dismiss' } | { action: 'continue' } | { action: 'consult'; reviewed: string }
)

async function suggestion(scope: BergaScope, origin: Origin, locale: string) {
  const request = await latestRequest(scope, origin)

  if (!request || (await alreadyProposed(scope, origin, request.sentAt))) return
  const id = selectionId(scope, origin.sessionId, request.messageId, request.text)
  const bots = await eligibleSpecialists(scope, origin, locale)
  const match = matchSpecialist(request.text, bots)
  const target = match && bots.find(({ botId }) => botId === match.bot.botId)

  if (target) return { id, text: request.text, reason: match.reason, target }
}

/** One offer per request: an answered one keeps every later offer for that request quiet. */
export async function specialistView(scope: BergaScope, sessionId: string, locale: string) {
  await assertMember(scope)
  const origin = await privateOrigin(scope, sessionId)
  const request = origin && (await latestRequest(scope, origin))

  if (!request) return {}
  const receipt = await receipts().findOne({
    ...scope,
    _id: selectionId(scope, sessionId, request.messageId, request.text),
  })

  if (receipt?.done) return { answered: true }
  const match = await suggestion(scope, origin, locale)

  if (!match) return {}

  return {
    suggestion: {
      id: match.id,
      botId: match.target.botId,
      name: match.target.name,
      reason: match.reason,
      excerpt: match.text,
      consultationAvailable: redisEnabled(),
    },
  }
}

export const specialistDelivery = { consult: dispatchBerga }

/**
 * Only a consultation the person reviewed sends anything. Staying and continuing just record the
 * choice: the text of a continuation goes to the person's own draft and never enters this request.
 */
export async function answerSpecialist(scope: BergaScope, sessionId: string, choice: Choice) {
  await assertMember(scope)
  const origin = await privateOrigin(scope, sessionId)
  const latest = origin && (await latestRequest(scope, origin))

  if (!latest || selectionId(scope, sessionId, latest.messageId, latest.text) !== choice.id)
    throw suggestionChanged()
  const { id: _id, botId, action: decision } = choice
  const base = { ...scope, _id, sessionId, botId, decision, createdAt: new Date() }

  if (choice.action === 'dismiss') {
    await reserve({ ...base, done: true })

    return {}
  }
  const reviewedHash = choice.action === 'consult' ? digest(choice.reviewed) : undefined
  const previous = await receipts().findOne({ ...scope, _id })

  if (previous?.done && previous.decision === 'consult' && previous.reviewedHash === reviewedHash)
    return {}
  const match = await suggestion(scope, origin, choice.locale)

  if (match?.id !== _id || match.target.botId !== botId) throw suggestionChanged()
  if (choice.action === 'continue') {
    await claimOnce({ ...base, done: true })

    return {}
  }
  const { reviewed, locale } = choice

  if (!(await safeExcerpt(reviewed)))
    throw new AppError(
      400,
      'specialist_excerpt_invalid',
      'Review the request and remove links, account details and secrets.',
    )

  await deliverOnce(
    await reserve({ ...base, reviewedHash, done: false }),
    async (aboutToSend, notSent) => {
      const current = await privateOrigin(scope, sessionId)
      const verified = current && (await suggestion(scope, current, locale))

      if (!current || verified?.id !== _id || verified.target.botId !== botId)
        throw suggestionChanged()
      const turnKey = `specialist:${_id}`

      await aboutToSend()
      try {
        await specialistDelivery.consult(
          {
            ...scope,
            sessionId: current.bot.sessionId,
            originChannelId: current.channelId,
            locale,
          },
          turnKey,
          [{ botId, title: verified.target.name, prompt: reviewed }],
          undefined,
          { returnToOrigin: true },
        )
      } catch (cause) {
        // Refused before any request existed, such as at the limit of open requests: nothing was sent.
        if (
          cause instanceof AppError &&
          !(await bergaRequests().findOne({
            ...scope,
            originSessionId: current.bot.sessionId,
            turnKey,
          }))
        ) {
          await notSent()
          throw cause
        }
        // The request may already be running. Its key makes the same text safe to send again.
        throw new AppError(
          409,
          'specialist_unconfirmed',
          'Could not confirm the consultation. Keep the text and try again.',
          undefined,
          { cause },
        )
      }
    },
  )

  return {}
}
