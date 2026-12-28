import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { listPublicLinks } from './client'
import { useDrivePublicLinks } from './useDriveEnabled'

import type { DriveTarget, LinkedItem } from './contract'
import type { DriveItem } from './items'

export const publicLinksKey = (teamId: string, userId: string) => [
  ...queryKeys.team(teamId),
  'drive',
  userId,
  'public-links',
]

/** The public links of one place. A Bot's space has none. */
export function usePublicLinks(teamId: string, userId: string, target: DriveTarget | null) {
  const enabled = useDrivePublicLinks() && target !== null && target.scope !== 'bot'

  return useQuery(
    {
      queryKey: [...publicLinksKey(teamId, userId), target],
      queryFn: () => listPublicLinks(teamId, target!),
      enabled,
      staleTime: 0,
      retry: false,
    },
    queryClient,
  )
}

export function linkedItem(item: DriveItem): LinkedItem {
  if (item.type === 'folder') return { kind: 'folder', item: item.path }

  return item.type === 'file'
    ? { kind: 'file', item: item.file.id }
    : { kind: 'document', item: item.doc.id }
}
