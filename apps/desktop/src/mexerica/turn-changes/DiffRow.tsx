// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { MessageSquare } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { lineMarker, lineTargetForRow } from './diffSelection.ts'

import type { DiffRow as DiffRowModel, DiffRowKind, DiffSide } from './diffModel.ts'
import type { KeyboardEvent, MouseEvent } from 'react'

function rowTone(kind: DiffRowKind, colorBlind: boolean) {
  if (kind === 'add') {
    return colorBlind ? 'bg-diff-added/[0.07] text-diff-added' : 'bg-success/[0.07] text-success'
  }
  if (kind === 'del') {
    return colorBlind ? 'bg-diff-removed/[0.07] text-diff-removed' : 'bg-error/[0.07] text-error'
  }
  if (kind === 'hunk') return 'bg-action-primary/[0.07] text-primary'
  if (kind === 'noNewline') return 'text-tertiary'

  return 'text-primary'
}

export function DiffRow({
  row,
  side,
  colorBlind,
  selected,
  selectable,
  hasComment,
  onSelectLine,
  elementRef,
  className,
}: {
  row: DiffRowModel
  side: DiffSide
  colorBlind: boolean
  selected?: boolean
  selectable?: boolean
  hasComment?: boolean
  onSelectLine?: (row: DiffRowModel, side: DiffSide, options?: { shiftKey?: boolean }) => void
  elementRef?: (element: HTMLDivElement | null) => void
  className?: string
}) {
  const tone = rowTone(row.kind, colorBlind)
  const target = selectable ? lineTargetForRow(row, side) : null
  const interactive = Boolean(target && onSelectLine)
  const attributes = {
    'data-line-old': row.oldLine ?? '',
    'data-line-new': row.newLine ?? '',
    'data-side': side,
    'data-selected': selected ? 'true' : undefined,
  }

  if (row.kind === 'hunk') {
    return (
      <div
        {...attributes}
        className={clsx(
          'col-span-2 min-w-max whitespace-pre px-3 font-mono text-[11.5px] leading-5 [tab-size:4]',
          tone,
          selected && 'ring-1 ring-inset ring-line-focus',
          className,
        )}
      >
        {row.text}
      </div>
    )
  }

  const gutter = 'w-10 shrink-0 select-none pr-2 text-right text-tertiary tabular-nums'
  const handleClick = interactive
    ? (event: MouseEvent<HTMLDivElement>) => {
        onSelectLine?.(row, side, { shiftKey: event.shiftKey })
      }
    : undefined
  const handleKeyDown = interactive
    ? (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onSelectLine?.(row, side, { shiftKey: event.shiftKey })
      }
    : undefined

  return (
    <div
      {...attributes}
      ref={elementRef}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={
        interactive ? t('Comment on line {line}', { line: target?.line ?? 0 }) : undefined
      }
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={clsx(
        'flex font-mono text-[11.5px] leading-5 [tab-size:4]',
        side === 'unified' ? 'min-w-max whitespace-pre' : 'min-w-0 whitespace-pre-wrap break-all',
        tone,
        selected && 'shadow-[inset_3px_0_0_rgb(var(--color-action-primary))]',
        interactive &&
          'cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus',
        className,
      )}
    >
      <span className="flex w-4 shrink-0 items-center justify-center">
        {hasComment && (
          <span
            role="img"
            aria-label={t('Has a comment')}
            title={t('Has a comment')}
            className="text-tertiary"
          >
            <MessageSquare className="h-3 w-3" aria-hidden strokeWidth={2} />
          </span>
        )}
      </span>
      {side !== 'right' && <span className={gutter}>{row.oldLine ?? ''}</span>}
      {side !== 'left' && <span className={gutter}>{row.newLine ?? ''}</span>}
      <span className="w-5 shrink-0 select-none text-center" aria-hidden>
        {lineMarker(row.kind)}
      </span>
      <span className="min-w-0 flex-1 pr-3">{row.text || ' '}</span>
    </div>
  )
}
