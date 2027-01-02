import { ImagePlus, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { usePrivateMediaCovered } from '../broadcast-mode/usePrivateMediaCovered'

import { useReduceImages, setReduceImages } from './reducePref'
import { createVisionPreparer, VISION_FORMATS, VisionImageError } from './resize'

import type { VisionFile } from './types'

function refusal(error: unknown) {
  switch (error instanceof VisionImageError ? error.reason : 'unreadable') {
    case 'unsupported':
      return t('Choose a PNG, JPEG or WebP image up to 25 MB.')
    case 'too-large':
      return t('Could not reduce this image to 5 MB. Choose a smaller one.')
    case 'too-large-original':
      return t(
        'This image is larger than 5 MB. Turn on “Reduce large images” or choose a smaller image.',
      )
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
  const reduce = useReduceImages()
  const [preparer] = useState(createVisionPreparer)
  const [preparing, setPreparing] = useState(false)
  const chosen = useRef<File | undefined>(undefined)
  const Icon = preparing ? LoaderCircle : ImagePlus
  const itemKey = file
    ? `vision:${file.name}:${String(file.size)}:${String(file.lastModified)}`
    : ''
  const covered = usePrivateMediaCovered(itemKey)
  const label = (!covered && file?.name) || t('Image')

  useEffect(() => () => preparer.cancel(), [preparer])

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

  function prepare(source: File, reduceImages: boolean) {
    select(undefined)
    setPreparing(true)
    void preparer.choose(source, { reduce: reduceImages }).then(
      (ready) => {
        if (!ready) return
        select(ready)
        setPreparing(false)
      },
      (error: unknown) => {
        toast.error(refusal(error))
        setPreparing(false)
      },
    )
  }

  function choose(next: File) {
    chosen.current = next
    prepare(next, reduce)
  }

  function changeReduce(next: boolean) {
    setReduceImages(next)
    if (chosen.current) prepare(chosen.current, next)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-line-control p-3">
        <input
          ref={input}
          type="file"
          accept={VISION_FORMATS.join(',')}
          hidden
          disabled={busy}
          onChange={(event) => {
            const next = event.target.files?.[0]

            event.target.value = ''
            if (next) choose(next)
          }}
        />
        {file ? (
          <PrivateMedia itemKey={itemKey} compact className="block shrink-0">
            <canvas
              aria-hidden
              ref={preview}
              width={112}
              height={112}
              className="block size-14 rounded-lg bg-surface-sunken"
            />
          </PrivateMedia>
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
            {reduce
              ? t('PNG, JPEG or WebP up to 25 MB. Large ones are reduced automatically.')
              : t('PNG, JPEG or WebP up to 5 MB, sent at original size.')}
          </div>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {file ? t('Change') : t('Choose')}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] text-main">{t('Reduce large images')}</p>
          <p className="text-xs text-tertiary">
            {t('Turn off to send long screenshots at their original size, up to 5 MB.')}
          </p>
        </div>
        <Switch
          checked={reduce}
          disabled={busy}
          label={t('Reduce large images')}
          onChange={changeReduce}
        />
      </div>
    </div>
  )
}
