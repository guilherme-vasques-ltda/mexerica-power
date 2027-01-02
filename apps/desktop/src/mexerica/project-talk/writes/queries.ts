// What was prepared and what is saved but not yet in the folder, both read from this computer only
// (MEP-2716).
import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../../lib/query/client'
import { request } from '../../projects/client'

import type { BringList, ProjectRequest } from '../../../../shared/mexerica/project-writes'

export function useProjectWrites(
  teamId: string,
  projectId: string,
  /** Messages whose answers are over: listing one closes what can be saved of it. */
  messageIds: string[],
  enabled: boolean,
) {
  const key = ['project-writes', teamId, projectId] as const
  const requests = useQuery(
    {
      queryKey: [...key, 'requests', messageIds],
      queryFn: async () =>
        (await request(teamId, {
          kind: 'projectWrites',
          projectId,
          messageIds,
        })) as ProjectRequest[] | null,
      enabled: enabled && messageIds.length > 0,
    },
    queryClient,
  )
  const bring = useQuery(
    {
      queryKey: [...key, 'bring'],
      queryFn: async () =>
        (await request(teamId, { kind: 'projectBring', projectId })) as BringList | null,
      enabled,
    },
    queryClient,
  )

  return {
    requests: requests.data ?? [],
    bring: bring.data ?? { files: [], folders: {} },
    refresh: () => queryClient.invalidateQueries({ queryKey: key }),
  }
}
