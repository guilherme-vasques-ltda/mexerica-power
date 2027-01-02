// A suggestion only becomes a private mail draft on an explicit save.
// The regular review and send path is still the only way to deliver it.
import { withTransaction } from '@/lib/db'

import { getAccount, mailAccounts } from './accounts'
import { createDraftBody } from './contract'
import { createDraft } from './drafts'
import { mailErrors } from './errors'
import { allowed, canCheck, watchAccount } from './follow-up-guard'
import { inspectThread, sourcePeer } from './follow-up-policy'
import { unchangedRequest } from './follow-up-stock'
import { eligibleStock } from './follow-up-stock-policy'
import { readFollowUpThread } from './follow-up-thread'
import { headerOf, peopleOf } from './gmail-message'
import { noticeFor } from './stock-notice'

import type { AccountRow } from './accounts'
import type { DraftContent, DraftRow } from './drafts'
import type { WatchContext } from './follow-up-guard'
import type { FollowUpAction } from './follow-up-policy'

type Prepare = Extract<FollowUpAction, { action: 'stockReply' }>
export type StockBinding = Pick<
  Prepare,
  'messageId' | 'version' | 'episode' | 'revision' | 'token' | 'sourceId'
>

// One editable suggestion per exact, still usable proof. A changed proof requires fresh review.
export function proofKey(
  version: string,
  token: string | undefined,
  proof: Pick<StockBinding, 'episode' | 'revision'>,
) {
  return JSON.stringify([version, token, proof.episode, proof.revision])
}

async function review(
  ctx: WatchContext,
  row: AccountRow,
  binding: StockBinding,
  checkSend?: () => Promise<void>,
) {
  if (row.provider !== 'gmail' || !row.direct?.access.includes('send')) throw mailErrors.changed()
  const item = row.followUps?.find(
    (w) => w.messageId === binding.messageId && w.version === binding.version,
  )

  if (
    !item ||
    item.stockCondition?.sourceId !== binding.sourceId ||
    item.noticeChoice?.token !== binding.token
  )
    throw mailErrors.changed()
  const notice = await noticeFor(ctx, row, item)
  const proof = notice?.proof

  if (!proof || proof.episode !== binding.episode || proof.revision !== binding.revision)
    throw mailErrors.changed()
  const thread = await readFollowUpThread(ctx, row, item)
  const source = thread?.find((m) => m.id === item.messageId && m.threadId === item.threadId)

  if (
    !source ||
    !thread ||
    !unchangedRequest(thread, item.messageId) ||
    inspectThread(item, row.address, thread).state !== 'pending' ||
    sourcePeer(source, row.address, 'mine') !== proof.peer
  )
    throw mailErrors.changed()
  if (checkSend) await checkSend()
  if (
    !(await allowed(ctx, row, item.consent)) ||
    !(await canCheck(ctx)) ||
    !(await mailAccounts().findOne(
      { ...watchAccount(ctx.scope, row), followUpVersion: row.followUpVersion },
      { projection: { _id: 1 } },
    ))
  )
    throw mailErrors.changed()
  if (!eligibleStock(item.stockCondition, ctx.now())) throw mailErrors.changed()
  const replyTo = peopleOf(source.payload, 'reply-to')

  if (
    headerOf(source.payload, 'reply-to') &&
    (replyTo.length !== 1 || replyTo[0]?.address.toLowerCase() !== proof.peer)
  )
    throw mailErrors.changed()
  const messageId = headerOf(source.payload, 'message-id').match(/^<[^<>\s]{1,900}>$/u)?.[0]

  if (!messageId) throw mailErrors.changed()
  const subject = headerOf(source.payload, 'subject')

  return {
    item,
    peer: proof.peer,
    subject,
    reply: {
      id: item.messageId,
      threadId: item.threadId,
      messageId,
      references:
        headerOf(source.payload, 'references')
          .match(/<[^<>\s]{1,900}>/gu)
          ?.slice(-20) ?? [],
    },
  }
}

export async function prepareStockReply(ctx: WatchContext, action: Prepare) {
  const row = await getAccount(ctx.scope, action.accountId)

  if (row.provider !== 'gmail' || !row.direct?.access.includes('send')) throw mailErrors.changed()
  const { version, sourceId, episode, revision, token, messageId } = action
  const binding = { version, sourceId, episode, revision, token, messageId }
  const { item, peer, subject, reply } = await review(ctx, row, binding)
  const key = proofKey(version, token, binding)

  if (
    item.preparedProof === key ||
    peer !== action.peer ||
    subject !== action.subject ||
    row.address !== action.from
  )
    throw mailErrors.changed()
  const parsed = createDraftBody.parse({
    accountId: row._id,
    to: [{ address: peer }],
    subject,
    text: action.text,
  })

  await ctx.run.guard()
  await withTransaction(async (session) => {
    const draft = await createDraft(
      ctx.scope,
      row._id,
      { to: parsed.to, cc: [], bcc: [], subject, text: parsed.text, files: [], reply },
      binding,
      session,
    )
    const saved = await mailAccounts().updateOne(
      {
        ...watchAccount(ctx.scope, row),
        followUpVersion: row.followUpVersion,
        followUps: { $elemMatch: { version, messageId, preparedProof: { $ne: key } } },
      },
      {
        $set: {
          'followUps.$.preparedProof': key,
          'followUps.$.preparedDraft': draft._id,
          followUpVersion: crypto.randomUUID(),
        },
      },
      { session },
    )

    if (!saved.matchedCount) throw mailErrors.changed()
  })

  return { ok: true as const }
}

export async function guardStockReply(
  ctx: WatchContext,
  row: AccountRow,
  draft: DraftRow,
  content: DraftContent,
  checkSend?: () => Promise<void>,
) {
  if (!draft.stockBinding) return
  const { item, peer, subject, reply } = await review(ctx, row, draft.stockBinding, checkSend)

  if (
    item.preparedDraft !== draft._id ||
    item.preparedProof !==
      proofKey(draft.stockBinding.version, draft.stockBinding.token, draft.stockBinding) ||
    content.subject !== subject ||
    content.reply?.messageId !== reply.messageId ||
    content.reply?.threadId !== reply.threadId ||
    content.reply.id !== reply.id ||
    content.to.length !== 1 ||
    content.to[0]?.address !== peer ||
    content.cc.length ||
    content.bcc.length ||
    content.files.length ||
    !content.text.trim()
  )
    throw mailErrors.changed()
}
