// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { channelUploadPart } from '@/lib/agent/channel-attachments'
import { AppError } from '@/lib/errors'
import { fileTransferGroups } from '@/models'

import {
  answerFileLabel,
  ANSWER_FILE_LIMIT,
  canAttachAnswers,
  privateAnswerConversation,
  questionsOf,
} from './scope'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionAnswer } from '@/lib/agent/decision-channel-reply'

type Part = Awaited<ReturnType<typeof channelUploadPart>>
export type AnswerAttachment = { index: number; part: Part }

export function answerHasAttachments(answer: DecisionAnswer) {
  return Boolean(
    answer.attachments?.length || answer.questions?.some((item) => item.attachments?.length),
  )
}

function unavailable() {
  return new AppError(
    409,
    'decision_not_answerable',
    'These files cannot be added to this question',
  )
}

/** Looks up real, completed uploads in the answerer's own conversation and question. */
export async function validateAnswerAttachments(args: {
  conversation: AgentConversation
  request: InputRequest
  actorId: string
  teamId: string
  answer: DecisionAnswer
  expectedRevision?: number
}): Promise<AnswerAttachment[]> {
  const { conversation, request, actorId, teamId, answer, expectedRevision } = args
  const revision = request.revision ?? 0

  if (
    !privateAnswerConversation(conversation, actorId) ||
    teamId !== conversation.teamId ||
    !canAttachAnswers(request) ||
    expectedRevision !== revision
  )
    throw unavailable()
  const questions = questionsOf(request)
  const answers = request.questions?.length ? answer.questions : [answer]

  if (
    !answers ||
    answers.length !== questions.length ||
    (request.questions?.length ? answer.attachments?.length : answer.questions !== undefined)
  )
    throw unavailable()

  const claimed = new Set<string>()
  const rows = answers.flatMap(({ attachments, choices, text }, index) => {
    if (!attachments?.length) {
      if (text?.trim() || choices?.some((choice) => choice.trim())) return []

      throw new AppError(400, 'invalid_request', 'Answer every question before submitting')
    }
    const question = questions[index]!

    if (choices?.length || question.options?.length) throw unavailable()

    return attachments.map((id) => {
      if (!ObjectId.isValid(id) || claimed.has(id)) throw unavailable()
      claimed.add(id)

      return { index, id }
    })
  })

  if (claimed.size > ANSWER_FILE_LIMIT) throw unavailable()

  return Promise.all(
    rows.map(async ({ index, id }) => {
      const group = await fileTransferGroups().findOne({
        _id: new ObjectId(id),
        teamId: new ObjectId(teamId),
        userId: actorId,
        sessionId: conversation.sessionId,
        label: answerFileLabel(request.id, revision, index),
        direction: 'upload',
        expiresAt: { $gt: new Date() },
        status: 'ready',
      })

      if (!group) throw unavailable()
      const part = await channelUploadPart(teamId, actorId, id)

      if (part.files.length !== 1) throw unavailable()

      return { index, part }
    }),
  )
}
