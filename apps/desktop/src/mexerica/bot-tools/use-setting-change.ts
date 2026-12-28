import { useMutation } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { queryClient } from '../../lib/query/client'

import type { QueryKey } from '@tanstack/react-query'

/** Shows the change at once; a refused one puts the value back and says why. */
export function useSettingChange<T>(
  queryKey: QueryKey,
  save: (value: T) => Promise<T>,
  text: { changeFailed: () => string; unknownFailure: () => string },
) {
  return useMutation(
    {
      mutationKey: queryKey,
      mutationFn: save,
      onMutate: async (value) => {
        await queryClient.cancelQueries({ queryKey })
        const before = queryClient.getQueryData<T | null>(queryKey)

        queryClient.setQueryData(queryKey, value)

        return { before }
      },
      onError: (err, _value, context) => {
        queryClient.setQueryData(queryKey, context?.before)
        toast.apiError(text.changeFailed(), err, { fallback: text.unknownFailure() })
      },
      onSuccess: (value) => queryClient.setQueryData(queryKey, value),
    },
    queryClient,
  )
}
