import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { usePrivateMediaCovered } from '../broadcast-mode/usePrivateMediaCovered'
import { ModalBody } from '../dialog/ModalLayout'

import { albumBySource, imageIsNew, parseAlbumVisit, recordAlbumPage } from './album'
import { AlbumThumbnail } from './AlbumThumbnail'
import { OutputImage } from './OutputImage'
import { PrivateMediaPosition } from '../broadcast-mode/mediaLabel'

import type { WorkImage } from '../../../shared/mexerica/work-images'

type Props = {
  teamId: string
  userId: string
  sessionId: string
  onOpenSession: (id: string) => void
}

export function WorkImageAlbum(props: Props) {
  const [open, setOpen] = useState(false)
  const title = t('Image album')

  return (
    <>
      <Button variant="secondary" size="xs" onClick={() => setOpen(true)}>
        {title}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} width={760}>
        {open && (
          <AlbumContent
            {...props}
            onOpenSession={(id) => {
              setOpen(false)
              props.onOpenSession(id)
            }}
          />
        )}
      </Modal>
    </>
  )
}

function AlbumName({ image }: { image: WorkImage }) {
  const covered = usePrivateMediaCovered(image.id)

  return <span className="min-w-0 flex-1 break-words">{covered ? t('Image') : image.fileName}</span>
}

function AlbumContent({ teamId, userId, sessionId, onOpenSession }: Props) {
  const key = JSON.stringify(['work-image-album', userId, teamId, sessionId])
  const [visit] = useState(() => parseAlbumVisit(readAccountStorage(key)))
  const [clock, setClock] = useState(() => Date.now())
  const album = useInfiniteQuery(
    {
      queryKey: queryKeys.workAlbum(teamId, userId, sessionId),
      queryFn: ({ pageParam }) =>
        window.api.mexericaWorkImages(teamId, sessionId, pageParam ?? undefined),
      initialPageParam: null as string | null,
      getNextPageParam: (page) => page?.next,
      gcTime: 0,
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
    },
    queryClient,
  )
  const first = album.data?.pages[0]

  useEffect(() => {
    if (!first || album.isFetching || album.isError) return
    const at = Date.parse(first.readAt)
    const images = album.data?.pages.flatMap((page) => page?.images ?? []) ?? []
    const latest = parseAlbumVisit(readAccountStorage(key))

    writeAccountStorage(key, JSON.stringify(recordAlbumPage(latest, images, at)))
  }, [first, album.data, album.isFetching, album.isError, key])

  const now = Math.max(clock, first ? Date.parse(first.readAt) : 0)
  const sources = albumBySource(album.data?.pages.flatMap((page) => page?.images ?? []) ?? [], now)
  const nextExpiry = Math.min(
    ...sources.flatMap((photos) => photos.map((photo) => Date.parse(photo.expiresAt))),
  )

  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return
    const timer = setTimeout(() => setClock(Date.now()), Math.max(1, nextExpiry - Date.now()))

    return () => clearTimeout(timer)
  }, [nextExpiry])

  const download = async (image: WorkImage) => {
    const { sessionId, groupId, id: fileId, fileName } = image

    try {
      const saved = await api.fileTransferDownloadOne({
        teamId,
        sessionId,
        groupId,
        fileId,
        fileName,
      })

      if (saved.saved) toast.success(t('Saved'), fileName)
    } catch (error) {
      toast.apiError(t('Download failed'), error)
    }
  }

  return (
    <ModalBody className="space-y-4 py-4">
      {first === null || album.isError ? (
        <div role="status" className="flex flex-wrap items-center gap-2">
          <span>{t('Images are not available here')}</span>
          <Button size="xs" variant="secondary" onClick={() => void album.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      ) : !first || album.isRefetching ? (
        <div role="status">{t('Loading…')}</div>
      ) : sources.length === 0 && !album.hasNextPage ? (
        <p role="status">{t('Nothing here yet')}</p>
      ) : (
        <>
          {sources.map((images) => {
            const source = images[0]!

            return (
              <section key={source.sessionId} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0 break-words font-medium">{source.source}</h3>
                  <Button size="xs" variant="ghost" onClick={() => onOpenSession(source.sessionId)}>
                    {t('Open conversation')}
                  </Button>
                </div>
                <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
                  {images.map((image, index) => (
                    <li key={image.id} className="min-w-0 space-y-1">
                      <PrivateMediaPosition value={images.length > 1 ? index + 1 : undefined}>
                        <AlbumThumbnail image={image} teamId={teamId} />
                      </PrivateMediaPosition>
                      <div className="flex flex-wrap items-center gap-1">
                        <AlbumName image={image} />
                        {imageIsNew(image, visit) && (
                          <span className="text-secondary">{t('New')}</span>
                        )}
                        <OutputImage
                          teamId={teamId}
                          sessionId={image.sessionId}
                          groupId={image.groupId}
                          fileId={image.id}
                          fileName={image.fileName}
                          contentType={image.contentType}
                          onDownload={() => void download(image)}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
          {album.hasNextPage && (
            <Button
              size="xs"
              variant="secondary"
              disabled={album.isFetchingNextPage}
              onClick={() => void album.fetchNextPage()}
            >
              {album.isFetchingNextPage ? t('Loading…') : t('Load more')}
            </Button>
          )}
        </>
      )}
    </ModalBody>
  )
}
