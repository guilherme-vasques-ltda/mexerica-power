import { ImagePlus, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { prepareVisionImage, VISION_FORMATS, VisionImageError } from './resize'

import type { VisionFile } from './types'

function refusal(error: unknown) {
  switch (error instanceof VisionImageError ? error.reason : 'unreadable') {
    case 'unsupported':
      return t('Choose a PNG, JPEG or WebP image up to 25 MB.')
    case 'too-large':
      return t('Could not reduce this image to 5 MB. Choose a smaller one.')
    case 'unreadable':
      return t('Could not read this image. Choose another PNG, JPEG or WebP file.')
  }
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
  const latest = useRef(0)
  const [preparing, setPreparing] = useState(false)
  const Icon = preparing ? LoaderCircle : ImagePlus
  const label = file?.name ?? t('Image')

  useEffect(
    () => () => {
      latest.current++
    },
    [],
  )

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

  function choose(picked: File) {
    const attempt = ++latest.current

    select(undefined)
    setPreparing(true)
    void prepareVisionImage(picked)
      .then(
        (ready) => {
          if (attempt === latest.current) select(ready)
        },
        (error: unknown) => {
          if (attempt === latest.current) toast.error(refusal(error))
        },
      )
      .finally(() => {
        if (attempt === latest.current) setPreparing(false)
      })
  }

  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed border-line-control p-3">
      <input
        ref={input}
        type="file"
        accept={VISION_FORMATS.join(',')}
        hidden
        disabled={busy}
        onChange={(event) => {
          const picked = event.target.files?.[0]

          event.target.value = ''
          if (picked) choose(picked)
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
        <Icon
          aria-hidden
          className={`mx-2 size-6 shrink-0 text-tertiary ${preparing ? 'animate-spin' : ''}`}
        />
      )}
      <div className="min-w-0 flex-1">
        <div
          className="truncate text-[13px] font-medium text-main"
          role={preparing ? 'status' : undefined}
        >
          {preparing ? t('Preparing image…') : label}
        </div>
        <div className="text-xs text-tertiary">
          {t('PNG, JPEG or WebP up to 25 MB. Large images are reduced to 5 MB automatically.')}
        </div>
      </div>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        {file ? t('Change') : t('Choose')}
      </Button>
    </div>
  )
}
