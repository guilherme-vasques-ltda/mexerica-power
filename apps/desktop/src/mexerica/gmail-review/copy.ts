// What the Gmail review card says after a decision (MEP-805). Every text is fixed:
// nothing the server or the provider wrote is shown.
import { t } from '../../i18n'

import type { Refusal, ReviewReceipt, ReviewStatus } from './contract'

export type Notice = { tone: 'done' | 'warn' | 'error'; text: string }

/** Codes after which the email may have gone out: the card asks the server again. */
const UNSETTLED = new Set(['network', 'decision_unconfirmed'])
/** Codes that say plainly what happened; anything else leaves the result unknown. */
const KNOWN = new Set([
  'invalid_request',
  'payload_too_large',
  'invalid_field',
  'not_found',
  'expired',
  'already_decided',
  'revision_mismatch',
  'stale',
  'failed_before_send',
  'gmail_review_disabled',
  'session_required',
])

/** Whether a refused decision leaves the send in doubt, so its result must be read. */
export const mustTrack = (refusal: Refusal) =>
  UNSETTLED.has(refusal.code) || !KNOWN.has(refusal.code)

export const unknownNotice = (): Notice => ({
  tone: 'warn',
  text: t('Could not confirm the email was sent. Check Sent before trying again.'),
})

/** The final word on a review, from the server's own record of it. */
export function statusNotice(status: ReviewStatus | 'pending'): Notice {
  switch (status) {
    case 'sent':
      return { tone: 'done', text: t('Email sent.') }
    case 'rejected':
      return { tone: 'done', text: t('Rejected. Nothing was sent.') }
    case 'stale':
      return {
        tone: 'error',
        text: t('The account or the action changed. Nothing was sent. Ask for a new review.'),
      }
    case 'failed_before_send':
      return { tone: 'error', text: t('The account could not be checked. Nothing was sent.') }
    case 'expired':
      return { tone: 'error', text: t('This review expired. Nothing was sent. Ask for a new one.') }
    case 'pending':
      return { tone: 'warn', text: t('Nothing was sent. You can decide again.') }
    case 'executing':
      return { tone: 'warn', text: t('Checking the result…') }
    case 'unknown':
      return unknownNotice()
  }
}

/** A field the person can fix, shown next to it. */
export function fieldText(refusal: Refusal): string {
  if (refusal.field === 'edit' || refusal.problem === 'unchanged') {
    return t('Nothing was changed. Use Approve and send to send it as it is.')
  }
  if (refusal.field === 'subject') {
    return t('Check the subject: one line, up to 200 characters.')
  }
  if (refusal.field === 'body') {
    return t('Check the message: it cannot be empty or longer than 16 KB.')
  }

  return t('This email cannot be sent as it is. Nothing was sent.')
}

/** A refusal that settled the outcome: nothing was sent. */
export function refusalNotice(refusal: Refusal): Notice {
  switch (refusal.code) {
    case 'stale':
    case 'expired':
    case 'failed_before_send':
      return statusNotice(refusal.code)
    case 'already_decided':
      return { tone: 'warn', text: t('This email was already decided in another window.') }
    case 'revision_mismatch':
      return { tone: 'warn', text: t('This review changed. Check it again before deciding.') }
    case 'gmail_review_disabled':
      return { tone: 'error', text: t('Gmail review is turned off. Nothing was sent.') }
    case 'invalid_field':
      return { tone: 'error', text: fieldText(refusal) }
    default:
      return { tone: 'error', text: t('This email cannot be sent as it is. Nothing was sent.') }
  }
}

/** How long a settled receipt is shown again; an unknown one stays while the server keeps it. */
const RECENT_MS = 60 * 60_000

/** The newest outcome in this chat, as the server recorded it, if still worth showing. */
export function receiptNotice(receipts: ReviewReceipt[], nowMs: number): Notice | null {
  // By when it happened, not by list order.
  const latest = receipts.reduce<ReviewReceipt | undefined>(
    (best, receipt) => (best && Date.parse(best.at) >= Date.parse(receipt.at) ? best : receipt),
    undefined,
  )

  if (!latest) return null
  if (latest.status !== 'unknown' && nowMs - Date.parse(latest.at) > RECENT_MS) return null

  return statusNotice(latest.status)
}
