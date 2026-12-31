// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A step's question to one external Agent. The person approves the exact excerpt, who gets it and
// until when; the answer returns to that step once. It never starts a run or changes the step's status.
import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { sameBoundary } from '@/mexerica/reserved-bots/boundary'

import { isBergaOrigin, stepField } from './dispatch-deps'
import { bergaRequests, isSettled } from './dispatch-store'

import type { BergaRequestDoc, BergaScope } from './dispatch-store'
import type { ClientSession } from 'mongodb'

export type StoredConsultation = {
  id: string
  linkId: string
  channel: string
  /** The authorization the person saw; a new one needs a new approval. */
  epoch: string
  to: string
  /** The conversation where the excerpt will be read, as the person saw it. */
  title: string
  kind: 'direct' | 'room'
  text: string
  answerBy: Date
  approvedAt?: Date
  answer?: { text: string; at: Date; late: boolean }
}
/** On the bridge's side: the step its answer belongs to. */
export type ConsultationRef = { berga: string; index: number }
type Asked = { request: string; channel: string; consultation: ConsultationRef }

export async function originAllows(doc: BergaRequestDoc, channel: string) {
  const origin = await getConversationBySessionId(doc.originSessionId)

  return (
    origin?.userId === doc.userId &&
    origin.teamId === doc.teamId &&
    isBergaOrigin(origin) &&
    (await sameBoundary(origin.sessionId, channel))
  )
}

const asked = (scope: BergaScope, { request, consultation: { berga, index } }: Asked) => ({
  ...scope,
  _id: berga,
  status: { $ne: 'stopped' as const },
  [stepField(index, 'status')]: { $ne: 'stopped' },
  [stepField(index, 'consultation.id')]: request,
})

/** Whether the question may still be fetched (`pickup`) or answered. A paused request keeps it back. */
export async function consultationOpen(scope: BergaScope, turn: Asked, pickup = false) {
  if (!config.mexericaBergaConsultation) return false
  const doc = await bergaRequests().findOne(asked(scope, turn))

  return Boolean(doc && !(pickup && doc.pausedAt) && (await originAllows(doc, turn.channel)))
}

/** Joins the bridge's own transaction, so the answer is on both sides or on neither. */
export async function saveConsultationAnswer(
  scope: BergaScope,
  turn: Asked,
  text: string,
  session: ClientSession,
): Promise<boolean> {
  const { index } = turn.consultation
  const doc = await bergaRequests().findOne(asked(scope, turn), { session })
  const step = doc?.steps[index]

  if (!doc || !step) return false
  const at = new Date()
  const late = doc.status !== 'running' || isSettled(step) || doc.deadlineAt <= at
  const saved = await bergaRequests().updateOne(
    { ...asked(scope, turn), [stepField(index, 'consultation.answer')]: { $exists: false } },
    { $set: { [stepField(index, 'consultation.answer')]: { text, at, late } } },
    { session },
  )

  return saved.modifiedCount === 1
}
