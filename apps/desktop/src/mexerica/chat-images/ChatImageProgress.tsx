import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { prefersReducedMotion } from '../../lib/motion'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { BotMotion, ImagePlaceholder } from '../chat/BotMotion'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import type { ChatImageVisualProgress } from './useChatImageProgress'

const seconds = new Intl.NumberFormat(locale, {
  style: 'unit',
  unit: 'second',
  maximumFractionDigits: 0,
})

function stageLabel(stage: ChatImageVisualProgress['stage'], editing: boolean) {
  switch (stage) {
    case 'preparing_references':
      return t('Preparing references…')
    case 'uploading':
      return t('Uploading…')
    case 'generating':
      return editing ? t('Editing the image…') : t('Creating the image…')
    case 'rendering_preview':
      return t('Partial image preview')
    case 'saving':
      return t('Saving…')
  }
}

/** Keep the last loaded layer behind each incoming preview, even if a frame fails to load. */
function ImagePreview({ url, itemKey }: { url?: string; itemKey: string }) {
  const [shown, setShown] = useState<string>()
  const layers = shown && shown !== url ? [shown, url] : [url]

  return (
    // The stack's margin needs a box, and the cover has none while the mode is off.
    <div>
      <PrivateMedia itemKey={itemKey} className="block">
        <div className="relative h-64 overflow-hidden rounded-lg bg-surface-sunken">
          {!shown && <ImagePlaceholder />}
          {layers.map(
            (src) =>
              src && (
                <img
                  key={src}
                  className="absolute inset-0 h-full w-full object-contain opacity-0"
                  src={src}
                  alt={t('Partial image preview')}
                  aria-hidden={src !== shown}
                  onLoad={(event) => {
                    const image = event.currentTarget

                    image.style.opacity = '1'
                    if (!image.animate || prefersReducedMotion()) {
                      setShown(src)

                      return
                    }
                    // Cached frames can load before their first paint, skipping a CSS transition.
                    const fade = image.animate([{ opacity: 0 }, { opacity: 1 }], {
                      duration: 300,
                      easing: 'ease-out',
                    })

                    fade.onfinish = () => {
                      if (image.isConnected) setShown(src)
                    }
                  }}
                />
              ),
          )}
        </div>
      </PrivateMedia>
    </div>
  )
}

export function ChatImageProgress({
  progress,
  preview = false,
  editing,
  onCancel,
}: {
  progress: ChatImageVisualProgress | undefined
  preview?: boolean
  editing: boolean
  onCancel: () => void
}) {
  const [started] = useState(() => performance.now())
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => setElapsed(performance.now() - started), 1000)

    return () => window.clearInterval(timer)
  }, [started])

  const stage = stageLabel(progress?.stage ?? 'preparing_references', editing)
  const generating = progress?.stage === 'generating' || progress?.stage === 'rendering_preview'
  const duration = seconds.format(Math.floor(Math.max(elapsed, progress?.elapsedMs ?? 0) / 1000))

  return (
    <>
      <ModalBody className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="flex items-center gap-2 text-[14px] font-medium text-main">
            <BotMotion state={generating ? 'generating' : 'loading'} />
            {stage}
          </p>
          <p className="text-[12px] tabular-nums text-tertiary">
            {t('Elapsed time: {duration}', { duration })}
          </p>
        </div>
        {progress?.percent !== undefined && (
          <progress
            className="h-2 w-full accent-action-primary"
            aria-label={t('Image generation progress')}
            value={progress.percent}
            max={100}
          />
        )}
        {(preview || progress?.previewUrl) && (
          <ImagePreview
            key={progress?.approvalId}
            itemKey={`progress:${progress?.approvalId ?? ''}`}
            url={progress?.previewUrl}
          />
        )}
        <p className="text-[12px] text-secondary">
          {t('If you stop after sending, you may still be charged.')}
        </p>
      </ModalBody>
      <ModalFooter>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </ModalFooter>
    </>
  )
}
