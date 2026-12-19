// A booking notice from Calendly: checked against the account's signing key, taken once, and kept
// as a short notice for the person's phone and computer. A reschedule arrives as a cancel and a
// new booking, in either order; the two become one "rescheduled" notice. Of the guest, only the
// first name is kept, and the notice goes away after two days.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { logEvent } from '@/lib/observability'

import { openCalendar } from '../google-calendar/seal'

import { CALENDLY_API } from './api'
import { hashHookId } from './hooks'
import { switchesOf } from './notice-state'
import {
  calendlyConnections,
  calendlyDeliveries,
  calendlyNotices,
  ready,
  signingContext,
} from './store'

import type { CalendlyConnection, CalendlyNotice, CalendlyNoticeKind } from './store'

/** How far a signature's time may be from now, either way. */
export const SIGNATURE_TOLERANCE_S = 5 * 60
export const MAX_HOOK_BODY_BYTES = 64 * 1024
const DELIVERY_KEPT_MS = 7 * 24 * 60 * 60_000
const NOTICE_KEPT_MS = 2 * 24 * 60 * 60_000

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/** Whether `header` (`t=<unix>,v1=<hex>`) signs `body` with `key`, recently enough. */
export function signedBy(header: string, body: string, key: string, nowMs: number): boolean {
  let stamp = ''
  const signatures: Buffer[] = []

  for (const part of header.split(',').slice(0, 8)) {
    const at = part.indexOf('=')
    const name = part.slice(0, at).trim()
    const value = part.slice(at + 1).trim()

    if (name === 't') stamp = value
    if (name === 'v1' && /^[a-f0-9]{64}$/u.test(value)) signatures.push(Buffer.from(value, 'hex'))
  }
  if (!/^\d{1,12}$/u.test(stamp) || signatures.length === 0) return false
  if (Math.abs(nowMs / 1000 - Number(stamp)) > SIGNATURE_TOLERANCE_S) return false
  const expected = createHmac('sha256', key).update(`${stamp}.${body}`).digest()

  return signatures.some((each) => timingSafeEqual(each, expected))
}

type Delivery = {
  event?: unknown
  created_by?: unknown
  payload?: {
    uri?: unknown
    name?: unknown
    first_name?: unknown
    rescheduled?: unknown
    old_invitee?: unknown
    new_invitee?: unknown
    cancellation?: { canceler_type?: unknown } | null
    scheduled_event?: { name?: unknown; start_time?: unknown } | null
  }
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

const calendlyUri = (value: unknown) =>
  typeof value === 'string' && value.startsWith(`${CALENDLY_API}/`) && value.length <= 300
    ? value
    : null

const isoTime = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : null

const firstName = (payload: NonNullable<Delivery['payload']>) =>
  ((text(payload.first_name, 200) || text(payload.name, 200)).split(/\s+/u)[0] ?? '').slice(0, 60)

const isDuplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** The other half of a reschedule finds this one under the new booking's key. */
const movedKey = (accountId: string, newInvitee: string) =>
  'moved:' + sha256(`${accountId}:${newInvitee}`)

export type TakeOutcome = 'taken' | 'duplicate' | 'ignored'

export type NoticeSender = (row: CalendlyConnection, notice: CalendlyNotice) => Promise<void>

/** Takes one verified delivery for `row`: once, and only if it is about the account's own user. */
export async function takeDelivery(
  row: CalendlyConnection,
  delivery: Delivery,
  send: NoticeSender,
  now = new Date(),
): Promise<TakeOutcome> {
  const event = delivery.event
  const payload = delivery.payload
  const invitee = calendlyUri(payload?.uri)

  if (event !== 'invitee.created' && event !== 'invitee.canceled') return 'ignored'
  if (!payload || !invitee || delivery.created_by !== row.calendlyUser) return 'ignored'
  const accountId = row._id.toHexString()
  const claim = sha256(`${accountId}:${event}:${invitee}`)

  try {
    await calendlyDeliveries().insertOne({
      _id: claim,
      accountId,
      expiresAt: new Date(now.getTime() + DELIVERY_KEPT_MS),
    })
  } catch (error) {
    if (isDuplicate(error)) return 'duplicate'
    throw error
  }
  try {
    const notice = await noticeOf(row, event, payload, invitee, now)

    if (notice) {
      await calendlyNotices().insertOne(notice)
      await send(row, notice)
    }

    return 'taken'
  } catch (error) {
    await calendlyDeliveries().deleteOne({ _id: claim })
    throw error
  }
}

async function noticeOf(
  row: CalendlyConnection,
  event: 'invitee.created' | 'invitee.canceled',
  payload: NonNullable<Delivery['payload']>,
  invitee: string,
  now: Date,
): Promise<CalendlyNotice | null> {
  const accountId = row._id.toHexString()
  const start = isoTime(payload.scheduled_event?.start_time)

  if (!start) return null
  let kind: CalendlyNoticeKind = event === 'invitee.created' ? 'booked' : 'canceled'
  let previousStart: string | null = null

  if (event === 'invitee.canceled' && payload.rescheduled === true) {
    const moved = calendlyUri(payload.new_invitee)

    if (!moved) return null
    await calendlyDeliveries().updateOne(
      { _id: movedKey(accountId, moved) },
      {
        $setOnInsert: { accountId, expiresAt: new Date(now.getTime() + DELIVERY_KEPT_MS) },
        $set: { previousStart: start },
      },
      { upsert: true },
    )
    await calendlyNotices().updateMany(
      { accountId, inviteeHash: sha256(moved), previousStart: null },
      { $set: { previousStart: start } },
    )

    return null
  }
  if (event === 'invitee.canceled' && payload.cancellation?.canceler_type === 'host') return null
  if (event === 'invitee.created' && calendlyUri(payload.old_invitee)) {
    kind = 'rescheduled'
    previousStart =
      (await calendlyDeliveries().findOne({ _id: movedKey(accountId, invitee) }))?.previousStart ??
      null
  }
  if (!switchesOf(row)[kind]) return null

  return {
    _id: new ObjectId(),
    teamId: row.teamId,
    userId: row.userId,
    accountId,
    kind,
    guest: firstName(payload),
    eventName: text(payload.scheduled_event?.name, 120),
    start,
    previousStart,
    inviteeHash: sha256(invitee),
    timezone: row.timezone,
    seen: false,
    createdAt: now,
    expiresAt: new Date(now.getTime() + NOTICE_KEPT_MS),
  }
}

export type HookReceipt = { status: 200; outcome: TakeOutcome } | { status: 401 | 410 | 413 }

/** One delivery to the path `hookId`, as Calendly posts it. */
export async function receiveHook(
  hookId: string,
  signature: string,
  body: string,
  send: NoticeSender,
  now = new Date(),
): Promise<HookReceipt> {
  if (Buffer.byteLength(body) > MAX_HOOK_BODY_BYTES) return { status: 413 }
  if (!/^[A-Za-z0-9_-]{43}$/u.test(hookId)) return { status: 410 }
  await ready()
  const row = await calendlyConnections().findOne({ 'hook.idHash': hashHookId(hookId) })

  // Calendly ends a subscription that answers 410: one for an account removed here.
  if (!row?.hook) return { status: 410 }
  const key = openCalendar(row.hook.signingKey, signingContext(row))

  if (!signedBy(signature, body, key, now.getTime())) {
    logEvent('warn', 'mexerica.calendly.hook_rejected', {})

    return { status: 401 }
  }
  let delivery: Delivery

  try {
    delivery = JSON.parse(body) as Delivery
  } catch {
    return { status: 200, outcome: 'ignored' }
  }

  return { status: 200, outcome: await takeDelivery(row, delivery, send, now) }
}
