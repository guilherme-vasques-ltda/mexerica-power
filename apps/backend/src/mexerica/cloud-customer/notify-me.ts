import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { db } from '@/lib/db'
import { EmailRateLimitError, escapeHtml, InvalidRecipientError, sendEmail } from '@/lib/email'
import { logEvent } from '@/lib/observability'
import { normalizeLanguage } from '@/mexerica/error-copy'
import { WEB_APP_URL } from '@/mexerica/product-urls'

import { currentAdministrators } from './administrators'
import emailCopyJson from './email-copy.json'

import { offerAvailable } from '../cloud-stock/machines'
import { STOCK_OFFER } from '../cloud-stock/store'

import type { SendEmailInput } from '@/lib/email'

export const CLOUD_NOTIFY_ME = 'mexerica_cloud_notify_me'
const LEASE_MS = 60_000
const RETRY_MS = 120_000
const addressSchema = z.email().max(254)

type EmailCopy = {
  availableTitle: string
  availableBody: string
  openLink: string
  retentionStartedTitle: string
  retentionEndingTitle: string
  retentionBody: string
}
const emailCopy = emailCopyJson as Record<string, EmailCopy>

export type CloudNotifyMe = {
  _id: string
  teamId: string
  userId: string
  offerId: string
  createdAt: Date
  notifiedAt?: Date
  sendingUntil?: Date
  sendingToken?: string
  retryAfter?: Date
  failedAt?: Date
}

export const cloudNotifyMe = () => db().collection<CloudNotifyMe>(CLOUD_NOTIFY_ME)

let indexes: Promise<unknown> | undefined

export function ensureCloudNotifyMeIndexes() {
  indexes ??= cloudNotifyMe()
    .createIndex({ userId: 1, offerId: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export async function requestCloudNotifyMe(teamId: string, userId: string, now = new Date()) {
  await ensureCloudNotifyMeIndexes()
  await cloudNotifyMe().deleteOne({
    userId,
    offerId: STOCK_OFFER.id,
    $or: [{ notifiedAt: { $exists: true } }, { failedAt: { $exists: true } }],
  })
  const result = await cloudNotifyMe().updateOne(
    { userId, offerId: STOCK_OFFER.id },
    {
      $set: { teamId },
      $setOnInsert: { _id: randomUUID(), userId, offerId: STOCK_OFFER.id, createdAt: now },
    },
    { upsert: true },
  )

  return { subscribed: true, created: result.upsertedCount === 1 }
}

/** Whether this person still waits for an e-mail about this team. */
export async function waitingForCloudMachine(teamId: string, userId: string) {
  const row = await cloudNotifyMe().findOne(
    {
      userId,
      teamId,
      offerId: STOCK_OFFER.id,
      notifiedAt: { $exists: false },
      failedAt: { $exists: false },
    },
    { projection: { _id: 1 } },
  )

  return row !== null
}

export async function removeCloudNotifyMe(userId: string) {
  const result = await cloudNotifyMe().deleteOne({ userId, offerId: STOCK_OFFER.id })

  return { subscribed: false, removed: result.deletedCount === 1 }
}

function availabilityEmail(language: string | null, url: string) {
  const copy = emailCopy[normalizeLanguage(language) ?? 'en']!
  const title = copy.availableTitle
  const body = copy.availableBody
  const link = copy.openLink
  const safeUrl = escapeHtml(url)

  return {
    subject: title,
    text: `${body}\n\n${link}: ${url}`,
    html: `<p>${escapeHtml(body)}</p><p><a href="${safeUrl}">${escapeHtml(link)}</a></p>`,
  }
}

export async function notifyAvailableCloudMachines(
  now = new Date(),
  deps: {
    available?: typeof offerAvailable
    send?: (input: SendEmailInput) => Promise<void>
  } = {},
) {
  await ensureCloudNotifyMeIndexes()
  const waiting = await cloudNotifyMe()
    .find({ offerId: STOCK_OFFER.id, notifiedAt: { $exists: false }, failedAt: { $exists: false } })
    .sort({ createdAt: 1 })
    .limit(100)
    .toArray()

  if (!waiting.length || !(await (deps.available ?? offerAvailable)(now)))
    return { checked: 0, failed: [] as string[] }

  const failed: string[] = []

  for (const row of waiting) {
    const token = randomUUID()
    const claimed = await cloudNotifyMe().findOneAndUpdate(
      {
        _id: row._id,
        notifiedAt: { $exists: false },
        failedAt: { $exists: false },
        $and: [
          { $or: [{ retryAfter: { $exists: false } }, { retryAfter: { $lte: now } }] },
          {
            $or: [{ sendingUntil: { $exists: false } }, { sendingUntil: { $lte: now } }],
          },
        ],
      },
      { $set: { sendingUntil: new Date(now.getTime() + LEASE_MS), sendingToken: token } },
      { returnDocument: 'after' },
    )

    if (!claimed) continue
    try {
      const account = (await currentAdministrators(row.teamId)).find(
        ({ userId }) => userId === row.userId,
      )

      // Who no longer runs that team asked for something they cannot buy there any more.
      if (!account) {
        await cloudNotifyMe().deleteOne({ _id: row._id, sendingToken: token })
        continue
      }
      const email = addressSchema.safeParse(account.email)

      if (!email.success) throw new InvalidRecipientError('No deliverable account address')
      const url = new URL(`/teams/${encodeURIComponent(row.teamId)}/mexerica-cloud`, WEB_APP_URL)
      const message = availabilityEmail(account.language, url.toString())

      await (deps.send ?? sendEmail)({
        to: email.data,
        ...message,
        idempotencyKey: `cloud-availability-${row._id}`,
      })
      await cloudNotifyMe().updateOne(
        { _id: row._id, sendingToken: token, notifiedAt: { $exists: false } },
        {
          $set: { notifiedAt: now },
          $unset: { sendingUntil: '', sendingToken: '', retryAfter: '' },
        },
      )
    } catch (error) {
      failed.push(row._id)
      if (error instanceof InvalidRecipientError) {
        await cloudNotifyMe().updateOne(
          { _id: row._id, sendingToken: token },
          { $set: { failedAt: now }, $unset: { sendingUntil: '', sendingToken: '' } },
        )
      } else {
        await cloudNotifyMe().updateOne(
          { _id: row._id, sendingToken: token },
          {
            $set: { retryAfter: new Date(now.getTime() + RETRY_MS) },
            $unset: { sendingUntil: '', sendingToken: '' },
          },
        )
        if (!(error instanceof EmailRateLimitError))
          logEvent('warn', 'cloud_sale.availability_email_failed', { notify_id: row._id })
      }
    }
  }

  return { checked: waiting.length, failed }
}
