import {
  instructionReviewPath,
  parseInstructionReview,
  readInstructionReviewOffer,
} from '../../shared/mexerica/instruction-review.ts'
import { call } from '../atlas/client.ts'

import type { InstructionReviewRequest } from '../../shared/mexerica/instruction-review.ts'

const TIMEOUT_MS = 5000

export async function reviewInstructions(
  { teamId, sessionId, instructions }: InstructionReviewRequest,
  send: typeof call<unknown> = call,
) {
  let status = 0

  try {
    const answer = await send(
      'POST',
      instructionReviewPath(sessionId),
      { instructions, teamId },
      {
        retry: false,
        timeoutMs: TIMEOUT_MS,
        onHttpError: (code) => {
          status = code
        },
      },
    )

    const review = parseInstructionReview(answer, instructions)

    if (!review) throw new Error('Unreadable instructions review')

    return review
  } catch (error) {
    if (status === 404) return null
    throw error
  }
}

export const instructionReviewChannels = {
  'mexerica:instructionReviewOffered': () =>
    readInstructionReviewOffer((path) => call('GET', path, undefined, { timeoutMs: TIMEOUT_MS })),
  'mexerica:reviewInstructions': (_event: unknown, request: InstructionReviewRequest) =>
    reviewInstructions(request),
}
