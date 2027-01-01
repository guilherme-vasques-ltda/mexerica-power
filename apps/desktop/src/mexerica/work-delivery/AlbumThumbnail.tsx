import { useQuery } from '@tanstack/react-query'
import { Image as ImageIcon } from 'lucide-react'
import { useCallback } from 'react'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { isSvgFile } from '../../components/agent/panel/transferDownloads'
import { SvgFile } from '../svg-frame/SvgFile'
import { useDrawnNearScreen } from '../turn-changes/useDrawnNearScreen'

import type { WorkImage } from '../../../shared/mexerica/work-images'

const MAX_THUMB_BYTES = 768 * 1024

export function AlbumThumbnail({ image, teamId }: { image: WorkImage; teamId: string }) {
  const { sessionId, groupId, id: fileId, contentType } = image
  const { drawn, ref } = useDrawnNearScreen(false)
  const svg = isSvgFile(image.fileName, contentType)
  const { data } = useQuery(
    {
      queryKey: queryKeys.workImage(teamId, sessionId, groupId, fileId, 'thumbnail'),
      enabled: drawn && !svg,
      gcTime: 0,
      queryFn: async () => {
        const bytes = await api.fileTransferReadOne({
          teamId,
          sessionId,
          groupId,
          fileId,
          maxBytes: MAX_THUMB_BYTES,
        })

        return bytes ? new Blob([bytes], { type: contentType }) : null
      },
    },
    queryClient,
  )
  const showImage = useCallback(
    (node: HTMLImageElement | null) => {
      if (!node || !data) return
      const url = URL.createObjectURL(data)

      node.hidden = false
      node.src = url

      return () => URL.revokeObjectURL(url)
    },
    [data],
  )

  return (
    <PrivateMedia itemKey={fileId} className="block">
      <div
        ref={ref}
        aria-hidden
        className="relative flex aspect-video items-center justify-center overflow-hidden rounded-md bg-surface-sunken"
      >
        <ImageIcon className="absolute size-5 text-secondary" />
        {drawn && svg && (
          <span className="relative h-full w-full">
            <SvgFile
              source={{ teamId, sessionId, groupId, fileId }}
              name={image.fileName}
              className="h-full w-full"
            />
          </span>
        )}
        {data && (
          <img
            ref={showImage}
            alt=""
            loading="lazy"
            className="relative h-full w-full object-contain bg-surface-sunken"
            onError={(event) => {
              event.currentTarget.hidden = true
            }}
          />
        )}
      </div>
    </PrivateMedia>
  )
}
