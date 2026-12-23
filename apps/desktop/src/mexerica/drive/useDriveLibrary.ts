import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { DRIVE_RECHECK_MS, recheckDriveBrowser } from './browser'
import {
  downloadDriveFile,
  listBrowserDocuments,
  listDocuments,
  listDriveFiles,
  listDriveTrash,
} from './client'
import { browse, canListFiles } from './library'

import type { DriveTarget } from './contract'
import type { Location } from './library'
import type { DrivePage } from '../../lib/teamOverviewNav'
import type { StoredFile } from '../files/contract'

type Options = {
  teamId: string
  userId: string
  page: DrivePage
  location: Location
  /** Only looks: the picker of a folder and a project's shortcut. */
  browseOnly?: boolean
  /** Opened from the main rail, whose access check follows a refusal here. */
  rail?: boolean
}

export function useDriveLibrary({ teamId, userId, page, location, browseOnly, rail }: Options) {
  const { folder, target } = location
  /** Access is checked again and again there, so a refusal shows at once. */
  const watched = browseOnly || rail
  const key = [...queryKeys.team(teamId), 'drive', userId]
  const wiki = page === 'team.wiki'
  const query = useDebouncedValue(wiki ? location.search : '', 220)
  const docs = useQuery(
    {
      queryKey: [...key, browseOnly ? 'browser-documents' : 'list', wiki, query],
      queryFn: () =>
        browseOnly ? listBrowserDocuments(teamId) : listDocuments(teamId, wiki, query),
      staleTime: 0,
      gcTime: 0,
      refetchInterval: watched ? DRIVE_RECHECK_MS : false,
      ...(watched ? { retry: false } : {}),
    },
    queryClient,
  )
  const trash = page === 'team.drive' && location.category === 'trash' && target !== null
  const showFiles = trash || (page === 'team.drive' && canListFiles(location))
  const files = useQuery(
    {
      queryKey: [
        ...key,
        browseOnly ? 'browser-files' : 'files',
        target,
        ...(trash ? ['', 'trash'] : [folder]),
      ],
      queryFn: () =>
        trash
          ? listDriveTrash(teamId, target)
          : listDriveFiles(teamId, target!, folder, browseOnly),
      enabled: showFiles,
      staleTime: 0,
      gcTime: 0,
      ...(watched ? { retry: false } : {}),
    },
    queryClient,
  )
  const download = useMutation(
    {
      mutationFn: ({ from, file }: { from: DriveTarget; file: StoredFile }) =>
        downloadDriveFile(teamId, from, file),
      onSuccess: (saved) => {
        if (saved) toast.success(t('File saved'))
      },
      onError: (error) => {
        toast.apiError(t('Could not download the file'), error)
      },
    },
    queryClient,
  )

  useEffect(() => {
    if (watched) recheckDriveBrowser(teamId, userId, docs.error ?? files.error)
  }, [watched, docs.error, files.error, teamId, userId])

  function refresh() {
    void docs.refetch()
    if (showFiles) void files.refetch()
  }
  const listing = showFiles && !files.isError ? files.data : undefined
  const rows = browse(docs.isError ? [] : (docs.data ?? []), listing, location, page)

  return {
    rows,
    refresh,
    wiki,
    canWrite: listing?.canWrite === true,
    canUpload: !trash && listing?.canWrite === true,
    /** The place is known to accept nothing from this person, or not known yet. */
    readOnly: showFiles && listing?.canWrite !== true,
    downloading: download.isPending ? download.variables.file.id : undefined,
    onDownload:
      browseOnly || trash
        ? undefined
        : (file: StoredFile) => {
            if (target) download.mutate({ from: target, file })
          },
    loading: docs.isPending || (showFiles && files.isPending),
    failed: docs.isError || (showFiles && files.isError),
  }
}
