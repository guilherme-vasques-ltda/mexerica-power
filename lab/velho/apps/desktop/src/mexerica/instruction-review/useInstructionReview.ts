import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { INSTRUCTION_REVIEW_MAX } from '../../../shared/mexerica/instruction-review'
import { queryClient } from '../../lib/query/client'

const PAUSE_MS = 500

/** The text once typing pauses, exactly as written: the review points at places in it. */
function usePausedText(text: string): string {
  const [paused, setPaused] = useState(text)

  useEffect(() => {
    const timer = window.setTimeout(() => setPaused(text), PAUSE_MS)

    return () => window.clearTimeout(timer)
  }, [text])

  return paused
}

/**
 * The review of the text in the editor, with the text it is about: the last one stays while
 * another loads. The text is kept only while it is on screen.
 */
export function useInstructionReview(teamId: string, sessionId: string, text: string) {
  const paused = usePausedText(text)
  const tooLong = paused.length > INSTRUCTION_REVIEW_MAX
  const offer = useQuery(
    {
      queryKey: ['team', teamId, 'instruction-review-offer'],
      queryFn: () => window.api.mexericaInstructionReviewOffered(),
      retry: false,
    },
    queryClient,
  )
  const offered = offer.data === true
  const review = useQuery(
    {
      queryKey: ['team', teamId, 'instruction-review', sessionId, paused],
      queryFn: async () => ({
        text: paused,
        review: await window.api.mexericaReviewInstructions({
          teamId,
          sessionId,
          instructions: paused,
        }),
      }),
      enabled: offered && !tooLong,
      // The last review stays while the next one loads, but never another Bot's.
      placeholderData: (last, query) =>
        query?.queryKey[1] === teamId && query.queryKey[3] === sessionId ? last : undefined,
      retry: false,
      staleTime: Infinity,
      gcTime: 0,
    },
    queryClient,
  )

  return { offered, tooLong, failed: review.isError, data: review.data }
}
