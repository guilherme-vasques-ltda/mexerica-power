import { DirectionProvider } from '@base-ui/react/direction-provider'
import { Slider } from '@base-ui/react/slider'
import { ChevronsLeftRight } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { isRtlLocale, locale, t } from '../../i18n'

import { useChatImageUrl } from './useChatImageUrl'

import type { ChatImageScope } from '../../../shared/mexerica/chat-images'
import type { ReactNode } from 'react'

export const chatImageFrame =
  'relative flex aspect-square max-h-[50vh] w-full items-center justify-center overflow-hidden rounded-lg border border-line-control bg-surface-sunken'

const rtl = isRtlLocale(locale)
const percent = new Intl.NumberFormat(locale, { style: 'percent' })

function ImageWipe({
  original,
  edited,
  onError,
}: {
  original: string
  edited: string
  onError: () => void
}) {
  const [position, setPosition] = useState(50)
  const hidden = String(100 - position)
  const clipPath = rtl ? `inset(0 0 0 ${hidden}%)` : `inset(0 ${hidden}% 0 0)`

  return (
    <DirectionProvider direction={rtl ? 'rtl' : 'ltr'}>
      <Slider.Root value={position} onValueChange={setPosition} min={0} max={100} step={1}>
        <div className={chatImageFrame}>
          <img
            src={edited}
            alt={t('After')}
            className="size-full object-contain"
            draggable={false}
          />
          <div className="absolute inset-0 bg-surface-sunken" style={{ clipPath }}>
            <img
              src={original}
              alt={t('Before')}
              className="size-full object-contain"
              draggable={false}
              onError={onError}
            />
          </div>
          <Slider.Control className="absolute inset-0 cursor-ew-resize touch-none select-none">
            <Slider.Track className="size-full">
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 w-px bg-line-brand"
                style={{ insetInlineStart: `${String(position)}%` }}
              />
              <Slider.Thumb
                getAriaLabel={() => t('Compare versions')}
                getAriaValueText={(_, value) => `${t('Before')} · ${percent.format(value / 100)}`}
                className="flex size-8 items-center justify-center rounded-full border border-line-control bg-surface-raised text-main focus-within:ring-2 focus-within:ring-line-focus"
              >
                <ChevronsLeftRight aria-hidden className="size-4" />
              </Slider.Thumb>
            </Slider.Track>
          </Slider.Control>
        </div>
      </Slider.Root>
      <div aria-hidden className="flex justify-between text-xs text-secondary">
        <span>{t('Before')}</span>
        <span>{t('After')}</span>
      </div>
    </DirectionProvider>
  )
}

function OpenComparison({
  scope,
  originalId,
  edited,
  preview,
}: {
  scope: ChatImageScope
  originalId: string
  edited: string
  preview: ReactNode
}) {
  const original = useChatImageUrl(scope, originalId)
  const [failed, setFailed] = useState(false)
  const missing = original.missing || failed

  if (original.url && !missing)
    return <ImageWipe original={original.url} edited={edited} onError={() => setFailed(true)} />

  return (
    <>
      {preview}
      <p role="status" className="text-xs text-secondary">
        {missing ? t('The original image is unavailable.') : t('Loading…')}
      </p>
    </>
  )
}

/** Reads the second image only when comparison is opened. No provider work is involved. */
export function ChatImageComparison({
  scope,
  originalId,
  edited,
  alt,
}: {
  scope: ChatImageScope
  originalId?: string
  edited: string
  alt: string
}) {
  const [open, setOpen] = useState(false)
  const preview = (
    <div className={chatImageFrame}>
      <img src={edited} alt={alt} className="size-full object-contain" />
    </div>
  )

  return (
    <>
      {originalId && (
        <Button variant="secondary" size="sm" aria-pressed={open} onClick={() => setOpen(!open)}>
          {t('Compare with the original')}
        </Button>
      )}
      {open && originalId ? (
        <OpenComparison scope={scope} originalId={originalId} edited={edited} preview={preview} />
      ) : (
        preview
      )}
    </>
  )
}
