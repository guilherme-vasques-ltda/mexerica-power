// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a request's own changes do to the questions its steps still have out.
import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'

import { ringFor } from '../bot-bridge/bell'
import { saveReceipts } from '../bot-bridge/receipts'
import { bridgeLinks } from '../bot-bridge/store'

import type { StoredConsultation } from './consultation'
import type { BergaRequestDoc, BergaScope } from './dispatch-store'

const unanswered = (doc: BergaRequestDoc) =>
  doc.steps.flatMap(({ consultation }) =>
    consultation?.approvedAt && !consultation.answer ? [consultation] : [],
  )
const queued = (scope: BergaScope, { id, linkId, epoch }: StoredConsultation) => ({
  teamId: scope.teamId,
  userId: scope.userId,
  _id: linkId,
  revoked: { $ne: true as const },
  'grants.epoch': epoch,
  turns: {
    $elemMatch: {
      request: id,
      epoch,
      state: { $in: ['pending' as const, 'claimed' as const] },
      expiresAt: { $gt: new Date() },
    },
  },
})

/** Whether the question can still bring an answer back. */
export async function stillOut(scope: BergaScope, consultation: StoredConsultation) {
  return Boolean(
    await bridgeLinks().findOne(queued(scope, consultation), { projection: { _id: 1 } }),
  )
}

async function each(doc: BergaRequestDoc, act: (item: StoredConsultation) => Promise<unknown>) {
  for (const consultation of unanswered(doc))
    await act(consultation).catch((error: unknown) => {
      logError('berga.consultation.queue_failed', error, { request_id: doc._id })
    })
}

/** A stopped request takes its questions out of the queue. */
export const cancelConsultations = (doc: BergaRequestDoc) =>
  each(doc, (consultation) =>
    withTransaction(async (session) => {
      const link = await bridgeLinks().findOneAndUpdate(
        queued(doc, consultation),
        { $set: { 'turns.$[target].state': 'canceled' } },
        {
          session,
          returnDocument: 'after',
          arrayFilters: [{ 'target.request': consultation.id, 'target.epoch': consultation.epoch }],
        },
      )

      if (link)
        await saveReceipts(
          doc,
          link._id,
          link.turns.filter((turn) => turn.request === consultation.id),
          session,
        )
    }),
  )

/** A request that goes on calls again for the questions its pause held back. */
export const callForConsultations = (doc: BergaRequestDoc) =>
  each(doc, async (consultation) => {
    if (await stillOut(doc, consultation)) await ringFor(consultation.linkId)
  })
