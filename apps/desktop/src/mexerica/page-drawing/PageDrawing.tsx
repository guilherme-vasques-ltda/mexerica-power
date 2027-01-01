import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { ActiveAnnotationSession } from '../image-annotation/ActiveAnnotationSession'

import type { Size } from '../image-annotation/annotationModel'
import type { Photo } from './capturePhoto'
import type { ReactNode } from 'react'

function Picture({
  image,
  onSize,
  onFail,
}: {
  image: ArrayBuffer
  onSize?: (size: Size) => void
  onFail: () => void
}) {
  return (
    <img
      alt=""
      className="block h-full w-full"
      onLoad={(event) => {
        const { naturalWidth: width, naturalHeight: height } = event.currentTarget

        onSize?.({ width, height })
      }}
      onError={onFail}
      ref={(node) => {
        if (!node) return
        const src = URL.createObjectURL(new Blob([image], { type: 'image/png' }))

        node.src = src

        return () => URL.revokeObjectURL(src)
      }}
    />
  )
}

/**
 * The frozen photo over the page, with the image editor on it. Strokes live in the
 * photo's pixels, so zoom and resize only scale the two together.
 */
export function PageDrawing({
  photo,
  onDrawn,
  onCancel,
  children,
}: {
  photo: Photo
  onDrawn: (image: ArrayBuffer) => void
  onCancel: () => void
  /** The note field, once the drawing is done. */
  children?: ReactNode
}) {
  const area = useRef<HTMLDivElement>(null)
  const [natural, setNatural] = useState<Size | null>(null)
  const [done, setDone] = useState<ArrayBuffer | null>(null)

  useEffect(() => area.current?.focus({ preventScroll: true }), [])

  const fail = () => {
    toast.error(t('Preview failed'))
    onCancel()
  }
  const frame = (content: ReactNode) => (
    <PrivateMedia itemKey={photo.id} className="block">
      <div
        className="relative max-w-full"
        style={{
          width: photo.width,
          aspectRatio: `${String(photo.width)} / ${String(photo.height)}`,
        }}
      >
        {content}
      </div>
    </PrivateMedia>
  )

  return (
    <div
      ref={area}
      tabIndex={-1}
      role="group"
      aria-label={t('Draw on the page')}
      data-private-area=""
      className="absolute inset-0 z-10 overflow-auto bg-surface-sheet outline-none"
    >
      {done ? (
        frame(<Picture image={done} onFail={fail} />)
      ) : natural ? (
        <ActiveAnnotationSession
          imageUrl=""
          fileName={t('Page')}
          naturalSize={natural}
          keyScope={area}
          loadOriginalImage={async () => new Blob([photo.image], { type: 'image/png' })}
          onCancel={onCancel}
          onSave={async (file) => {
            const image = await file.arrayBuffer()

            setDone(image)
            onDrawn(image)
          }}
        >
          {({ overlay, toolbar }) => (
            <>
              {frame(
                <>
                  <Picture image={photo.image} onFail={fail} />
                  {overlay}
                </>,
              )}
              <div className="sticky bottom-0 z-[2] flex justify-center p-2 [&>[role=toolbar]]:w-auto [&>[role=toolbar]]:max-w-full">
                {toolbar}
              </div>
            </>
          )}
        </ActiveAnnotationSession>
      ) : (
        frame(<Picture image={photo.image} onSize={setNatural} onFail={fail} />)
      )}
      {children}
    </div>
  )
}
