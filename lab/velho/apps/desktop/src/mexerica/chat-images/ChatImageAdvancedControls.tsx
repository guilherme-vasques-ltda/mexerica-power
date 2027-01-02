import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { CHAT_IMAGE_REFERENCE_LIMIT } from '../../../shared/mexerica/chat-image-advanced'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { locale, t } from '../../i18n'

import { imageReferenceKey, imageSizesForAspect, moveImageReference } from './advanced-image-form'
import { ChatImageQualitySelect } from './ChatImageQualitySelect'
import { ChatImageReferenceThumb } from './ChatImageReferencePicker'

import type {
  ChatImageAdvancedOptions,
  ChatImageCapabilities,
  ChatImageReference,
} from '../../../shared/mexerica/chat-image-advanced'
import type { ChatImageScope } from '../../../shared/mexerica/chat-images'

export type ChatImageReferenceItem = ChatImageReference & { label: string; previewUrl?: string }
export type ChatImageOutputDraft = Partial<ChatImageAdvancedOptions>

const numbers = new Intl.NumberFormat(locale)

export function ChatImageReferenceControls({
  references,
  scope,
  maxReferences,
  disabled,
  onChange,
  onChooseGallery,
  onChooseFiles,
  galleryExpanded,
}: {
  references: readonly ChatImageReferenceItem[]
  scope?: ChatImageScope
  maxReferences: number
  disabled: boolean
  onChange: (references: readonly ChatImageReferenceItem[]) => void
  onChooseGallery?: () => void
  onChooseFiles?: () => void
  galleryExpanded?: boolean
}) {
  const heading = useId()
  const add = useRef<HTMLButtonElement>(null)
  const label = useRef<HTMLHeadingElement>(null)
  const [announcement, announce] = useState('')
  const limit = Math.min(maxReferences, CHAT_IMAGE_REFERENCE_LIMIT)
  const full = references.length >= limit

  function move(index: number, step: -1 | 1, control: HTMLButtonElement) {
    if (disabled) return
    const next = moveImageReference(references, index, step)

    if (next === references) return
    onChange(next)
    if (document.activeElement === control)
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) control.focus()
      })
    announce(
      t('{name} moved to position {position}.', {
        name: references[index].label,
        position: numbers.format(index + step + 1),
      }),
    )
  }

  if (limit <= 0 && !references.length) return null

  return (
    <section aria-labelledby={heading} className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={heading} ref={label} tabIndex={-1} className="text-[14px] font-medium text-main">
          {t('Reference images')}
        </h3>
        <span className="text-[12px] tabular-nums text-tertiary">
          {t('{count} of {limit} images', {
            count: numbers.format(references.length),
            limit: numbers.format(limit),
          })}
        </span>
      </div>
      {references.length > 0 && (
        <ol className="max-h-48 space-y-1 overflow-y-auto" aria-labelledby={heading}>
          {references.map((image, index) => (
            <li
              key={imageReferenceKey(image)}
              className="flex items-center gap-2 rounded-md bg-surface-sunken px-2 py-1"
            >
              <span
                aria-hidden
                className="w-5 shrink-0 text-center text-[12px] tabular-nums text-tertiary"
              >
                {numbers.format(index + 1)}
              </span>
              <ChatImageReferenceThumb scope={scope} reference={image} />
              <span className="min-w-0 flex-1 truncate text-[12px] text-main">{image.label}</span>
              <IconButton
                size="sm"
                label={t('Move {name} up', { name: image.label })}
                disabled={disabled || index === 0}
                focusableWhenDisabled={!disabled}
                icon={<ArrowUp aria-hidden />}
                onClick={(event) => move(index, -1, event.currentTarget)}
              />
              <IconButton
                size="sm"
                label={t('Move {name} down', { name: image.label })}
                disabled={disabled || index === references.length - 1}
                focusableWhenDisabled={!disabled}
                icon={<ArrowDown aria-hidden />}
                onClick={(event) => move(index, 1, event.currentTarget)}
              />
              <IconButton
                size="sm"
                label={t('Remove {name}', { name: image.label })}
                disabled={disabled}
                icon={<X aria-hidden />}
                onClick={(event) => {
                  const row = event.currentTarget.closest('li')
                  const adjacent = row?.nextElementSibling ?? row?.previousElementSibling
                  const nextButton = adjacent?.querySelector<HTMLButtonElement>('[data-remove]')
                  const dialog = row?.closest<HTMLElement>('[role="dialog"]')

                  onChange(references.filter((_, i) => i !== index))
                  requestAnimationFrame(() => {
                    if (nextButton?.isConnected && !nextButton.disabled) nextButton.focus()
                    else if (add.current && !add.current.disabled) add.current.focus()
                    else (label.current ?? dialog)?.focus()
                  })
                }}
                data-remove=""
              />
            </li>
          ))}
        </ol>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {limit > 0 && (
        <div className="flex flex-wrap gap-2">
          {onChooseGallery && (
            <Button
              ref={add}
              size="sm"
              variant="secondary"
              disabled={disabled || (full && !galleryExpanded)}
              aria-expanded={galleryExpanded}
              onClick={onChooseGallery}
            >
              {t('Choose from conversation')}
            </Button>
          )}
          {onChooseFiles && (
            <Button
              ref={onChooseGallery ? undefined : add}
              size="sm"
              variant="secondary"
              disabled={disabled || full}
              onClick={onChooseFiles}
            >
              {t('Choose from computer')}
            </Button>
          )}
        </div>
      )}
      {references.length > limit && (
        <p className="text-[12px] text-secondary">
          {t('Remove references to fit this model’s limit.')}
        </p>
      )}
    </section>
  )
}

export function ChatImageOutputControls({
  capabilities,
  value,
  disabled,
  onChange,
}: {
  capabilities: ChatImageCapabilities
  value: ChatImageOutputDraft
  disabled: boolean
  onChange: (options: ChatImageOutputDraft) => void
}) {
  const aspectId = useId()
  const resolutionId = useId()
  const ratios = [...new Set(capabilities.sizes.map(({ aspectRatio }) => aspectRatio))]
  const sizes = imageSizesForAspect(capabilities.sizes, value.aspectRatio)
  const size = sizes.find(({ resolution }) => resolution === value.resolution)

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor={aspectId} className="text-[12.5px] text-secondary">
            {t('Aspect ratio')}
          </label>
          <AppSelect
            id={aspectId}
            value={value.aspectRatio ?? ''}
            options={ratios.map((ratio) => ({ value: ratio, label: <bdi>{ratio}</bdi> }))}
            disabled={disabled || !ratios.length}
            onValueChange={(selected) => {
              const aspectRatio = ratios.find((ratio) => ratio === selected)
              const keepSize = imageSizesForAspect(capabilities.sizes, aspectRatio).some(
                ({ resolution }) => resolution === value.resolution,
              )

              onChange({
                ...value,
                aspectRatio,
                resolution: keepSize ? value.resolution : undefined,
              })
            }}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={resolutionId} className="text-[12.5px] text-secondary">
            {t('Resolution')}
          </label>
          <AppSelect
            id={resolutionId}
            value={size?.resolution ?? ''}
            options={sizes.map(({ resolution, width, height }) => ({
              value: resolution,
              label: (
                <bdi>
                  {resolution} · {width}×{height}
                </bdi>
              ),
            }))}
            disabled={disabled || !sizes.length}
            onValueChange={(selected) => {
              onChange({
                ...value,
                resolution: sizes.find(({ resolution }) => resolution === selected)?.resolution,
              })
            }}
          />
        </div>
      </div>
      {sizes.length > 0 && !sizes.some(({ resolution }) => resolution === '4K') && (
        <p className="text-[12px] text-tertiary">
          {t('4K is not available for this model and aspect ratio.')}
        </p>
      )}
      {size && (
        <ChatImageQualitySelect
          qualities={capabilities.qualityByResolution?.[size.resolution] ?? []}
          value={value.quality}
          disabled={disabled}
          onChange={(quality) => onChange({ ...value, quality })}
        />
      )}
      {(capabilities.supportsPartialStream || value.preview === true) && (
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[13px] text-main">{t('Show preview during generation')}</p>
            <p className="text-[12px] text-secondary">
              {capabilities.supportsPartialStream
                ? t('A preview during generation may cost extra.')
                : t('Image preview unavailable')}
            </p>
          </div>
          <Switch
            checked={value.preview === true}
            disabled={disabled}
            label={t('Show preview during generation')}
            onChange={(preview) => {
              if (!capabilities.supportsPartialStream)
                document.getElementById(sizes.length ? resolutionId : aspectId)?.focus()
              onChange({ ...value, preview })
            }}
          />
        </div>
      )}
    </div>
  )
}
