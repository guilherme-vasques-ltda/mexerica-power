import { getAccount, mailAccounts } from './accounts'
import { mailErrors } from './errors'
import { inspectThread } from './follow-up-policy'
import { allowed, canCheck, currentWatch, watchAccount } from './follow-up-guard'

import type { GmailRow } from './accounts'
import type { FollowUp, FollowUpAction } from './follow-up-policy'
import type { Mailbox } from './by-provider'
import type { WatchContext } from './follow-up-guard'

const MINUTE = 60_000
const MAX_FAILURES = 6
const MANUAL_RETRY = new Date(8_640_000_000_000_000)
const fields =
  'id,threadId,internalDate,labelIds,payload(headers,mimeType,body/data,parts(mimeType,filename,headers,body/data))'

/** A lease is tied to this occurrence. Editing, snoozing or revoking takes it away. */
export async function inspectWatch(
  ctx: WatchContext,
  row: GmailRow,
  item: FollowUp,
  force = false,
) {
  if (!(await allowed(ctx, row, item.consent))) return 'hidden'
  const now = ctx.now()

  if (Date.parse(item.nextAt) > now.getTime()) return 'scheduled'
  if (!force && item.checkAt && item.checkAt > now) return 'waiting'
  const lease = { id: crypto.randomUUID(), until: new Date(now.getTime() + 2 * MINUTE) }
  const account = watchAccount(ctx.scope, row)
  const held = {
    ...account,
    followUps: { $elemMatch: { version: item.version, 'lease.id': lease.id } },
  }
  const claim = await mailAccounts().updateOne(
    {
      ...account,
      followUps: {
        $elemMatch: {
          version: item.version,
          $and: [
            { $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: now } }] },
            ...(force
              ? []
              : [{ $or: [{ checkAt: { $exists: false } }, { checkAt: { $lte: now } }] }]),
          ],
        },
      },
    },
    { $set: { 'followUps.$.lease': lease, followUpVersion: crypto.randomUUID() } },
  )

  if (!claim.matchedCount) return 'waiting'
  const update = (fields: Record<string, unknown>) =>
    mailAccounts().updateOne(held, {
      $set: { ...fields, followUpVersion: crypto.randomUUID() },
      $unset: { 'followUps.$.lease': '' },
    })

  try {
    if (!(await allowed(ctx, row, item.consent))) return 'hidden'
    if (!(await canCheck(ctx))) {
      await update({ 'followUps.$.checkAt': new Date(now.getTime() + MINUTE) })

      return 'paused'
    }
    if (!(await mailAccounts().findOne(held, { projection: { _id: 1 } }))) return 'hidden'

    let outcome: NonNullable<FollowUp['state']> | 'closed' = 'unavailable'

    try {
      const thread = await ctx.connection.ask(row, ctx.run, {
        method: 'GET',
        path: '/threads/' + item.threadId,
        query: { format: 'full', fields: 'id,messages(' + fields + ')' },
      })

      if (thread.id === item.threadId && Array.isArray(thread.messages))
        outcome = inspectThread(item, row.address, thread.messages).state
    } catch {
      // Provider errors are intentionally not persisted or logged with mail identifiers.
    }

    if (!(await allowed(ctx, row, item.consent))) return 'hidden'
    if (!(await canCheck(ctx))) return 'paused'
    if (outcome === 'closed') {
      const removed = await mailAccounts().updateOne(held, {
        $pull: { followUps: { version: item.version } },
        $set: { followUpVersion: crypto.randomUUID() },
      })

      return removed.matchedCount ? 'closed' : 'hidden'
    }
    const failures =
      outcome === 'unavailable' ? Math.min((item.failures ?? 0) + 1, MAX_FAILURES) : 0
    const after = failures ? Math.min(2 ** failures, 60) : 15
    const checked = ctx.now()
    const stored = await update({
      'followUps.$.state': outcome,
      'followUps.$.failures': failures,
      'followUps.$.checkedAt': checked.toISOString(),
      'followUps.$.checkAt':
        failures === MAX_FAILURES ? MANUAL_RETRY : new Date(checked.getTime() + after * MINUTE),
    })

    return stored.matchedCount ? outcome : 'hidden'
  } finally {
    // If authorization was lost, leave the old card untouched. Do not strand the lease.
    await mailAccounts().updateOne(held, {
      $unset: { 'followUps.$.lease': '' },
      $set: {
        'followUps.$.checkAt': new Date(ctx.now().getTime() + MINUTE),
        followUpVersion: crypto.randomUUID(),
      },
    })
  }
}

export async function readWatch(
  ctx: WatchContext,
  action: Extract<FollowUpAction, { action: 'retry' | 'detail' }>,
  message?: Mailbox['message'],
) {
  const row = await getAccount(ctx.scope, action.accountId)

  if (row.provider !== 'gmail') throw mailErrors.notFound()
  const item = row.followUps?.find(
    (watch) => watch.messageId === action.messageId && watch.version === action.version,
  )

  if (!item || !(await allowed(ctx, row, item.consent))) throw mailErrors.notFound()
  const outcome = await inspectWatch(ctx, row, item, true)

  const valid = async () =>
    (await allowed(ctx, row, item.consent)) &&
    (await canCheck(ctx)) &&
    Boolean(await currentWatch(ctx, row, item))
  const current = !['waiting', 'closed', 'hidden', 'paused'].includes(outcome) && (await valid())

  if (current && action.action === 'detail' && message) {
    const source = await message(row, ctx.run, item.messageId, false)

    if (!(await valid())) return { ok: true as const, current: false }

    return { ok: true as const, current: true, source, state: outcome }
  }

  return { ok: true as const, current }
}
