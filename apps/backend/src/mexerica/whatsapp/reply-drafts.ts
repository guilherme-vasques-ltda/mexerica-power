import { ObjectId } from 'mongodb'

import { day, drafts, forgetText, hasRoom, heldText, holdText, readyDrafts } from './draft-store'
import { activeOwner, binding, destination, groupCode } from './draft-context'
import { botViewOf } from './inbox-history'
import { localDraft } from './host-drafts'
import type { DraftHost } from './host-drafts'
import { Refused } from './refused'
import { replyLimitsOf } from './reply-limits'
import { refusal } from './reply-refusal'
import { send } from './reply-delivery'
import { openSessionValue, sealSessionValue } from './session-crypto'

import type { Draft, Owner } from './draft-store'
import type { ReplyTarget } from './inbox-reply'
import type { WhatsappNumber } from './numbers'
import type { BotToolDeps } from './reply-send'
import type { SessionSealKeys } from './session-crypto'

function pending(owner: Owner, id: string, revision: number) {
  return {
    ...owner,
    _id: new ObjectId(id),
    revision,
    state: 'pending' as const,
    expiresAt: { $gt: new Date() },
  }
}

export function replyDrafts(keys?: SessionSealKeys, host?: DraftHost) {
  async function content(row: Draft) {
    if (row.host) {
      if (!host) return undefined
      const text = await localDraft(host, row, 'read')

      return typeof text === 'string' ? text : undefined
    }
    if (!keys) return heldText(row._id.toHexString())
    if (!row.sealed) return undefined

    return openSessionValue(keys, 'draft:' + row._id.toHexString(), row.sealed).plaintext
  }

  async function current(row: Draft, deps: BotToolDeps, renew = false) {
    const n = await deps.numbers.get(row.botId)

    if (
      !n ||
      !deps.ready() ||
      n.state !== 'connected' ||
      n.ownerId !== row.userId ||
      n.teamId !== row.teamId ||
      (await deps.suspended?.(n)) ||
      (deps.ownerLive && !(await deps.ownerLive(n)))
    )
      return null
    const t = await deps.target(row.botId, row.contactId, row.inReplyTo, botViewOf(n))

    const fresh = await deps.numbers.get(row.botId)

    if (
      !fresh ||
      fresh.state !== 'connected' ||
      !t?.latest ||
      refusal(fresh, t, true) ||
      destination(fresh, t) !== row.destination ||
      (!renew && binding(fresh, t) !== row.binding) ||
      !(await activeOwner(row.userId, row.createdAt)) ||
      row.expiresAt.getTime() <= Date.now()
    )
      return null

    return { number: fresh, target: t }
  }

  async function deliver(row: Draft, deps: BotToolDeps, edit?: string) {
    const original = await content(row)
    const live = await current(row, deps)

    if (!live || !original) return 'review_again'
    const pace = await deps.reserve(
      row.botId,
      row.contactId,
      replyLimitsOf(live.number),
      live.target.lastIn,
    )

    if (!pace.ok) return 'unavailable'
    const final = await current(row, deps)

    if (!final) return 'review_again'
    // After handoff, even an unexpected exception must leave the draft closed.
    const result = await send(
      deps,
      final.number,
      final.target,
      edit ?? original,
      undefined,
      async () => Boolean(await current(row, deps)),
    ).catch(() => ({ status: 'delivery_unknown' }))

    return result.status
  }

  return {
    async propose(n: WhatsappNumber, t: ReplyTarget, text: string, inReplyTo?: string) {
      if (!n.maskedNumber || !t.latest || (inReplyTo && !t.quote))
        throw new Refused('Review requires a linked number and an available reference message.')
      await readyDrafts()
      const _id = new ObjectId()
      const id = _id.toHexString()
      const createdAt = new Date()

      if (!(await activeOwner(n.ownerId, createdAt))) throw new Refused('Account unavailable.')
      const row: Draft = {
        _id,
        botId: n.botId,
        userId: n.ownerId,
        teamId: n.teamId,
        account: n.maskedNumber,
        contactId: t.contactId,
        inReplyTo,
        reference: inReplyTo || t.latest,
        destination: destination(n, t),
        binding: binding(n, t),
        state: 'pending',
        revision: 1,
        createdAt,
        expiresAt: new Date(createdAt.getTime() + day),
        ...(keys ? { sealed: sealSessionValue(keys, 'draft:' + id, text) } : {}),
      }

      if (!keys && host && t.chatKey) {
        row.host = { generation: n.generation, chatKey: t.chatKey }
        if (!(await localDraft(host, row, 'write', text))) delete row.host
      }
      if (!keys && !row.host) {
        if (!hasRoom()) throw new Refused('There are too many pending replies.')
        holdText(id, { botId: n.botId, teamId: n.teamId, userId: n.ownerId }, text)
      }
      await drafts()
        .insertOne(row)
        .catch(async (error) => {
          forgetText(id)
          if (host && row.host) await localDraft(host, row, 'delete').catch(() => undefined)
          throw error
        })

      return { status: 'pending_review' }
    },

    async list(owner: Owner, contactId: string, deps: BotToolDeps) {
      if (!(await activeOwner(owner.userId, new Date()))) return []
      const rows = drafts()
        .find({
          ...owner,
          contactId,
          state: 'pending',
          expiresAt: { $gt: new Date() },
        })
        .sort({ _id: 1 })
        .batchSize(10)
      const result = []

      for await (const row of rows) {
        const text = await content(row)

        if (!text || row.expiresAt.getTime() <= Date.now()) continue
        const live = await current(row, deps)

        result.push({
          id: row._id.toHexString(),
          revision: row.revision,
          account: row.account,
          reference: row.reference,
          ...(live?.target.group ? { groupCode: groupCode(row.contactId) } : {}),
          ...(live && live.target.latest !== row.reference ? { latest: live.target.latest } : {}),
          text,
          valid: Boolean(live),
        })
        if (result.length === 10) break
      }

      return result
    },

    async review(owner: Owner, id: string, revision: number, deps: BotToolDeps) {
      const filter = pending(owner, id, revision)
      const row = await drafts().findOne(filter)

      if (!row) return { status: 'unavailable' }
      const live = await current(row, deps, true)

      if (!live?.target.latest) return { status: 'unavailable' }
      const changed = await drafts().updateOne(filter, {
        $set: {
          binding: binding(live.number, live.target),
          reference: row.inReplyTo || live.target.latest,
        },
        $inc: { revision: 1 },
      })

      return { status: changed.modifiedCount ? 'reviewed' : 'review_again' }
    },

    async decide(
      owner: Owner,
      id: string,
      revision: number,
      deps: BotToolDeps,
      action: 'send' | 'discard',
      edit?: string,
    ) {
      const filter = pending(owner, id, revision)
      const row = await drafts().findOneAndUpdate(
        filter,
        { $set: { state: 'sending' } },
        { returnDocument: 'after' },
      )

      if (!row) return { status: 'review_again' }
      const status =
        action === 'discard'
          ? 'discarded'
          : await deliver(row, deps, edit).catch(() => 'unavailable')
      const claimed = { _id: row._id, revision, state: 'sending' as const }

      if (status === 'unavailable' || status === 'review_again') {
        await drafts().updateOne(claimed, { $set: { state: 'pending' }, $inc: { revision: 1 } })
      } else {
        forgetText(id)
        await drafts().deleteOne(claimed)
        if (host && row.host) await localDraft(host, row, 'delete').catch(() => undefined)
      }
      console.info('whatsapp.draft_decision', {
        status,
        elapsedMs: Date.now() - row.createdAt.getTime(),
      })

      return { status }
    },
  }
}
