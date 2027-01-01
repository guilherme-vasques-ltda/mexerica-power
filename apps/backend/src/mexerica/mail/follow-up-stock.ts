import { DAY } from '../berga/brief-policy'

import { getAccount, mailAccounts } from './accounts'
import { mailErrors } from './errors'
import { allowed, canCheck, followUpStockEnabled, watchAccount } from './follow-up-guard'
import { inspectThread, isListDelivery, sourcePeer } from './follow-up-policy'
import { activeStock, eligibleStock, observeStock, stockTerms } from './follow-up-stock-policy'
import { readFollowUpThread } from './follow-up-thread'

import type { GmailRow } from './accounts'
import type { WatchContext } from './follow-up-guard'
import type { FollowUp, FollowUpAction } from './follow-up-policy'
import type { StockCondition, StockProof, StockTerms } from './follow-up-stock-policy'

export function saveStockCondition(
  input: StockTerms | null | undefined,
  current: StockCondition | undefined,
  peer: string,
  now: Date,
): StockCondition | undefined {
  if (input === undefined) return current?.peer === peer ? current : undefined
  if (!followUpStockEnabled()) throw mailErrors.notFound()
  if (input === null) return
  const expiresAt = new Date(input.expiresAt).toISOString()
  const duration = Date.parse(expiresAt) - now.getTime()

  if (!(duration > 0 && duration <= 180 * DAY)) throw mailErrors.notFound()
  const terms = { ...input, expiresAt }

  if (
    current?.peer === peer &&
    current.item === terms.item &&
    current.variant === terms.variant &&
    current.minimum === terms.minimum &&
    current.expiresAt === terms.expiresAt
  )
    return current

  return { ...terms, sourceId: crypto.randomUUID(), peer, startedAt: now.toISOString() }
}

export function viewStockCondition(item: FollowUp) {
  const condition = item.stockCondition

  if (condition && followUpStockEnabled())
    return { ...stockTerms(condition), sourceId: condition.sourceId }
}

function stockScope(ctx: WatchContext, row: GmailRow, item: FollowUp, condition: StockCondition) {
  return {
    ...watchAccount(ctx.scope, row),
    followUps: {
      $elemMatch: {
        messageId: item.messageId,
        version: item.version,
        mode: 'mine',
        'stockCondition.sourceId': condition.sourceId,
        'stockCondition.expiresAt': { $gt: ctx.now().toISOString() },
        'stockCondition.record.revision': condition.record?.revision ?? { $exists: false },
      },
    },
  }
}

async function stockAllowed(
  ctx: WatchContext,
  row: GmailRow,
  item: FollowUp,
  condition: StockCondition,
) {
  return (
    followUpStockEnabled() &&
    item.mode === 'mine' &&
    activeStock(condition, ctx.now()) &&
    (await allowed(ctx, row, item.consent)) &&
    (await canCheck(ctx)) &&
    Boolean(
      await mailAccounts().findOne(stockScope(ctx, row, item, condition), {
        projection: { _id: 1 },
      }),
    )
  )
}

// An unclassified incoming reply may amend or cancel the original request.
// This stricter rule applies only to stock evidence, never to ordinary reminders.
export function unchangedRequest(
  thread: NonNullable<Awaited<ReturnType<typeof readFollowUpThread>>>,
  messageId: string,
) {
  const source = thread.find((entry) => entry.id === messageId)

  return (
    !!source &&
    !isListDelivery(source) &&
    thread.every(
      (entry) =>
        entry.id === source.id ||
        entry.threadId !== source.threadId ||
        entry.labelIds?.includes('SENT') ||
        Number(entry.internalDate) < Number(source.internalDate),
    )
  )
}

async function currentStock(
  ctx: WatchContext,
  row: GmailRow,
  item: FollowUp,
  condition: StockCondition,
) {
  if (!(await stockAllowed(ctx, row, item, condition))) return false
  const thread = await readFollowUpThread(ctx, row, item)
  const source = thread?.find(
    (entry) => entry.id === item.messageId && entry.threadId === item.threadId,
  )

  return Boolean(
    source &&
    thread &&
    unchangedRequest(thread, item.messageId) &&
    sourcePeer(source, row.address, 'mine') === condition.peer &&
    inspectThread(item, row.address, thread).state === 'pending' &&
    (await stockAllowed(ctx, row, item, condition)),
  )
}

/** Downstream actions must use a fresh proof. Private stock never substitutes for Gmail access. */
export async function readStockProof(
  ctx: WatchContext,
  row: GmailRow,
  item: FollowUp,
): Promise<StockProof | undefined> {
  const condition = item.stockCondition

  if (
    !condition ||
    !eligibleStock(condition, ctx.now()) ||
    !(await currentStock(ctx, row, item, condition))
  )
    return

  return eligibleStock(condition, ctx.now())
}

export async function stockAction(
  ctx: WatchContext,
  action: Extract<FollowUpAction, { action: 'stockSource' | 'recordStock' }>,
) {
  if (!followUpStockEnabled()) throw mailErrors.notFound()
  const row = await getAccount(ctx.scope, action.accountId)

  if (row.provider !== 'gmail') throw mailErrors.notFound()
  const item = row.followUps?.find(
    (watch) => watch.messageId === action.messageId && watch.version === action.version,
  )
  const condition = item?.stockCondition

  if (!item || !condition || condition.sourceId !== action.sourceId) throw mailErrors.notFound()
  const seen = condition.record

  if (action.action === 'recordStock' && action.revision !== (seen?.revision ?? 0))
    throw mailErrors.notFound()
  if (!(await currentStock(ctx, row, item, condition))) throw mailErrors.notFound()
  if (action.action === 'stockSource') {
    const stockRecord = seen && {
      revision: seen.revision,
      available: seen.available,
      observedAt: seen.observedAt,
    }

    return { ok: true as const, stockRecord }
  }
  const now = ctx.now()

  if (now.getTime() <= Date.parse(seen?.observedAt ?? condition.startedAt))
    throw mailErrors.notFound()
  const stored = await mailAccounts().updateOne(stockScope(ctx, row, item, condition), {
    $set: {
      'followUps.$.stockCondition.record': observeStock(condition, action.available, now),
      followUpVersion: crypto.randomUUID(),
    },
  })

  if (!stored.matchedCount) throw mailErrors.notFound()

  return { ok: true as const }
}
