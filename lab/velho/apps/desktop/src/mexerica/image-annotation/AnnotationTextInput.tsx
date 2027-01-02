// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef } from 'react'

import { t } from '../../i18n'

import { isImeKey, positionTextLabel } from './annotationModel'

import type { Point, Size, TextMark } from './annotationModel'

export type LabelDraft = {
  anchor: Point
  size: number
  color: string
  outline: string
  input: string
  mark: TextMark | null
}

export function AnnotationTextInput({
  draft,
  naturalSize,
  nextId,
  onChange,
  onCommit,
  onCancel,
}: {
  draft: LabelDraft
  naturalSize: Size
  nextId: number
  onChange: (next: LabelDraft) => void
  onCommit: () => void
  onCancel: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div
      className="absolute z-20 w-48"
      style={{
        left: `clamp(0px, ${(draft.anchor.x / Math.max(1, naturalSize.width)) * 100}%, calc(100% - 12rem))`,
        top:
          draft.anchor.y > naturalSize.height / 2
            ? `max(0px, calc(${(draft.anchor.y / Math.max(1, naturalSize.height)) * 100}% - 2.25rem))`
            : `calc(${(draft.anchor.y / Math.max(1, naturalSize.height)) * 100}% + 0.75rem)`,
      }}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <input
        ref={inputRef}
        type="text"
        maxLength={120}
        aria-label={t('Annotation text')}
        placeholder={t('Short label')}
        value={draft.input}
        onChange={(event) => {
          const input = event.target.value
          const mark = positionTextLabel({
            anchor: draft.anchor,
            text: input,
            size: draft.size,
            color: draft.color,
            outline: draft.outline,
            naturalSize,
            id: nextId,
          })

          onChange({ ...draft, input, mark })
        }}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (isImeKey(event.nativeEvent)) return
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()

            return
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            onCommit()
          }
        }}
        className="h-7 w-full rounded-md border border-line-control bg-elevated px-2 text-[12.5px] text-primary shadow-md outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
      />
    </div>
  )
}
