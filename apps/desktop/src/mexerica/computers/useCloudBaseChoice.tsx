import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { createCloudBase, useCloudWorkStatus } from './cloud-work'

import type { ReactNode } from 'react'

/** Add computer's base computer: offered once, to who has the cloud and no base yet. */
export function useCloudBaseChoice(teamId: string, onDone: () => void) {
  const { data, isError, refetch } = useCloudWorkStatus(teamId)
  const [chosen, setChosen] = useState(false)
  const availability = data?.availability
  const offered =
    availability !== undefined &&
    !availability.base &&
    !availability.baseElsewhere &&
    (availability.available || ['no_hours', 'busy'].includes(availability.reason))
  const create = useMutation(
    {
      mutationFn: () => createCloudBase(teamId, t('Base computer')),
      onSuccess: onDone,
      onError: (error) => toast.apiError(t('Could not create the base computer'), error),
    },
    queryClient,
  )
  const action: ReactNode = offered && chosen && (
    <Button
      size="sm"
      disabled={create.isPending || !availability.available}
      onClick={() => create.mutate()}
    >
      {t('Create base computer')}
    </Button>
  )

  return {
    offered,
    chosen,
    choose: () => setChosen(true),
    availability,
    action,
    retry: isError && !data ? () => void refetch() : undefined,
  }
}
