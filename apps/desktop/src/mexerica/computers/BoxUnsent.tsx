import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { unsentItems } from '../conversation-move/movePlan'

/** In the question before deleting a cloud computer: what exists only there, read each time it opens. */
export function BoxUnsent({ deviceId, teamId }: { deviceId: string; teamId: string }) {
  const { data, isFetching } = useQuery(
    {
      queryKey: queryKeys.boxUnsent(teamId, deviceId),
      queryFn: async () => (await api.boxUnsent(deviceId, teamId)).unsent,
      gcTime: 0,
      retry: false,
    },
    queryClient,
  )

  if (isFetching)
    return (
      <span role="status" className="block">
        {t('Checking for work that was not sent to GitHub…')}
      </span>
    )
  // An older server cannot answer, which is not the same as having nothing to lose.
  if (!data || data.state === 'unknown')
    return (
      <span role="status" className="block font-semibold text-status-attention">
        {t('Could not check this computer. It may have work that was not sent to GitHub.')}
      </span>
    )
  const items = data.state === 'changed' ? unsentItems(data) : undefined

  return (
    <span role="status" className="block">
      {data.state === 'clean' && t('Every project in it was sent to GitHub.')}
      {items && (
        <strong className="block text-status-danger">
          {t('Only on this computer, not sent to GitHub: {items}.', { items })}
        </strong>
      )}
      {data.state === 'changed' && data.noRemote && (
        <strong className="block text-status-danger">
          {t('A project in it has no copy on GitHub.')}
        </strong>
      )}{' '}
      {t('Files outside a project were not checked.')}
    </span>
  )
}
