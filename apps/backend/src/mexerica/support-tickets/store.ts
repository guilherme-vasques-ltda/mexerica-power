// The reports people send to the Mexerica team (MEP-991), in collections of Mexerica's own. A
// report starts as the Bot's proposal, which only its person may send or dismiss in the card;
// once sent it is a ticket the server admins follow in Management. Unsent proposals are gone a
// day after they were made.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { mongoImageMethods } from './image-store'

import type { ModerationTarget } from '../moderation/targets'

export const REPORT_KINDS = ['bug', 'feature'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

export const TICKET_STATUSES = ['new', 'in_review', 'resolved'] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]

export type ReportStatus = 'proposed' | 'dismissed' | 'expired' | TicketStatus

/** Where a report came from: the Bot offered it, or the person asked with @dev. */
export type ReportOrigin = 'bot' | 'dev' | 'moderation'

export type IssueLink = { state: 'created'; identifier: string; url: string } | { state: 'failed' }

export type SupportReport = {
  _id: ObjectId
  userId: string
  teamId: string
  sessionId: string
  origin: ReportOrigin
  moderationTarget?: ModerationTarget
  kind: ReportKind
  title: string
  description: string
  steps?: string
  /** The engine the conversation runs on, when it has one. */
  runtime?: string
  /** The app and version that sent it, as `name/1.2.3`, and its platform. */
  client?: string
  platform?: string
  status: ReportStatus
  createdAt: Date
  expiresAt: Date
  sentAt?: Date
  decidedAt?: Date
  issue?: IssueLink
  statusChangedAt?: Date
  statusChangedBy?: string
  /** How many screenshots the person sent with it, kept apart from the report. */
  images?: number
  /** The app version the team fixed it in, shown back in the person's card. */
  fixedIn?: string
  /** Set while unsent: the TTL index removes the proposal then. */
  purgeAt?: Date
}

export type NewReport = Omit<
  SupportReport,
  '_id' | 'status' | 'createdAt' | 'expiresAt' | 'purgeAt'
>

export type SentFacts = {
  client?: string
  platform?: string
  images?: number
  title?: string
  description?: string
  steps?: string
}

export type QuotaResult = { ok: true } | { ok: false; reason: 'interval' | 'day'; retryAt: Date }

export type TicketPage = { tickets: SupportReport[]; next: string | null }

export type SupportReportStore = {
  create(report: NewReport, now: Date, ttlMs: number): Promise<SupportReport>
  get(id: string): Promise<SupportReport | null>
  /** Sends or dismisses a proposal: only its person's, only while proposed and not expired. */
  decide(
    id: string,
    userId: string,
    to: 'new' | 'dismissed',
    facts: SentFacts,
    now: Date,
  ): Promise<SupportReport | null>
  expire(id: string): Promise<void>
  setIssue(id: string, issue: IssueLink): Promise<void>
  list(filter: { status?: TicketStatus; before?: string }, limit: number): Promise<TicketPage>
  /** A version only goes with `resolved`; any other state clears it. */
  setStatus(
    id: string,
    status: TicketStatus,
    by: string,
    now: Date,
    fixedIn?: string,
  ): Promise<SupportReport | null>
  /** Writes a send's screenshots, in the order the person marked them, pending until kept. */
  saveImages(report: SupportReport, images: Buffer[], now: Date): Promise<void>
  /** Keeps them once their report is sent; pending ones are gone a day later. */
  keepImages(id: string): Promise<void>
  dropImages(id: string): Promise<void>
  /** A kept screenshot; a pending one reads as missing. */
  image(id: string, index: number): Promise<Buffer | null>
  /** Takes one send from the person's allowance, or says why not; a refusal takes nothing. */
  consumeQuota(userId: string, now: Date): Promise<QuotaResult>
}

export const SEND_INTERVAL_MS = 5 * 60_000
export const SENDS_PER_DAY = 5
const DAY_MS = 86_400_000
const SENT_STATUSES: ReportStatus[] = [...TICKET_STATUSES]
/** What a person wrote in the support chat is read and answered only in the management area. */
const FROM_CARD = {
  $or: [
    { origin: { $in: ['bot', 'dev'] satisfies ReportOrigin[] } },
    { origin: { $exists: false } },
  ],
}

export const supportReports = () => db().collection<SupportReport>('mexerica_support_tickets')

type QuotaDoc = {
  _id: string
  sent: Date[]
  lastAt: Date
  /** The support chat's own counts, beside the report card's. */
  chatTickets?: Date[]
  chatMessages?: Date[]
}

export const supportQuotas = () => db().collection<QuotaDoc>('mexerica_support_ticket_quota')

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= Promise.all([
    supportReports().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    supportReports().createIndex({ status: 1, _id: -1 }),
    supportReports().createIndex({ userId: 1 }),
    supportReports().createIndex({ teamId: 1 }),
    supportQuotas().createIndex({ lastAt: 1 }, { expireAfterSeconds: DAY_MS / 1000 }),
  ]).catch((error: unknown) => {
    indexed = null
    throw error
  })

  return indexed
}

const objectId = (id: string) =>
  ObjectId.isValid(id) && id.length === 24 ? new ObjectId(id) : null

/** Sends in the last day, oldest first, from a person's quota record. */
export function quotaVerdict(sent: Date[], now: Date): QuotaResult {
  const recent = sent.filter((at) => at.getTime() > now.getTime() - DAY_MS)
  const last = recent.at(-1)

  if (last && last.getTime() > now.getTime() - SEND_INTERVAL_MS)
    return { ok: false, reason: 'interval', retryAt: new Date(last.getTime() + SEND_INTERVAL_MS) }
  if (recent.length >= SENDS_PER_DAY)
    return { ok: false, reason: 'day', retryAt: new Date(recent[0]!.getTime() + DAY_MS) }

  return { ok: true }
}

export const mongoSupportReportStore: SupportReportStore = {
  async create(report, now, ttlMs) {
    await ensureIndexes()
    const doc: SupportReport = {
      ...report,
      _id: new ObjectId(),
      status: 'proposed',
      createdAt: now,
      expiresAt: new Date(now.getTime() + ttlMs),
      purgeAt: new Date(now.getTime() + DAY_MS),
    }

    await supportReports().insertOne(doc)

    return doc
  },
  async get(id) {
    const _id = objectId(id)

    return _id ? await supportReports().findOne({ _id, ...FROM_CARD }) : null
  },
  async decide(id, userId, to, facts, now) {
    const _id = objectId(id)

    if (!_id) return null
    const sent = to === 'new'
    const { steps, ...rest } = facts

    return await supportReports().findOneAndUpdate(
      { _id, userId, status: 'proposed', expiresAt: { $gt: now } },
      {
        $set: {
          status: to,
          decidedAt: now,
          ...(sent ? { sentAt: now, ...rest, ...(steps ? { steps } : {}) } : {}),
        },
        ...(sent ? { $unset: { purgeAt: '', ...(steps === '' ? { steps: '' } : {}) } } : {}),
      },
      { returnDocument: 'after' },
    )
  },
  async expire(id) {
    const _id = objectId(id)

    if (_id)
      await supportReports().updateOne({ _id, status: 'proposed' }, { $set: { status: 'expired' } })
  },
  async setIssue(id, issue) {
    const _id = objectId(id)

    if (_id) await supportReports().updateOne({ _id }, { $set: { issue } })
  },
  async list(filter, limit) {
    const before = filter.before ? objectId(filter.before) : null
    const rows = await supportReports()
      .find({
        ...FROM_CARD,
        status: filter.status ? filter.status : { $in: SENT_STATUSES },
        ...(before ? { _id: { $lt: before } } : {}),
      })
      .sort({ _id: -1 })
      .limit(limit + 1)
      .toArray()
    const tickets = rows.slice(0, limit)

    return {
      tickets,
      next: rows.length > limit ? (tickets.at(-1)?._id.toHexString() ?? null) : null,
    }
  },
  async setStatus(id, status, by, now, fixedIn) {
    const _id = objectId(id)

    if (!_id) return null
    const fix = status === 'resolved' && fixedIn ? fixedIn : undefined

    return await supportReports().findOneAndUpdate(
      { _id, ...FROM_CARD, status: { $in: SENT_STATUSES } },
      {
        $set: {
          status,
          statusChangedAt: now,
          statusChangedBy: by,
          ...(fix ? { fixedIn: fix } : {}),
        },
        ...(fix ? {} : { $unset: { fixedIn: '' } }),
      },
      { returnDocument: 'after' },
    )
  },
  ...mongoImageMethods,
  async consumeQuota(userId, now) {
    await ensureIndexes()
    const dayAgo = new Date(now.getTime() - DAY_MS)
    const intervalAgo = new Date(now.getTime() - SEND_INTERVAL_MS)
    const recent = { $filter: { input: '$sent', cond: { $gt: ['$$this', dayAgo] } } }

    await supportQuotas().updateOne(
      { _id: userId },
      { $setOnInsert: { sent: [], lastAt: now } },
      { upsert: true },
    )
    const taken = await supportQuotas().findOneAndUpdate(
      {
        _id: userId,
        $expr: {
          $and: [
            { $lt: [{ $size: recent }, SENDS_PER_DAY] },
            {
              $eq: [
                { $size: { $filter: { input: '$sent', cond: { $gt: ['$$this', intervalAgo] } } } },
                0,
              ],
            },
          ],
        },
      },
      [{ $set: { sent: { $concatArrays: [recent, [now]] }, lastAt: now } }],
    )

    if (taken) return { ok: true }
    const doc = await supportQuotas().findOne({ _id: userId })
    const verdict = quotaVerdict(doc?.sent ?? [], now)

    // Taken by a send that raced this one: the next try reads the record again.
    return verdict.ok
      ? { ok: false, reason: 'interval', retryAt: new Date(now.getTime() + 1000) }
      : verdict
  },
}
