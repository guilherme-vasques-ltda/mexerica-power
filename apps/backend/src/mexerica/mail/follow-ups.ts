// Private follow-up cards are a projection of the person's watched messages.

import { localInstants } from '../../../../../packages/notice-rule/src/local-date-time.ts'
import { DAY } from '../berga/brief-policy'
import { readPreferences } from '../berga/brief-store'

import { getAccount, mailAccounts, owned } from './accounts'
import { mailErrors } from './errors'
import { privateDecisionDeadline, validateDecisionLink } from './follow-up-decision'
import { allowed, canCheck, currentWatch, followUpsEnabled, watchAccount } from './follow-up-guard'
import { readWatch } from './follow-up-inspect'
import { gmailId, isListDelivery, sourcePeer } from './follow-up-policy'
import { saveStockCondition, stockAction, viewStockCondition } from './follow-up-stock'
import { headerOf } from './gmail-message'
import { prepareStockReply, proofKey } from './stock-reply'
import { noticeAction, noticeFor } from './stock-notice'
import { runMail } from './plugin'

import type { GmailRow } from './accounts'
import type { Mailbox } from './by-provider'
import type { WatchContext } from './follow-up-guard'
import type { FollowUp, FollowUpAction } from './follow-up-policy'
import type { GmailMessage } from './gmail-message'
import type { MailScope } from './plugin'

const MAX_ACTIVE = 5
const MAX_DAYS = 180

/** Optimistic versioning prevents a simultaneous edit, cancellation or reconnection being undone. */
async function replace(scope: MailScope, row: GmailRow, items: FollowUp[]) {
  const result = await mailAccounts().updateOne(
    { ...watchAccount(scope, row), followUpVersion: row.followUpVersion ?? { $exists: false } },
    { $set: { followUps: items, followUpVersion: crypto.randomUUID() } },
  )

  if (!result.matchedCount) throw mailErrors.notFound()
}

function future(value: string, now: number) {
  const delta = Date.parse(value) - now

  if (!(delta > 0 && delta <= MAX_DAYS * DAY)) throw mailErrors.notFound()
}

async function create(
  ctx: WatchContext,
  row: GmailRow,
  action: Extract<FollowUpAction, { action: 'save' }>,
) {
  const now = ctx.now().getTime()

  future(action.dueAt, now)
  if (
    action.localTime &&
    !localInstants(action.localTime, action.timeZone).includes(new Date(action.dueAt).toISOString())
  )
    throw mailErrors.notFound()
  const { revisions } = await readPreferences(ctx.scope)

  if (!(await allowed(ctx, row, revisions.email))) throw mailErrors.readNeeded()
  const message = (await ctx.connection.ask(row, ctx.run, {
    method: 'GET',
    path: `/messages/${action.messageId}`,
    query: { format: 'metadata', fields: 'id,threadId,labelIds,internalDate,payload/headers' },
  })) as GmailMessage

  if (
    message.id !== action.messageId ||
    !message.threadId ||
    !gmailId.test(message.threadId) ||
    (action.mode === 'mine' && action.stockCondition && isListDelivery(message)) ||
    sourcePeer(message, row.address, action.mode) !== action.peer
  )
    throw mailErrors.notFound()
  if (
    action.mode === 'approval' &&
    !headerOf(message.payload, 'subject').split(/\D+/u).includes(action.reference)
  )
    throw mailErrors.notFound()
  if (!(await allowed(ctx, row, revisions.email))) throw mailErrors.readNeeded()
  const due = Date.parse(action.dueAt)

  return {
    messageId: message.id,
    threadId: message.threadId,
    version: crypto.randomUUID(),
    consent: revisions.email,
    mode: action.mode,
    ...(action.mode === 'approval' ? { reference: action.reference } : {}),
    timeZone: action.timeZone,
    dueAt: new Date(due).toISOString(),
    nextAt: new Date(action.mode === 'mine' ? Math.max(now, due - 3600000) : due).toISOString(),
  }
}

async function change(
  ctx: WatchContext,
  action: Extract<FollowUpAction, { action: 'save' | 'dismiss' | 'snooze' }>,
) {
  const row = await getAccount(ctx.scope, action.accountId)

  if (row.provider !== 'gmail' || !row.direct?.secret) throw mailErrors.notFound()
  const items = row.followUps ?? []
  const current = items.find((item) => item.messageId === action.messageId)

  if (current?.version !== action.version) throw mailErrors.notFound()
  const rest = items.filter((item) => item !== current)

  if (action.action === 'save') {
    if (rest.length >= MAX_ACTIVE) throw mailErrors.busy()
    const schedule = await create(ctx, row, action)
    const acceptedDeadlines = new Set(current?.acceptedDeadlines)

    if (
      current &&
      current.dueAt !== schedule.dueAt &&
      current.deadlineVersion &&
      current.deadlineVersion === action.reviewedCheck
    )
      for (const evidence of current.deadlineEvidence ?? []) acceptedDeadlines.add(evidence)
    const explicit = action.mode === 'approval' ? null : action.decisionLink
    const decisionLink =
      explicit === undefined
        ? current?.decisionLink
        : explicit === null
          ? undefined
          : await validateDecisionLink(ctx.scope, explicit)

    const stockCondition =
      action.mode === 'mine'
        ? saveStockCondition(action.stockCondition, current?.stockCondition, action.peer, ctx.now())
        : undefined

    rest.push({
      ...schedule,
      ...(decisionLink ? { decisionLink } : {}),
      ...(stockCondition ? { stockCondition } : {}),
      ...(stockCondition &&
      current?.stockCondition?.sourceId === stockCondition.sourceId &&
      current.consent === schedule.consent
        ? {
            noticeChoice: current.noticeChoice,
            preparedProof: current.preparedProof,
            preparedDraft: current.preparedDraft,
          }
        : {}),
      acceptedDeadlines: [...acceptedDeadlines].slice(-32),
    })
  } else if (action.action === 'snooze') {
    if (!current) throw mailErrors.notFound()
    future(action.until, ctx.now().getTime())
    const {
      checkAt: _check,
      checkedAt: _checked,
      state: _state,
      failures: _failures,
      lease: _lease,
      ...schedule
    } = current

    rest.push({
      ...schedule,
      nextAt: new Date(action.until).toISOString(),
      version: crypto.randomUUID(),
    })
  }
  await ctx.run.guard()
  await replace(ctx.scope, row, rest)

  return { ok: true }
}

async function list(ctx: WatchContext) {
  const { preferences } = await readPreferences(ctx.scope)

  if (!preferences.email) return { items: [], emailNotices: false }

  const rows = await mailAccounts()
    .find({ ...owned(ctx.scope), provider: 'gmail', 'followUps.0': { $exists: true } })
    .toArray()
  const result = []
  const interrupt = await canCheck(ctx)

  for (const row of rows) {
    if (row.provider !== 'gmail') continue
    for (const item of row.followUps ?? []) {
      if (!(await allowed(ctx, row, item.consent)) || !(await currentWatch(ctx, row, item)))
        continue
      const { messageId, mode, reference, dueAt, timeZone, nextAt, version, checkedAt } = item

      const decision = interrupt ? await privateDecisionDeadline(ctx.scope, item) : undefined

      if (
        decision &&
        (!(await canCheck(ctx)) ||
          !(await allowed(ctx, row, item.consent)) ||
          !(await currentWatch(ctx, row, item)))
      )
        continue
      const notice = interrupt ? await noticeFor(ctx, row, item) : undefined

      if (notice && (!(await allowed(ctx, row, item.consent)) || !(await canCheck(ctx)))) continue
      result.push({
        ...(notice
          ? {
              stockNotice: {
                ...notice,
                canPrepare:
                  !!notice.proof &&
                  proofKey(version, notice.token, notice.proof) !== item.preparedProof,
                canSave: row.direct?.access.includes('send') === true,
              },
            }
          : {}),
        accountId: row._id,
        address: row.address,
        messageId,
        mode,
        reference,
        dueAt,
        timeZone,
        nextAt,
        version,
        checkedAt,
        ...decision,
        stockCondition: viewStockCondition(item),
        state: interrupt ? (item.state ?? ('scheduled' as const)) : ('paused' as const),
      })
    }
  }

  return {
    emailNotices: true,
    items: result.toSorted(
      (a, b) =>
        Number(a.state === 'scheduled') - Number(b.state === 'scheduled') ||
        Date.parse(a.nextAt) - Date.parse(b.nextAt),
    ),
  }
}

export function followUps(
  scope: MailScope,
  action: FollowUpAction,
  connection: WatchContext['connection'],
  now = () => new Date(),
  message?: Mailbox['message'],
) {
  if (!followUpsEnabled()) throw mailErrors.notFound()

  return runMail(scope, async (run) => {
    const ctx = { scope, run, connection, now }

    if (action.action === 'list') return list(ctx)
    if (action.action === 'stockReply') return prepareStockReply(ctx, action)
    if (action.action === 'stockNotice') return noticeAction(ctx, action)
    if (action.action === 'stockSource' || action.action === 'recordStock')
      return stockAction(ctx, action)
    if (action.action === 'detail' || action.action === 'retry')
      return readWatch(ctx, action, message)

    return change(ctx, action)
  })
}
