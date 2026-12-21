import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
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

export function ChatImageProgress({
  progress,
  editing,
  onCancel,
}: {
  progress: ChatImageVisualProgress | undefined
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
  const duration = seconds.format(Math.floor(Math.max(elapsed, progress?.elapsedMs ?? 0) / 1000))

  return (
    <>
      <ModalBody className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="flex items-center gap-2 text-[14px] font-medium text-main">
            {progress?.percent === undefined && (
              <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
            )}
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
        {progress?.previewUrl && (
          <img
            className="max-h-64 w-full rounded-lg bg-surface-sunken object-contain"
            src={progress.previewUrl}
            alt={t('Partial image preview')}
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
