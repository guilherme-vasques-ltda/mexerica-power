// A question leaves the open list once answered, and its card stays in the conversation: the
// record of what was closed keeps the details, and the owner reads them from it.
import type { ClosedInputRequest } from '@/lib/agent/db/closed-input-requests'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { Document } from 'mongodb'

/** What the closed record keeps of a request: nothing for one without details. */
export function closedDetails({ optionDetails, questions }: InputRequest) {
  return {
    ...(optionDetails && { optionDetails }),
    ...(questions?.some((question) => question.optionDetails) && { questions }),
  }
}

/** The same, for the update pipeline that closes a request held in `$$req`. */
export const CLOSED_DETAILS_PIPELINE: Document = {
  optionDetails: '$$req.optionDetails',
  questions: {
    $cond: [
      {
        $gt: [
          {
            $size: {
              $filter: {
                input: { $ifNull: ['$$req.questions', []] },
                as: 'question',
                cond: { $isArray: '$$question.optionDetails' },
              },
            },
          },
          0,
        ],
      },
      '$$req.questions',
      '$$REMOVE',
    ],
  },
}

/** By request id, for the cards the transcript draws from the call, which names no picture. */
export function closedOptionDetails(closed: readonly ClosedInputRequest[] = []) {
  return closed
    .filter((request) => request.optionDetails ?? request.questions)
    .map(({ id: requestId, optionDetails, questions }) => ({
      requestId,
      ...(optionDetails && { optionDetails }),
      ...(questions && {
        questions: questions.map(({ question, optionDetails: details }) => ({
          question,
          ...(details && { optionDetails: details }),
        })),
      }),
    }))
}
