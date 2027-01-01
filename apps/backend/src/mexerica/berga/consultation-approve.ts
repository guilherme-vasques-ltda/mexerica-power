// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { linkProvider, supportsDelivery } from '../bot-bridge/providers'
import { channelGuard, source } from '../bot-bridge/store'
import { ask } from '../bot-bridge/turns'
import { originAllows } from './consultation'
import { stillOut } from './consultation-queue'
import { stepField } from './dispatch-deps'
import { bergaRequests, isSettled, requestView } from './dispatch-store'

import type { StoredConsultation } from './consultation'
import type { BergaRequestDoc, BergaScope } from './dispatch-store'

const LONGEST_WAIT_MS = 7 * 24 * 60 * 60_000
const changed = () =>
  new AppError(409, 'berga_consultation_changed', 'This question changed. Check it again.')
const refused = () =>
  new AppError(409, 'berga_consultation_refused', 'This question cannot be sent now.')

export type ConsultationDraft = Pick<
  StoredConsultation,
  'linkId' | 'channel' | 'text' | 'answerBy'
> & { index: number }

async function openStep(scope: BergaScope, requestId: string, index: number) {
  const doc = await bergaRequests().findOne({ _id: requestId, ...scope })
  const step = doc?.steps[index]

  if (!doc || !step) throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')

  return { doc, step, open: doc.status === 'running' && !doc.pausedAt && !isSettled(step) }
}

/** The recipient as authorized now: a connection that comes by to fetch, in a conversation of its own. */
async function recipient(
  scope: BergaScope,
  doc: BergaRequestDoc,
  { linkId, channel, answerBy }: Pick<StoredConsultation, 'linkId' | 'channel' | 'answerBy'>,
) {
  await channelGuard(scope, channel)
  const link = await source(scope, linkId)
  const grant = link?.grants.find((item) => item.channel === channel && !item.paused)

  if (
    !link ||
    !grant ||
    !supportsDelivery(linkProvider(link)) ||
    !(await originAllows(doc, channel))
  )
    throw refused()
  const wait = answerBy.getTime() - link.mongoNow.getTime()

  if (wait <= 0 || wait > LONGEST_WAIT_MS) throw refused()

  const title = (await getConversationBySessionId(channel))?.title ?? ''

  return { to: link.name, title, kind: grant.kind, epoch: grant.epoch }
}

const view = async (doc: BergaRequestDoc) =>
  requestView((await bergaRequests().findOne({ _id: doc._id })) ?? doc)

/** What would be sent, saved for the person to read. Nothing leaves until this exact one is approved. */
export async function previewConsultation(
  scope: BergaScope,
  requestId: string,
  { index, linkId, channel, text, answerBy }: ConsultationDraft,
) {
  const { doc, step, open } = await openStep(scope, requestId, index)
  const before = step.consultation

  if (!open) throw refused()
  if (before?.answer || (before?.approvedAt && (await stillOut(scope, before)))) throw changed()
  const target = await recipient(scope, doc, { linkId, channel, answerBy })
  const consultation: StoredConsultation = {
    id: randomUUID(),
    linkId,
    channel,
    text,
    answerBy,
    ...target,
  }
  const saved = await bergaRequests().updateOne(
    {
      _id: doc._id,
      ...scope,
      status: 'running',
      [stepField(index, 'consultation.id')]: before?.id ?? { $exists: false },
      [stepField(index, 'consultation.approvedAt')]: before?.approvedAt ?? { $exists: false },
      [stepField(index, 'consultation.answer')]: { $exists: false },
    },
    { $set: { [stepField(index, 'consultation')]: consultation } },
  )

  if (!saved.matchedCount) throw changed()

  return view(doc)
}

/** The person approves one preview by its id. Approving it again finds the same question. */
export async function approveConsultation(
  scope: BergaScope,
  requestId: string,
  { index, id }: { index: number; id: string },
) {
  const { doc, step, open } = await openStep(scope, requestId, index)
  const { consultation } = step

  if (consultation?.id !== id) throw changed()
  if (consultation.approvedAt) return requestView(doc)
  if (!open) throw refused()
  const { linkId, channel, text, epoch, answerBy } = consultation

  if ((await recipient(scope, doc, consultation)).epoch !== epoch) throw changed()
  await ask(scope, linkId, channel, id, text, {
    epoch,
    answerBy,
    consultation: { berga: doc._id, index },
    approve: async (session) => {
      const approved = await bergaRequests().updateOne(
        {
          _id: doc._id,
          ...scope,
          status: 'running',
          pausedAt: { $exists: false },
          [stepField(index, 'status')]: step.status,
          [stepField(index, 'consultation.id')]: id,
          [stepField(index, 'consultation.approvedAt')]: { $exists: false },
        },
        { $currentDate: { [stepField(index, 'consultation.approvedAt')]: true } },
        { session },
      )

      if (!approved.matchedCount) throw changed()
    },
  })

  return view(doc)
}
