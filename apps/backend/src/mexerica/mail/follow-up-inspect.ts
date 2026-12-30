import { getAccount, mailAccounts } from './accounts'
import { mailErrors } from './errors'
import { privateDecisionDeadline } from './follow-up-decision'
import { allowed, canCheck, currentWatch, watchAccount } from './follow-up-guard'
import { inspectThread } from './follow-up-policy'

import type { GmailRow } from './accounts'
import type { Mailbox } from './by-provider'
import type { WatchContext } from './follow-up-guard'
import type { FollowUp, FollowUpAction } from './follow-up-policy'

const MINUTE = 60_000
const MAX_FAILURES = 6
const MANUAL_RETRY = new Date(8_640_000_000_000_000)
const threadFields =
  'id,threadId,internalDate,labelIds,payload(headers,mimeType,body/data,parts(mimeType,filename,headers,body/data))'

/** A lease is tied to this occurrence. Editing, snoozing or revoking takes it away. */
export async function inspectWatch(
  ctx: WatchContext,
  row: GmailRow,
  item: FollowUp,
  reason: 'sweep' | 'detail' | 'retry' = 'sweep',
  timeoutMs?: number,
) {
  if (!(await allowed(ctx, row, item.consent))) return { state: 'hidden' as const }
  const now = ctx.now()

  const early = Date.parse(item.nextAt) > now.getTime()

  if (early && reason !== 'detail') return { state: 'scheduled' as const }
  if (reason === 'sweep' && item.checkAt && item.checkAt > now) return { state: 'waiting' as const }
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
            ...(reason === 'sweep'
              ? [{ $or: [{ checkAt: { $exists: false } }, { checkAt: { $lte: now } }] }]
              : []),
          ],
        },
      },
    },
    { $set: { 'followUps.$.lease': lease, followUpVersion: crypto.randomUUID() } },
  )

  if (!claim.matchedCount) return { state: 'waiting' as const }
  const update = (fields: Record<string, unknown>) =>
    mailAccounts().updateOne(held, {
      $set: { ...fields, followUpVersion: crypto.randomUUID() },
      $unset: { 'followUps.$.lease': '' },
    })

  try {
    if (!(await allowed(ctx, row, item.consent))) return { state: 'hidden' as const }
    if (!(await canCheck(ctx))) {
      await update(early ? {} : { 'followUps.$.checkAt': new Date(now.getTime() + MINUTE) })

      return { state: 'paused' as const }
    }
    if (!(await mailAccounts().findOne(held, { projection: { _id: 1 } })))
      return { state: 'hidden' as const }

    let evidence: ReturnType<typeof inspectThread> = { state: 'unavailable', deadlineEvidence: [] }

    try {
      const thread = await ctx.connection.ask(
        row,
        ctx.run,
        {
          method: 'GET',
          path: `/threads/${item.threadId}`,
          query: { format: 'full', fields: `id,messages(${threadFields})` },
        },
        timeoutMs,
      )

      if (thread.id === item.threadId && Array.isArray(thread.messages))
        evidence = inspectThread(item, row.address, thread.messages)
    } catch {
      // Provider errors are intentionally not persisted or logged with mail identifiers.
    }

    if (!(await allowed(ctx, row, item.consent))) return { state: 'hidden' as const }
    if (!(await canCheck(ctx))) return { state: 'paused' as const }
    const outcome = evidence.state

    if (outcome === 'closed') {
      const removed = await mailAccounts().updateOne(held, {
        $pull: { followUps: { version: item.version } },
        $set: { followUpVersion: crypto.randomUUID() },
      })

      return { state: removed.matchedCount ? ('closed' as const) : ('hidden' as const) }
    }
    const decision = await privateDecisionDeadline(ctx.scope, item)

    if (!(await allowed(ctx, row, item.consent))) return { state: 'hidden' as const }
    if (!(await canCheck(ctx))) return { state: 'paused' as const }
    const failures =
      outcome === 'unavailable' ? Math.min((item.failures ?? 0) + 1, MAX_FAILURES) : 0
    const after = failures ? Math.min(2 ** failures, 60) : 15
    const checked = ctx.now()
    const sameEvidence =
      (item.deadlineEvidence ?? []).join(',') === evidence.deadlineEvidence.join(',')
    const deadlineVersion = evidence.deadlineEvidence.length
      ? sameEvidence
        ? (item.deadlineVersion ?? lease.id)
        : lease.id
      : undefined
    const stored = await update({
      'followUps.$.checkVersion': lease.id,
      ...(outcome === 'unavailable'
        ? {}
        : {
            'followUps.$.deadlineEvidence': evidence.deadlineEvidence,
            'followUps.$.deadlineVersion': deadlineVersion ?? '',
          }),
      ...(early
        ? {}
        : {
            'followUps.$.state': outcome,
            'followUps.$.failures': failures,
            'followUps.$.checkedAt': checked.toISOString(),
            'followUps.$.checkAt':
              failures === MAX_FAILURES
                ? MANUAL_RETRY
                : new Date(checked.getTime() + after * MINUTE),
          }),
    })

    if (!stored.matchedCount) return { state: 'hidden' as const }

    return {
      state: early && outcome === 'pending' ? ('scheduled' as const) : outcome,
      checkVersion: lease.id,
      deadlineVersion,
      ...decision,
    }
  } finally {
    // If authorization was lost, leave the old card untouched. Do not strand the lease.
    await mailAccounts().updateOne(held, {
      $unset: { 'followUps.$.lease': '' },
      $set: {
        ...(early ? {} : { 'followUps.$.checkAt': new Date(ctx.now().getTime() + MINUTE) }),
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
  const result = await inspectWatch(ctx, row, item, action.action)

  if (result.state === 'waiting') return { ok: true as const, current: false, busy: true }
  if (result.state === 'closed' || result.state === 'hidden' || result.state === 'paused')
    return { ok: true as const, current: false }

  const checkVersion = 'checkVersion' in result ? result.checkVersion : undefined
  const deadlineVersion = 'deadlineVersion' in result ? result.deadlineVersion : undefined
  const valid = async () =>
    (await allowed(ctx, row, item.consent)) &&
    (await canCheck(ctx)) &&
    Boolean(await currentWatch(ctx, row, item, checkVersion))
  const current = await valid()

  if (current && action.action === 'detail' && message) {
    const source = await message(row, ctx.run, item.messageId, false)

    const decision = await privateDecisionDeadline(ctx.scope, item)

    if (!(await valid())) return { ok: true as const, current: false, busy: true }

    return {
      ok: true as const,
      current: true,
      source,
      ...decision,
      state: result.state,
      ...(deadlineVersion ? { reviewedCheck: deadlineVersion } : {}),
    }
  }

  return { ok: true as const, current }
}
