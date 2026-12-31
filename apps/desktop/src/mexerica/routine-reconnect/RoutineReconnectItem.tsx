import { useMutation } from '@tanstack/react-query'
import { CirclePause } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { request } from '../berga/client'
import { bergaKeys } from '../berga/queries'

import type { BergaAttentionItem } from '../berga/contract'

export function RoutineReconnectItem({
  item,
  teamId,
  userId,
}: {
  item: BergaAttentionItem
  teamId: string
  userId: string
}) {
  const { routineId, recoveryId, routineReconnect } = item
  const choice = useMutation(
    {
      mutationFn: async (choice: 'run' | 'wait') => {
        if (!routineId || !recoveryId) return
        const result = await request(teamId, {
          kind: 'routineReconnect',
          id: routineId,
          recoveryId,
          choice,
        })

        if (!(result as { accepted?: boolean }).accepted)
          toast.info(t('This choice is no longer available.'))
      },
      onError: () => toast.error(t('Could not save your choice')),
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: bergaKeys.attention(teamId, userId) }),
    },
    queryClient,
  )

  return (
    <li className="flex items-start gap-2.5 px-4 py-2.5 text-[12.5px]">
      <CirclePause
        aria-hidden
        className="mt-0.5 size-5 shrink-0 text-tertiary"
        strokeWidth={1.75}
      />
      <div className="min-w-0 flex-1">
        <p className="break-words text-main">{item.title}</p>
        <p className="text-secondary">
          {routineReconnect === 'waiting'
            ? t('Waiting for the account to reconnect.')
            : routineReconnect === 'ready'
              ? t('This routine missed its time while the account was disconnected.')
              : t('Check the account and the routine before running again.')}
        </p>
        {routineReconnect !== 'waiting' && (
          <div className="mt-2 flex flex-wrap gap-2">
            {routineReconnect === 'ready' && (
              <Button
                size="xs"
                variant="secondary"
                disabled={choice.isPending}
                onClick={() => choice.mutate('run')}
              >
                {t('Run once')}
              </Button>
            )}
            <Button
              size="xs"
              variant="secondary"
              disabled={choice.isPending}
              onClick={() => choice.mutate('wait')}
            >
              {t('Wait for the next run')}
            </Button>
          </div>
        )}
      </div>
    </li>
  )
}
