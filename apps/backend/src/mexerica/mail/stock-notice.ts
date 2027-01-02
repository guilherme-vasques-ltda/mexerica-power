// A private projection of one watch. No delivery job, transcript or copied mailbox content.
import { getAccount, mailAccounts } from './accounts'
import { mailErrors } from './errors'
import { allowed, canCheck, followUpStockEnabled, watchAccount } from './follow-up-guard'
import { readStockProof } from './follow-up-stock'
import { activeStock, eligibleStock } from './follow-up-stock-policy'

import type { GmailRow } from './accounts'
import type { WatchContext } from './follow-up-guard'
import type { FollowUp, FollowUpAction } from './follow-up-policy'

export type NoticeChoice = {
  enabled: boolean
  episode?: string
  until?: string
  token: string
}

export type StockNotice = {
  enabled: boolean
  token?: string
  proof?: { episode: string; revision: number; observedAt: string; available: number; peer: string }
}

export async function noticeFor(
  ctx: WatchContext,
  row: GmailRow,
  item: FollowUp,
): Promise<StockNotice | undefined> {
  const condition = item.stockCondition
  const choice = item.noticeChoice

  if (!followUpStockEnabled() || !condition || !activeStock(condition, ctx.now())) return
  const settings = { enabled: choice?.enabled ?? false, token: choice?.token }

  if (!settings.enabled) return settings
  const candidate = eligibleStock(condition, ctx.now())

  if (
    !candidate ||
    (choice?.episode === candidate.episode &&
      (!choice.until || Date.parse(choice.until) > ctx.now().getTime()))
  )
    return settings
  const proof = await readStockProof(ctx, row, item)

  if (
    !proof ||
    !(await mailAccounts().findOne(
      {
        ...watchAccount(ctx.scope, row),
        followUpVersion: row.followUpVersion,
      },
      { projection: { _id: 1 } },
    ))
  )
    return settings

  return {
    ...settings,
    proof: {
      episode: proof.episode,
      revision: proof.revision,
      observedAt: proof.observedAt,
      available: proof.available,
      peer: condition.peer,
    },
  }
}

export async function noticeAction(
  ctx: WatchContext,
  action: Extract<FollowUpAction, { action: 'stockNotice' }>,
) {
  const row = await getAccount(ctx.scope, action.accountId)

  if (row.provider !== 'gmail' || !followUpStockEnabled()) throw mailErrors.notFound()
  const item = row.followUps?.find(
    (w) => w.version === action.version && w.messageId === action.messageId,
  )
  const condition = item?.stockCondition

  if (
    !item ||
    !condition ||
    condition.sourceId !== action.sourceId ||
    item.noticeChoice?.token !== action.token ||
    !(await allowed(ctx, row, item.consent))
  )
    throw mailErrors.notFound()
  const choice: NoticeChoice = { token: crypto.randomUUID(), enabled: action.choice !== 'off' }

  if (action.choice === 'later' || action.choice === 'dismiss') {
    const notice = await noticeFor(ctx, row, item)
    const proof = notice && 'proof' in notice ? notice.proof : undefined

    if (!proof || proof.episode !== action.episode || proof.revision !== action.revision)
      throw mailErrors.notFound()
    choice.episode = proof.episode
    if (action.choice === 'later')
      choice.until = new Date(ctx.now().getTime() + 3_600_000).toISOString()
  } else {
    if (choice.enabled === Boolean(item.noticeChoice?.enabled)) throw mailErrors.notFound()
    choice.episode = item.noticeChoice?.episode
    choice.until = item.noticeChoice?.until
  }
  if (choice.enabled && (!activeStock(condition, ctx.now()) || !(await canCheck(ctx))))
    throw mailErrors.notFound()
  await ctx.run.guard()
  const result = await mailAccounts().updateOne(
    {
      ...watchAccount(ctx.scope, row),
      followUpVersion: row.followUpVersion ?? { $exists: false },
      followUps: {
        $elemMatch: {
          version: item.version,
          messageId: item.messageId,
          'stockCondition.sourceId': condition.sourceId,
        },
      },
    },
    { $set: { 'followUps.$.noticeChoice': choice, followUpVersion: crypto.randomUUID() } },
  )

  if (!result.matchedCount) throw mailErrors.notFound()

  return { ok: true as const }
}
