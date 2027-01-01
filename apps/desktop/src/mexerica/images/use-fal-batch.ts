import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { parseFalBatch } from './fal-batch'
import { imageProblem } from './problems'
import { imagesKey } from './use-images'

import type { FalBatch, FalBatchState } from './fal-batch'

const batchKey = (userId: string, batchId: string) =>
  [...imagesKey(userId), 'batch', batchId] as const

const ASK_EVERY_MS: Partial<Record<FalBatchState, number>> = { preparing: 2000, waiting: 30_000 }

/** Null when the server has no such batch for this person: the card shows nothing. */
export function useFalBatch(userId: string, batchId: string) {
  return useQuery(
    {
      queryKey: batchKey(userId, batchId),
      queryFn: async (): Promise<FalBatch | null> => {
        const answer = await window.api.mexericaImages({ kind: 'batch', batchId })

        return answer === null ? null : parseFalBatch(answer)
      },
      enabled: Boolean(userId && batchId),
      refetchInterval: ({ state: { data } }) => (data && ASK_EVERY_MS[data.state]) ?? false,
    },
    queryClient,
  )
}

/** The person's yes to exactly what the card shows, or their no. */
export function useFalBatchDecision(userId: string, { id: batchId, digest }: FalBatch) {
  const queryKey = batchKey(userId, batchId)

  return useMutation(
    {
      mutationFn: async (decision: 'approve' | 'refuse') =>
        parseFalBatch(
          await window.api.mexericaImages(
            decision === 'approve'
              ? { kind: 'approveBatch', batchId, digest }
              : { kind: 'refuseBatch', batchId },
          ),
        ),
      networkMode: 'always',
      // An answer to a question asked before the decision would put the card back.
      onMutate: () => queryClient.cancelQueries({ queryKey }),
      onSuccess: (decided) => queryClient.setQueryData(queryKey, decided),
      onError: (err) => {
        toast.apiError(t('Could not update this batch'), err, { safeDescription: imageProblem })
        void queryClient.invalidateQueries({ queryKey })
      },
    },
    queryClient,
  )
}
