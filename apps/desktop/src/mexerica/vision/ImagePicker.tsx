import { ImagePlus } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { MAX_VISION_BYTES } from './types'

import type { VisionRequest } from './types'

const formats = ['image/png', 'image/jpeg', 'image/webp']

export type VisionFile = File & { type: VisionRequest['mime'] }

function isImage(file: File): file is VisionFile {
  return formats.includes(file.type) && file.size > 0 && file.size <= MAX_VISION_BYTES
}

export function ImagePicker({
  file,
  select,
  busy,
}: {
  file?: VisionFile
  select: (file?: VisionFile) => void
  busy: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = preview.current

    if (!file || !canvas || typeof createImageBitmap !== 'function') return
    const context = canvas.getContext('2d')

    if (!context) return
    let active = true

    context.clearRect(0, 0, canvas.width, canvas.height)
    void createImageBitmap(file).then(
      (image) => {
        try {
          if (!active) return
          const scale = Math.min(canvas.width / image.width, canvas.height / image.height)
          const w = image.width * scale
          const h = image.height * scale

          context.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
        } finally {
          image.close()
        }
      },
      () => {
        // The filename stays visible if decoding a preview fails.
      },
    )

    return () => {
      active = false
    }
  }, [file])

  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed border-line-control p-3">
      <input
        ref={input}
        type="file"
        accept={formats.join(',')}
        hidden
        disabled={busy}
        onChange={(event) => {
          const picked = event.target.files?.[0]

          event.target.value = ''
          if (!picked) return
          if (!isImage(picked)) {
            select(undefined)

            return toast.error(t('Choose a PNG, JPEG or WebP image up to 5 MB.'))
          }
          select(picked)
        }}
      />
      {file ? (
        <canvas
          aria-hidden
          ref={preview}
          width={112}
          height={112}
          className="size-14 rounded-lg bg-surface-sunken"
        />
      ) : (
        <ImagePlus aria-hidden className="mx-2 size-6 shrink-0 text-tertiary" />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-main">{file?.name ?? t('Image')}</div>
        <div className="text-xs text-tertiary">PNG · JPEG · WebP · 5 MB</div>
      </div>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        {file ? t('Change') : t('Choose')}
      </Button>
    </div>
  )
}
