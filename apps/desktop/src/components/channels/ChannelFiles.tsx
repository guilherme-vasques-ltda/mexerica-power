// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQueries } from '@tanstack/react-query'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { queryKeys } from '../../lib/query/keys'
import { DownloadGroups } from '../agent/panel/DownloadGroups'
import { UploadedFilesCard } from '../agent/panel/uploadedFilesCard'

import type { channelFiles } from './postFiles'

/** The backend's own no: expired, deleted, or not for this reader. Asking again changes nothing. */
const GONE = new Set(['transfer_expired', 'transfer_not_found', 'not_found', 'forbidden'])

/** An agent's pushed files, drawn as the files its own chat shows. */
export function PushedFiles({
  teamId,
  channelId,
  groupIds,
}: {
  teamId: string
  /** Posted in a chat: read through it. Otherwise with the team's access. */
  channelId?: string
  groupIds: readonly string[]
}) {
  // Kept only while mounted, so reopening a chat reads again. Meanwhile files that came, or are gone,
  // are not read again; a read that failed is, on focus and once the network is back.
  const reads = useQueries({
    queries: [...new Set(groupIds)].map((groupId) => ({
      queryKey: queryKeys.postedFiles(teamId, channelId, groupId),
      queryFn: () =>
        api.fileTransferResolve({ teamId, groupId, channelId }).catch((error: unknown) => {
          if (GONE.has(parseAtlasError(error).code ?? '')) return null
          throw error
        }),
      staleTime: Infinity,
      gcTime: 0,
      // A server on this computer answers without a network. 'always' alone would skip reconnecting.
      networkMode: 'always' as const,
      refetchOnReconnect: true,
    })),
  })
  // Drawn together, once each was answered or failed: a later read of one never hides the others.
  const groups = reads.every((read) => read.isFetched || read.failureCount > 0)
    ? // Gone or expired: the words still stand on their own.
      reads.flatMap((read) => read.data ?? [])
    : []

  return <DownloadGroups groups={groups} teamId={teamId} channelId={channelId} />
}

/** A post's files, drawn with the conversation's cards. */
export function ChannelFiles({
  files,
  teamId,
  channelId,
  mine,
}: {
  files: ReturnType<typeof channelFiles>
  teamId: string
  channelId: string
  mine: boolean
}) {
  return (
    <>
      {files.uploads.map((part, i) => (
        <UploadedFilesCard
          key={`u${String(i)}`}
          part={part}
          teamId={teamId}
          channelId={channelId}
          alignEnd={mine}
        />
      ))}
      {files.downloads.length > 0 && (
        <PushedFiles teamId={teamId} channelId={channelId} groupIds={files.downloads} />
      )}
    </>
  )
}
