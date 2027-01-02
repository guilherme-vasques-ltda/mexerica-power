import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { EmailRateLimitError, escapeHtml, InvalidRecipientError, sendEmail } from '@/lib/email'
import { logEvent } from '@/lib/observability'
import { normalizeLanguage } from '@/mexerica/error-copy'
import { WEB_APP_URL } from '@/mexerica/product-urls'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { cloudCheckouts } from '../cloud-checkout/store'
import { validateCloudRetentionReminders } from '../cloud-commerce/retention'

import { currentAdministrators } from './administrators'
import emailCopyJson from './email-copy.json'

import type { Administrator } from './administrators'
import type { SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord } from '../cloud-checkout/store'
import type { SendEmailInput } from '@/lib/email'
import type { Filter } from 'mongodb'

const LEASE_MS = 60_000
const RETRY_MS = 120_000
const addressSchema = z.email().max(254)
const emailCopy = emailCopyJson as Record<
  string,
  {
    retentionStartedTitle: string
    retentionEndingTitle: string
    retentionBody: string
    openLink: string
  }
>

/** One per person, deadline and time. The sale keeps a digest, not who was written to. */
function eventKey(keepUntil: Date, remindBeforeMs: number | null, userId: string) {
  const reminder = remindBeforeMs === null ? 'start' : `before_${String(remindBeforeMs)}`
  const person = sha256Hex(userId).slice(0, 16)

  return `k${String(keepUntil.getTime())}_${reminder}_${person}`
}

function emailFor(
  language: string | null,
  keepUntil: Date,
  url: string,
  remindBeforeMs: number | null,
) {
  const locale = normalizeLanguage(language) ?? 'en'
  const copy = emailCopy[locale] ?? emailCopy.en!
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    timeStyle: 'long',
    timeZone: 'UTC',
  }).format(keepUntil)
  const body = copy.retentionBody.replaceAll('{date}', date)
  const title = remindBeforeMs === null ? copy.retentionStartedTitle : copy.retentionEndingTitle
  const safeUrl = escapeHtml(url)

  return {
    subject: title,
    text: `${body}\n\n${copy.openLink}: ${url}`,
    html: `<div dir="auto" lang="${escapeHtml(locale)}"><p>${escapeHtml(body)}</p><p><a href="${safeUrl}">${escapeHtml(copy.openLink)}</a></p></div>`,
  }
}

function paidAfterRetention(
  sale: CheckoutRecord,
  found: Awaited<ReturnType<SalePorts['find']>>,
  now: Date,
) {
  return (
    found !== 'absent' &&
    found.stripe?.invoiceId !== sale.renewal?.cycle.invoiceId &&
    found.stripe?.settlement === 'paid' &&
    found.stripe.paidAt !== null &&
    found.stripe.paidAt <= now
  )
}

async function claimEmail(
  sale: CheckoutRecord,
  userId: string,
  keepUntil: Date,
  remindBeforeMs: number | null,
  skipBeforeMs: number[],
  now: Date,
) {
  const key = eventKey(keepUntil, remindBeforeMs, userId)
  const path = `retentionEmails.${key}`
  const token = randomUUID()
  const set: Record<string, unknown> = {
    [path]: {
      status: 'sending',
      sendingToken: token,
      sendingUntil: new Date(now.getTime() + LEASE_MS),
    },
  }

  for (const time of skipBeforeMs)
    set[`retentionEmails.${eventKey(keepUntil, time, userId)}.skippedAt`] = now

  const filter: Filter<CheckoutRecord> = {
    _id: sale._id,
    phase: 'linked',
    reclaiming: { $exists: false },
    'renewal.status': 'retained',
    'renewal.keepUntil': keepUntil,
    $and: [
      { $or: [{ [path]: { $exists: false } }, { [`${path}.skippedAt`]: { $exists: false } }] },
      {
        $or: [
          { [`${path}.status`]: { $exists: false } },
          { [`${path}.status`]: 'failed', [`${path}.retryAfter`]: { $lte: now } },
          { [`${path}.status`]: 'sending', [`${path}.sendingUntil`]: { $lte: now } },
        ],
      },
    ],
  }
  const result = await cloudCheckouts().updateOne(filter, { $set: set })

  return result.modifiedCount ? { key, path, token } : null
}

async function finishEmail(
  saleId: string,
  path: string,
  token: string,
  status: 'sent' | 'failed' | 'skipped',
  now: Date,
) {
  const fields =
    status === 'sent'
      ? { [`${path}.status`]: status, [`${path}.sentAt`]: now }
      : status === 'failed'
        ? {
            [`${path}.status`]: status,
            [`${path}.retryAfter`]: new Date(now.getTime() + RETRY_MS),
          }
        : { [`${path}.status`]: status, [`${path}.skippedAt`]: now }

  await cloudCheckouts().updateOne(
    { _id: saleId, [`${path}.sendingToken`]: token },
    {
      $set: fields,
      $unset: { [`${path}.sendingToken`]: '', [`${path}.sendingUntil`]: '' },
    },
  )
}

async function sendOne(
  sale: CheckoutRecord,
  ports: Pick<SalePorts, 'find'>,
  person: Administrator,
  keepUntil: Date,
  remindBeforeMs: number | null,
  skipBeforeMs: number[],
  now: Date,
  send: (input: SendEmailInput) => Promise<void>,
) {
  const found = await ports.find(sale._id)

  if (paidAfterRetention(sale, found, now)) return false
  const claimed = await claimEmail(
    sale,
    person.userId,
    keepUntil,
    remindBeforeMs,
    skipBeforeMs,
    now,
  )

  if (!claimed) return false
  if (paidAfterRetention(sale, await ports.find(sale._id), now)) {
    await finishEmail(sale._id, claimed.path, claimed.token, 'skipped', now)

    return false
  }
  const address = addressSchema.safeParse(person.email)

  if (!address.success) {
    await finishEmail(sale._id, claimed.path, claimed.token, 'skipped', now)

    return false
  }

  const url = new URL(`/teams/${encodeURIComponent(sale.teamId)}/mexerica-cloud`, WEB_APP_URL)

  try {
    await send({
      to: address.data,
      ...emailFor(person.language, keepUntil, url.toString(), remindBeforeMs),
      idempotencyKey: `cloud-retention-${sale._id}-${claimed.key}`,
    })
    await finishEmail(sale._id, claimed.path, claimed.token, 'sent', now)

    return true
  } catch (error) {
    await finishEmail(
      sale._id,
      claimed.path,
      claimed.token,
      error instanceof InvalidRecipientError ? 'skipped' : 'failed',
      now,
    )
    if (!(error instanceof EmailRateLimitError))
      logEvent('warn', 'cloud_sale.retention_email_failed', { purchase_id: sale._id })

    return false
  }
}

function canRetry(
  sale: CheckoutRecord,
  userId: string,
  keepUntil: Date,
  remindBeforeMs: number | null,
  now: Date,
) {
  const saved = sale.retentionEmails?.[eventKey(keepUntil, remindBeforeMs, userId)]

  if (!saved) return true
  if (saved.skippedAt || saved.status === 'sent' || saved.status === 'skipped') return false
  if (saved.status === 'sending') return Boolean(saved.sendingUntil && saved.sendingUntil <= now)

  return Boolean(saved.retryAfter && saved.retryAfter <= now)
}

export async function sendCloudRetentionEmails(
  ports: Pick<SalePorts, 'find'>,
  remindBeforeMs: number[],
  keepMs: number,
  now = new Date(),
  deps: { send?: (input: SendEmailInput) => Promise<void> } = {},
) {
  const reminders = validateCloudRetentionReminders(remindBeforeMs, keepMs)
  const send = deps.send ?? sendEmail
  const sales = await cloudCheckouts()
    .find(
      {
        phase: 'linked',
        reclaiming: { $exists: false },
        'renewal.status': 'retained',
        'renewal.keepUntil': { $gt: now },
        paymentReview: { $exists: false },
      },
      { projection: { _id: 1 } },
    )
    .sort({ 'renewal.keepUntil': 1 })
    .limit(1_000)
    .toArray()
  let sent = 0
  let failed = 0

  const remind = async (sale: CheckoutRecord, keepUntil: Date, person: Administrator) => {
    const { userId } = person

    if (
      canRetry(sale, userId, keepUntil, null, now) &&
      (await sendOne(sale, ports, person, keepUntil, null, [], now, send))
    )
      sent += 1
    const due = reminders.filter((time) => keepUntil.getTime() - now.getTime() <= time)
    const nearest = due[0]

    if (!nearest || !canRetry(sale, userId, keepUntil, nearest, now)) return
    if (await sendOne(sale, ports, person, keepUntil, nearest, due.slice(1), now, send)) sent += 1
    else failed += 1
  }

  for (const { _id } of sales) {
    try {
      const sale = await cloudCheckouts().findOne({ _id })
      const keepUntil = sale?.renewal?.keepUntil

      if (!sale || !keepUntil) continue
      for (const person of await currentAdministrators(sale.teamId))
        await remind(sale, keepUntil, person)
    } catch {
      failed += 1
      logEvent('warn', 'cloud_sale.retention_check_failed', { purchase_id: _id })
    }
  }

  return { checked: sales.length, sent, failed }
}
