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
import { ModalBody } from '../dialog/ModalLayout'

import { albumBySource, imageIsNew } from './album'
import { AlbumThumbnail } from './AlbumThumbnail'
import { OutputImage } from './OutputImage'

import type { WorkImage } from '../../../shared/mexerica/work-images'

export function WorkImageAlbum({
  teamId,
  userId,
  sessionId,
  onOpenSession,
}: {
  teamId: string
  userId: string
  sessionId: string
  onOpenSession: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [lastVisit, setLastVisit] = useState<string | null>(null)
  const key = JSON.stringify(['work-image-album', userId, teamId, sessionId])
  const title = t('Image album')
  const album = useInfiniteQuery(
    {
      queryKey: queryKeys.workAlbum(teamId, userId, sessionId),
      queryFn: ({ pageParam }) =>
        window.api.mexericaWorkImages(teamId, sessionId, pageParam ?? undefined),
      initialPageParam: null as string | null,
      getNextPageParam: (page) => page?.next,
      enabled: open,
      gcTime: 0,
      refetchOnWindowFocus: false,
    },
    queryClient,
  )
  const first = album.data?.pages[0]

  useEffect(() => {
    if (!open || !first || album.isFetching) return
    const previous = readAccountStorage(key)

    if (previous === null || Date.parse(first.readAt) > Date.parse(previous))
      writeAccountStorage(key, first.readAt)
  }, [open, first, album.isFetching, key])

  const sources = albumBySource(
    album.data?.pages.flatMap((page) => page?.images ?? []) ?? [],
    Date.now(),
  )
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
    <>
      <Button
        variant="secondary"
        size="xs"
        onClick={() => {
          setLastVisit(readAccountStorage(key))
          setOpen(true)
        }}
      >
        {title}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} width={760}>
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
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          setOpen(false)
                          onOpenSession(source.sessionId)
                        }}
                      >
                        {t('Open conversation')}
                      </Button>
                    </div>
                    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
                      {images.map((image) => (
                        <li key={image.id} className="min-w-0 space-y-1">
                          <AlbumThumbnail image={image} teamId={teamId} />
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="min-w-0 flex-1 break-words">{image.fileName}</span>
                            {imageIsNew(image.receivedAt, lastVisit) && (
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
      </Modal>
    </>
  )
}
