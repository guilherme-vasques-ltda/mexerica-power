import { useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { ImageLightbox } from '../../components/agent/panel/ImageLightbox'
import { isSvgFile } from '../../components/agent/panel/transferDownloads'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

const MAX_IMAGE_BYTES = 25 * 1024 * 1024

export function OutputImage({
  teamId,
  sessionId,
  groupId,
  fileId,
  fileName,
  contentType,
  onDownload,
}: {
  teamId: string
  sessionId: string
  groupId: string
  fileId: string
  fileName: string
  contentType?: string
  onDownload: () => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const active = useRef(false)
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  const svg = isSvgFile(fileName, contentType)
  const preview = useQuery(
    {
      queryKey: queryKeys.workImage(teamId, sessionId, groupId, fileId),
      ...NOW,
      gcTime: 0,
      enabled: false,
      queryFn: async () => {
        const bytes = await api.fileTransferReadOne({
          teamId,
          sessionId,
          groupId,
          fileId,
          maxBytes: MAX_IMAGE_BYTES,
        })

        return bytes ? new Blob([bytes], { type: contentType ?? '' }) : null
      },
    },
    queryClient,
  )

  useLayoutEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])

  useEffect(() => {
    if (url) return () => URL.revokeObjectURL(url)
  }, [url])

  const show = async () => {
    if (svg) {
      setOpen(true)

      return
    }
    const message = t('Image unavailable or expired.')

    try {
      const { data } = await preview.refetch({ throwOnError: true })

      if (!active.current) return
      if (!data) {
        toast.error(message)

        return
      }
      const next = URL.createObjectURL(data)
      const image = new Image()

      image.src = next

      try {
        await image.decode()
      } catch {
        URL.revokeObjectURL(next)
        if (active.current) toast.error(message)

        return
      }
      if (!active.current) URL.revokeObjectURL(next)
      else {
        setUrl(next)
        setOpen(true)
      }
    } catch (error) {
      if (active.current) toast.apiError(message, error, { fallback: t('Try again.') })
    }
  }

  const close = () => {
    setOpen(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }

  return (
    <>
      <Button
        ref={trigger}
        size="xs"
        variant="ghost"
        aria-label={t('View image {name}', { name: fileName })}
        disabled={preview.isFetching}
        onClick={() => void show()}
      >
        {preview.isFetching ? t('Loading…') : t('View')}
      </Button>
      {(svg || url) && (
        <ImageLightbox
          images={[
            svg
              ? { fileName, svg: { teamId, sessionId, groupId, fileId } }
              : { id: fileId, fileName, url: url ?? '' },
          ]}
          index={open ? 0 : null}
          onIndexChange={(index) => {
            if (index === null) close()
          }}
          onDownload={onDownload}
        />
      )}
    </>
  )
}
