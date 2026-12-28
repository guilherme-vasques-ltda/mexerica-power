import { useQuery } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { DRIVE_RECHECK_MS } from './browser'
import { linkedFile } from './client'
import { DriveDetails } from './DriveDetails'
import { start } from './library'
import { libraryItems } from './listing'
import { useDriveDownload } from './useDriveLibrary'

import type { DriveTarget } from './contract'
import type { DriveLink as Link } from './links'

type Props = {
  teamId: string
  userId: string
  onClose: () => void
  link: Link | null
}

/** A link grants nothing. The signed-in account reads metadata, then chooses whether to download. */
export function DriveLink({ teamId, userId, link, onClose }: Props) {
  const download = useDriveDownload(teamId)
  const result = useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'drive', userId, 'file-link', link],
      enabled: Boolean(link?.fileId),
      queryFn: () => linkedFile(teamId, link!.target, link!.fileId!, link!.folder),
      gcTime: 0,
      staleTime: 0,
      refetchInterval: DRIVE_RECHECK_MS,
      retry: false,
    },
    queryClient,
  )
  const file = result.data

  if (link && result.isPending)
    return (
      <p role="status" className="p-6">
        {t('Loading…')}
      </p>
    )
  if (!link || result.isError || !file)
    return (
      <div className="flex flex-col items-start gap-3 p-6">
        <p role="alert">{t('Not available')}</p>
        <div className="flex gap-2">
          {link && (
            <Button variant="secondary" onClick={() => void result.refetch()}>
              {t('Retry')}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t('Drive')}
          </Button>
        </div>
      </div>
    )
  const target: DriveTarget = link.target
  const location = { ...start('team.drive', file.folder), target }
  const [row] = libraryItems({ files: [file], docs: [], folders: [] }, location, [], userId, false)

  return (
    <div className="mx-auto w-full max-w-md overflow-y-auto p-6 text-[13px]">
      <DriveDetails
        row={row!}
        teamId={teamId}
        userId={userId}
        location={location}
        entries={[]}
        users={[]}
        onClose={onClose}
        busy={download.isPending}
        onOpen={() => download.mutate({ from: target, file })}
      />
    </div>
  )
}
