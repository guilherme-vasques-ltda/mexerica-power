// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'
import { Fragment, useMemo } from 'react'

import { t } from '../../i18n/index.ts'
import { FileStatusIcon } from '../../views/github-repo/FileStatusIcon.tsx'
import { changedFileAnchor } from '../../views/github-repo/fileTree.ts'

import { buildSideBySide, parseUnifiedDiff } from './diffModel.ts'

import type { ChangedFileView } from '../project-workspaces/contract.ts'
import type { DiffRow, DiffRowKind, DiffSide, SideBySideRow } from './diffModel.ts'
import type { TurnChangesLayout } from './preference.ts'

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

function rowMarker(kind: DiffRowKind) {
  if (kind === 'add') return '+'
  if (kind === 'del') return '−'
  if (kind === 'context') return ' '

  return ''
}

export function DiffRow({
  row,
  side,
  colorBlind,
  selected,
  onSelectLine,
  className,
}: {
  row: DiffRow
  side: DiffSide
  colorBlind: boolean
  selected?: boolean
  onSelectLine?: (row: DiffRow, side: DiffSide) => void
  className?: string
}) {
  const tone = rowTone(row.kind, colorBlind)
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
        onClick={onSelectLine ? () => onSelectLine(row, side) : undefined}
        className={clsx(
          'col-span-2 min-w-max whitespace-pre px-3 font-mono text-[11.5px] leading-5 [tab-size:4]',
          tone,
          selected && 'ring-1 ring-inset ring-line-focus',
          onSelectLine && 'cursor-pointer',
          className,
        )}
      >
        {row.text}
      </div>
    )
  }

  const gutter = 'w-10 shrink-0 select-none pr-2 text-right text-tertiary tabular-nums'

  return (
    <div
      {...attributes}
      onClick={onSelectLine ? () => onSelectLine(row, side) : undefined}
      className={clsx(
        'flex font-mono text-[11.5px] leading-5 [tab-size:4]',
        side === 'unified' ? 'min-w-max whitespace-pre' : 'min-w-0 whitespace-pre-wrap break-all',
        tone,
        selected && 'ring-1 ring-inset ring-line-focus',
        onSelectLine && 'cursor-pointer',
        className,
      )}
    >
      {side !== 'right' && <span className={gutter}>{row.oldLine ?? ''}</span>}
      {side !== 'left' && <span className={gutter}>{row.newLine ?? ''}</span>}
      <span className="w-5 shrink-0 select-none text-center" aria-hidden>
        {rowMarker(row.kind)}
      </span>
      <span className="min-w-0 flex-1 pr-3">{row.text || ' '}</span>
    </div>
  )
}

function omittedMessage(omitted: NonNullable<ChangedFileView['omitted']>) {
  if (omitted === 'binary') return t('Binary file, not shown.')
  if (omitted === 'tooLarge') return t('File too large to show.')
  if (omitted === 'generated') return t('Generated file, hidden.')

  return t('Link or special file, not shown.')
}

function pairedRow(entry: SideBySideRow, index: number, colorBlind: boolean) {
  if (entry.kind === 'hunk' || entry.kind === 'noNewline') {
    return (
      <DiffRow
        key={`${String(index)}:${entry.kind}`}
        row={entry.row}
        side="unified"
        colorBlind={colorBlind}
        className="col-span-2"
      />
    )
  }

  return (
    <Fragment key={`${String(index)}:lines`}>
      {entry.left && <DiffRow row={entry.left} side="left" colorBlind={colorBlind} />}
      {!entry.left && (
        <div
          data-line-old=""
          data-line-new=""
          data-side="left"
          className="min-h-5 bg-surface-muted/30"
        />
      )}
      {entry.right && <DiffRow row={entry.right} side="right" colorBlind={colorBlind} />}
      {!entry.right && (
        <div
          data-line-old=""
          data-line-new=""
          data-side="right"
          className="min-h-5 bg-surface-muted/30"
        />
      )}
    </Fragment>
  )
}

function FileBody({
  file,
  layout,
  colorBlind,
}: {
  file: ChangedFileView
  layout: TurnChangesLayout
  colorBlind: boolean
}) {
  const rows = useMemo(() => (file.patch ? parseUnifiedDiff(file.patch) : []), [file.patch])
  const paired = useMemo(() => buildSideBySide(rows), [rows])

  if (file.omitted) {
    return (
      <div className="px-3 py-6 text-center text-[12px] text-tertiary">
        {omittedMessage(file.omitted)}
      </div>
    )
  }
  if (rows.length === 0) return null
  if (layout === 'stacked') {
    return (
      <div className="overflow-x-auto py-1 scrollbar-thin">
        {rows.map((row, index) => (
          <DiffRow
            key={`${String(index)}:${row.kind}`}
            row={row}
            side="unified"
            colorBlind={colorBlind}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 py-1">
      {paired.map((entry, index) => pairedRow(entry, index, colorBlind))}
    </div>
  )
}

export function DiffFile({
  file,
  layout,
  colorBlind,
}: {
  file: ChangedFileView
  layout: TurnChangesLayout
  colorBlind: boolean
}) {
  const status = file.status === 'deleted' ? 'removed' : file.status

  return (
    <Collapsible.Root
      defaultOpen
      id={changedFileAnchor(file.path)}
      className="shrink-0 scroll-mt-3 overflow-hidden rounded-lg border border-line-control/80 bg-surface-sheet"
    >
      <Collapsible.Trigger className="group flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus">
        <ChevronRight
          className="h-3.5 w-3.5 shrink-0 text-tertiary transition-transform group-data-[panel-open]:rotate-90"
          strokeWidth={2}
          aria-hidden
        />
        <FileStatusIcon status={status} />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-main" title={file.path}>
          {file.path}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
          <span
            className={clsx(
              'text-[11px] font-medium',
              colorBlind ? 'text-diff-added' : 'text-success',
            )}
          >
            +{file.additions}
          </span>
          <span
            className={clsx(
              'text-[11px] font-medium',
              colorBlind ? 'text-diff-removed' : 'text-error',
            )}
          >
            −{file.deletions}
          </span>
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible border-t border-line-control/70">
        {file.previousPath && (
          <div className="border-b border-line-control/60 px-3 py-1.5 text-[11px] text-tertiary">
            {t('Renamed from')} <span className="break-all font-mono">{file.previousPath}</span>
          </div>
        )}
        <FileBody file={file} layout={layout} colorBlind={colorBlind} />
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
