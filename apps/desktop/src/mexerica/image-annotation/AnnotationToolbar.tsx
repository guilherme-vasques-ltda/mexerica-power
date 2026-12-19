// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Eraser, MoveUpRight, Pencil, Trash2, Type, Undo2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { ANNOTATION_PALETTE } from './palette'

import type { AnnotationTool } from './annotationModel'
import type { RefObject } from 'react'

function swatchLabel(labelKey: (typeof ANNOTATION_PALETTE)[number]['labelKey']): string {
  switch (labelKey) {
    case 'Brand orange':
      return t('Brand orange')
    case 'Red':
      return t('Red')
    case 'Amber':
      return t('Amber')
    case 'Green':
      return t('Green')
    case 'Blue':
      return t('Blue')
    case 'White':
      return t('White')
    case 'Primary ink':
      return t('Primary ink')
  }
}

export function AnnotationToolbar({
  tool,
  swatchId,
  canUndo,
  canClear,
  saving,
  doneButtonRef,
  onSelectTool,
  onSelectSwatch,
  onUndo,
  onClear,
  onCancel,
  onSave,
}: {
  tool: AnnotationTool
  swatchId: string
  canUndo: boolean
  canClear: boolean
  saving: boolean
  doneButtonRef: RefObject<HTMLButtonElement | null>
  onSelectTool: (tool: AnnotationTool) => void
  onSelectSwatch: (swatchId: string) => void
  onUndo: () => void
  onClear: () => void
  onCancel: () => void
  onSave: () => void
}) {
  const toolButton = (id: AnnotationTool, label: string, Icon: typeof Pencil) => (
    <Button
      key={id}
      variant="ghost"
      size="sm"
      aria-label={label}
      aria-pressed={tool === id}
      title={label}
      onClick={() => onSelectTool(id)}
      className={clsx(
        'h-7 px-2 text-[12px]',
        tool === id && 'bg-state-selected text-primary hover:bg-state-selected',
      )}
    >
      <Icon className="h-3.5 w-3.5" />
    </Button>
  )

  return (
    <div
      role="toolbar"
      aria-label={t('Annotation tools')}
      className="theme-dark absolute bottom-full left-1/2 z-10 mb-2 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-[10px] border border-line-control bg-elevated p-1 text-secondary shadow-2xl"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center gap-px">
        {toolButton('draw', t('Draw freehand (D)'), Pencil)}
        {toolButton('arrow', t('Draw arrow (A)'), MoveUpRight)}
        {toolButton('text', t('Add text (T)'), Type)}
        {toolButton('erase', t('Erase (E)'), Eraser)}
      </div>

      <span aria-hidden className="h-5 w-px flex-shrink-0 bg-line-control" />

      <div
        role="radiogroup"
        aria-label={t('Annotation color')}
        className="flex items-center gap-0.5 px-0.5"
      >
        {ANNOTATION_PALETTE.map((swatch) => {
          const active = swatch.id === swatchId

          return (
            <button
              key={swatch.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={swatchLabel(swatch.labelKey)}
              onClick={() => onSelectSwatch(swatch.id)}
              className={clsx(
                'flex h-6 w-6 cursor-pointer items-center justify-center rounded-md outline-none transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
                active && 'bg-state-selected ring-1 ring-line-focus',
              )}
            >
              <span
                className="h-3.5 w-3.5 rounded-full ring-1 ring-inset ring-line-control"
                style={{ backgroundColor: `rgb(var(${swatch.cssVar}))` }}
              />
            </button>
          )
        })}
      </div>

      <span aria-hidden className="h-5 w-px flex-shrink-0 bg-line-control" />

      <div className="flex items-center gap-px">
        <Button
          variant="ghost"
          size="icon-sm"
          className="h-7 w-7 rounded-md"
          disabled={!canUndo || saving}
          aria-label={t('Undo annotation')}
          title={t('Undo annotation')}
          onClick={onUndo}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="h-7 w-7 rounded-md"
          disabled={!canClear || saving}
          aria-label={t('Clear annotations')}
          title={t('Clear annotations')}
          onClick={onClear}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <span aria-hidden className="h-5 w-px flex-shrink-0 bg-line-control" />

      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[12px]"
          disabled={saving}
          onClick={onCancel}
        >
          {t('Cancel')}
        </Button>
        <Button
          ref={doneButtonRef}
          variant="primary"
          size="sm"
          className="h-7 px-2.5 text-[12px]"
          disabled={saving}
          onClick={onSave}
        >
          {saving ? t('Saving...') : t('Done')}
        </Button>
      </div>
    </div>
  )
}
