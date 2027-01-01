import { useQuery } from '@tanstack/react-query'
import { Image as ImageIcon, Maximize2, RotateCw } from 'lucide-react'
import { useCallback, useContext, useRef, useState } from 'react'

import { api } from '../../api'
import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { ImageLightbox } from '../../components/agent/panel/ImageLightbox'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { PrivateMedia, PrivateMediaToggle } from '../broadcast-mode/PrivateMedia'
import { usePrivateMediaCovered } from '../broadcast-mode/usePrivateMediaCovered'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useDrawnNearScreen } from '../turn-changes/useDrawnNearScreen'

import type { OptionImage } from './model'
import type { ReactNode } from 'react'

const MAX_BYTES = 10 * 1024 * 1024

/**
 * An option's picture, read from the conversation that asked and never kept once off screen.
 * `children` draws the option around the thumbnail; enlarging and retrying sit beside it, so
 * neither picks the option.
 */
export function OptionPicture({
  option,
  image,
  children,
}: {
  option: string
  image: OptionImage
  children: (thumbnail: ReactNode) => ReactNode
}) {
  const conversation = useContext(CardConversationContext)
  const { teamId = '', sessionId = '' } = conversation ?? {}
  const { groupId, fileId, contentType, alt, crop } = image
  const { drawn, ref } = useDrawnNearScreen(false)
  const covered = usePrivateMediaCovered(fileId)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState<string>()
  const [broken, setBroken] = useState<Blob>()
  const read = useQuery(
    {
      queryKey: queryKeys.workImage(teamId, sessionId, groupId, fileId, 'option'),
      enabled: drawn && Boolean(conversation),
      gcTime: 0,
      refetchOnMount: 'always',
      queryFn: async () => {
        const bytes = await api.fileTransferReadOne({
          teamId,
          sessionId,
          groupId,
          fileId,
          maxBytes: MAX_BYTES,
        })

        return bytes ? new Blob([bytes], { type: contentType }) : null
      },
    },
    queryClient,
  )

  const data = read.data
  const showImage = useCallback(
    (node: HTMLImageElement | null) => {
      if (!node || !data) return
      const next = URL.createObjectURL(data)

      node.src = next
      setUrl(next)

      return () => {
        URL.revokeObjectURL(next)
        setUrl(undefined)
      }
    },
    [data],
  )

  const failed =
    !conversation ||
    (!read.isFetching && (read.isError || data === null)) ||
    (Boolean(data) && broken === data)
  const shown = failed ? undefined : url
  const close = () => {
    setOpen(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  const thumbnail = (
    <span
      ref={ref}
      className="relative flex size-14 shrink-0 @sm:h-20 @sm:w-28 items-center justify-center overflow-hidden rounded-md bg-surface-sunken"
    >
      {data && !failed ? (
        <img
          ref={showImage}
          alt={alt}
          // A part is sized by itself: in a box of another shape its surroundings would show.
          className={crop ? 'max-h-full max-w-full' : 'h-full w-full object-contain'}
          // Chromium: draws that part of the picture alone, in its own proportion.
          style={
            crop && {
              ['objectViewBox' as string]: `inset(${[
                crop.y,
                1 - crop.x - crop.width,
                1 - crop.y - crop.height,
                crop.x,
              ]
                .map((side) => `${String(Math.max(0, side) * 100)}%`)
                .join(' ')})`,
            }
          }
          onError={() => setBroken(data)}
        />
      ) : failed ? (
        <span dir="auto" className="line-clamp-4 px-1.5 text-center text-[11px] text-tertiary">
          {covered ? null : alt}
        </span>
      ) : (
        <ImageIcon aria-hidden className="size-5 text-secondary" />
      )}
    </span>
  )
  // The thumbnail sits in the button that picks the option, so its control goes beside it.
  const hidable = (
    <PrivateMedia itemKey={fileId} toggle={false} inert={false} className="flex shrink-0">
      {thumbnail}
    </PrivateMedia>
  )
  const side = failed
    ? {
        label: t('Try loading the image again: {option}', { option }),
        Icon: RotateCw,
        run: () => {
          setBroken(undefined)
          void read.refetch()
        },
      }
    : {
        label: t('Enlarge image: {option}', { option }),
        Icon: Maximize2,
        run: () => setOpen(true),
      }

  return (
    <div className="@container flex min-w-0 items-center gap-1.5">
      <div className="min-w-0 flex-1">{children(hidable)}</div>
      <PrivateMediaToggle
        itemKey={fileId}
        coverClassName="static h-8 min-h-0 w-8 min-w-0 shrink-0"
        revealedClassName="static shrink-0"
      />
      <Button
        ref={trigger}
        type="button"
        size="sm"
        variant="ghost"
        className="w-8 shrink-0 !px-0"
        aria-label={side.label}
        title={side.label}
        disabled={!failed && !shown}
        onClick={side.run}
      >
        <side.Icon aria-hidden className="size-4" />
      </Button>
      {shown && (
        <ImageLightbox
          images={[{ id: fileId, fileName: alt, url: shown }]}
          index={open ? 0 : null}
          onIndexChange={(index) => {
            if (index === null) close()
          }}
        />
      )}
    </div>
  )
}
