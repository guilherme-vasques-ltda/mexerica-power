// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountScoped } from '../../app/accountStorage.ts'

import { forgetAnswerFilesFor } from '../../mexerica/decision-answer-files/drafts.ts'
import { forgetDraftsFor } from '../../mexerica/question-drafts/drafts.ts'

import type { QuestionState } from '../../components/agent/panel/decisionFormModel.ts'
import type { ReplyQuestion } from '../../components/agent/panel/replyTarget.ts'

/** Where a form keeps its answer: under the id it is sent with, for that very wording of the question. */
export type UnsentPlace = { id: string; of: string; scope: string; revision?: number }

// Answers this window could not send, so their question opens with them again. In memory alone,
// never an approval's or a secret's, and `failed` only once the send was refused.
const unsent = new Map<string, { of: string; states: QuestionState[]; failed: boolean }>()

/** Undefined for anything but an ordinary question, whose card then comes back empty. */
export function unsentPlace(
  teamId: string | undefined,
  sessionId: string,
  question: ReplyQuestion | undefined,
  id = question?.id,
): UnsentPlace | undefined {
  if (!question?.ordinary || !id) return undefined
  const asked = { ...question, explain: undefined, snoozedUntil: undefined }

  return {
    id,
    of: accountScoped(JSON.stringify([teamId, sessionId, asked])),
    scope: accountScoped(JSON.stringify([teamId, sessionId, id])),
    revision: question.revision,
  }
}

/** Holds what a form is sending; a send with nothing to put back lets go of what was held. */
export function holdAnswer(place: UnsentPlace | undefined, states?: QuestionState[]) {
  if (place && states) unsent.set(place.id, { of: place.of, states, failed: false })
  else if (place) unsent.delete(place.id)
}

/** The form's answer that could not be sent, while its question is still the one it answered. */
export function unsentStates(place: UnsentPlace | undefined) {
  const held = place && unsent.get(place.id)

  return held?.failed && held.of === place?.of ? held.states : undefined
}

/** The answer last sent from any card of this question: still on its way, or refused. */
export function sentStates(place: UnsentPlace | undefined) {
  const held = place && unsent.get(place.id)

  return held?.of === place?.of ? held?.states : undefined
}

export const answerStillSending = (requestId: string) => unsent.get(requestId)?.failed === false

/** The send was refused: its answer waits on the card, unless the Bot changed the question. */
export function answerFailed(requestId: string, code: string | undefined) {
  const held = unsent.get(requestId)

  if (code === 'decision_changed') unsent.delete(requestId)
  else if (held) held.failed = true
}

/** The question was answered or dismissed: nothing is left to send. */
export function dropUnsent(requestId: string) {
  unsent.delete(requestId)
  forgetDraftsFor(requestId)
  forgetAnswerFilesFor(requestId)
}
