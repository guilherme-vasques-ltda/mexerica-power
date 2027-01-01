// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQueries } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState } from 'react'

import { api } from '../../../api'
import { queryKeys } from '../../../lib/query/keys'

import { SvgButton } from '../../../mexerica/svg-frame/SvgButton'

import { copyTransferImage } from './copyTransferImage'
import { ImageLightbox } from './ImageLightbox'
import { VideoThumb } from './MediaPreview'
import { ImageAttachmentThumb } from './messageInline'
import { MEDIA_BOX, previewKind, transferExpired, transferIsGone } from './transferDownloads'
import { PrivateMediaPosition } from '../../../mexerica/broadcast-mode/mediaLabel'

import type { FileTransferFile } from '../../../types'
import type { TransferFailure } from './transferDownloads'
import type { LightboxImage } from './viewerItems'
import type { ReactNode } from 'react'

type Media = FileTransferFile & { groupId: string } & Exclude<LightboxImage, { pdf: unknown }>

// Inline previews for the images, videos and audio in a transfer group (or several,
// drawn as one row with one pager), whichever side sent it. Presigned URLs last minutes, so a preview that breaks after
// its links have aged re-resolves them. Every one gets the same square, drawn
// empty while the links resolve; the preview opens any of them full size (or
// plays it) and steps through all of them. `children` receives the names of
// the files actually previewed (null while resolving), so a card can list
// every other file as a row.
export function TransferPreviews({
  teamId,
  groupId,
  expected,
  onDownload,
  alignEnd = false,
  channelId,
  children,
}: {
  teamId: string
  groupId: string | readonly string[]
  /** How many previews the group should have, drawn as empty boxes until resolved. */
  expected: number
  /** Right-align the thumbnails, for files the user sent. */
  alignEnd?: boolean
  onDownload?: (file: FileTransferFile & { groupId: string }) => void
  /** A chat's files load through the chat, so every member sees them. */
  channelId?: string
  children?: (
    previewed: ReadonlySet<string> | null,
    failure: TransferFailure | null,
    reread: () => void,
  ) => ReactNode
}) {
  /** The picture open full size, by id: a group that comes late moves the others along the row. */
  const [preview, setPreview] = useState<string | null>(null)
  const reads = useQueries({
    queries: (typeof groupId === 'string' ? [groupId] : groupId).map((id) => ({
      queryKey: queryKeys.transferPreviews(teamId, channelId, id),
      queryFn: () =>
        api
          .fileTransferResolve({ teamId, groupId: id, ...(channelId ? { channelId } : {}) })
          .then((resolved) => resolved.files.map((f) => ({ ...f, groupId: id })))
          .catch((error: unknown) => {
            // An expired group has nothing to show; the others still do.
            if (transferExpired(error)) return null
            if (transferIsGone(error)) return 'unavailable' as const
            throw error
          }),
      // Links that came stay until one breaks; a read that failed goes again on focus and reconnect.
      staleTime: Infinity,
      // The links last minutes: a message drawn again signs new ones.
      gcTime: 0,
      // A server on this computer answers without a network. 'always' alone would skip reconnecting.
      networkMode: 'always' as const,
      refetchOnReconnect: true,
    })),
  })
  // Drawn together, once each was answered or failed. A group that comes later never turns what is
  // drawn back into empty boxes.
  const [drawn, setDrawn] = useState(false)
  const settled = reads.every((read) => read.isFetched || read.failureCount > 0)

  if (settled && !drawn) setDrawn(true)
  const rowClass = clsx('mb-2 flex flex-wrap gap-2', alignEnd && 'justify-end')

  if (!settled && !drawn)
    return (
      <>
        <div className={rowClass}>
          {Array.from({ length: expected }, (_, i) => (
            <ImageAttachmentThumb key={i} size="md" fileName="" />
          ))}
        </div>
        {children?.(null, null, () => {})}
      </>
    )
  // A link that fails right after resolving is broken, not expired: don't loop.
  const retry = () => {
    for (const read of reads)
      if (Date.now() - read.dataUpdatedAt > 60_000) void read.refetch({ cancelRefetch: false })
  }
  const media = reads
    .flatMap((read) => (Array.isArray(read.data) ? read.data : []))
    .flatMap((f): Media[] => {
      const kind = previewKind(f)

      if (!f.downloadUrl || !kind) return []
      if (kind === 'svg')
        return [{ ...f, svg: { teamId, groupId: f.groupId, fileId: f.id, channelId } }]

      return [{ ...f, url: f.downloadUrl, video: kind === 'video', audio: kind === 'audio' }]
    })
  const open = media.findIndex((f) => f.id === preview)
  const failed = reads.filter((read) => read.isError || read.data === 'unavailable')
  const gone = reads.some((read) => read.data === null)
  const failure: TransferFailure | null = failed.length ? 'error' : gone ? 'gone' : null
  const reread = () => {
    for (const read of failed) void read.refetch({ cancelRefetch: false })
  }

  return (
    <>
      {media.length > 0 && (
        <div className={rowClass}>
          {media.map((f, n) => (
            <PrivateMediaPosition key={f.id} value={media.length > 1 ? n + 1 : undefined}>
              {'svg' in f ? (
                <SvgButton
                  key={f.id}
                  source={f.svg}
                  name={f.fileName}
                  className={clsx('shrink-0', MEDIA_BOX)}
                  onOpen={() => setPreview(f.id)}
                />
              ) : f.video || f.audio ? (
                <VideoThumb
                  key={f.id}
                  itemKey={f.id}
                  url={f.url}
                  name={f.fileName}
                  audio={f.audio}
                  onOpen={() => setPreview(f.id)}
                  onError={retry}
                />
              ) : (
                <ImageAttachmentThumb
                  key={f.id}
                  size="md"
                  url={f.url}
                  fileName={f.fileName}
                  transfer={f}
                  onOpen={() => setPreview(f.id)}
                  onError={retry}
                />
              )}
            </PrivateMediaPosition>
          ))}
          <ImageLightbox
            images={media}
            index={open < 0 ? null : open}
            onIndexChange={(i) => setPreview(i === null ? null : media[i].id)}
            onDownload={onDownload && ((i) => onDownload(media[i]))}
            onCopy={(i) => {
              const { groupId: transferGroupId, id, fileName, contentType } = media[i]

              void copyTransferImage({
                teamId,
                channelId,
                groupId: transferGroupId,
                fileId: id,
                fileName,
                contentType,
              })
            }}
          />
        </div>
      )}
      {children?.(new Set(media.map((f) => f.fileName)), failure, reread)}
    </>
  )
}
