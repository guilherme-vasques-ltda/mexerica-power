// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Fragment, useMemo } from 'react'

import { DiffCommentBox } from './DiffCommentBox.tsx'
import { buildSideBySide, parseUnifiedDiff } from './diffModel.ts'
import { DiffRow } from './DiffRow.tsx'
import { lineTargetForRow, selectionBounds, selectionContains } from './diffSelection.ts'
import { omittedMessage } from './turnChangesText.ts'
import { useDiffCommentEditor } from './useDiffCommentEditor.ts'

import type { ChangedFileView } from '../project-workspaces/contract.ts'
import type { DiffRow as DiffRowModel, DiffSide } from './diffModel.ts'
import type { DiffCommentDraft, UpdateDiffCommentDraft } from './diffCommentDrafts.ts'
import type { DiffRowEntry } from './diffSelection.ts'
import type { TurnChangesLayout } from './preference.ts'

type GroupCell = { row: DiffRowModel; cellSide: DiffSide }
type RenderGroup = { key: string; fullWidth: boolean; cells: (GroupCell | null)[] }
export function DiffFileBody({
  file,
  layout,
  colorBlind,
  draftKey,
  base,
  drafts,
  updateDraft,
}: {
  file: ChangedFileView
  layout: TurnChangesLayout
  colorBlind: boolean
  draftKey?: string
  base?: string
  drafts?: readonly DiffCommentDraft[]
  updateDraft?: UpdateDiffCommentDraft
}) {
  const rows = useMemo(() => (file.patch ? parseUnifiedDiff(file.patch) : []), [file.patch])
  const paired = useMemo(() => buildSideBySide(rows), [rows])
  const groups = useMemo<RenderGroup[]>(() => {
    if (layout === 'stacked') {
      return rows.map((row, index) => ({
        key: `${String(index)}:${row.kind}`,
        fullWidth: false,
        cells: [{ row, cellSide: 'unified' }],
      }))
    }

    return paired.map((entry, index) => {
      if (entry.kind === 'lines') {
        return {
          key: `${String(index)}:lines`,
          fullWidth: false,
          cells: [
            entry.left ? { row: entry.left, cellSide: 'left' } : null,
            entry.right ? { row: entry.right, cellSide: 'right' } : null,
          ],
        }
      }

      return {
        key: `${String(index)}:${entry.kind}`,
        fullWidth: true,
        cells: [{ row: entry.row, cellSide: 'unified' }],
      }
    })
  }, [paired, rows, layout])
  const entries = useMemo<DiffRowEntry[]>(
    () => groups.flatMap((group) => group.cells.filter((cell): cell is GroupCell => cell !== null)),
    [groups],
  )
  const editor = useDiffCommentEditor({
    file,
    base,
    layout,
    entries,
    draftKey,
    drafts,
    updateDraft,
  })
  const { selection } = editor

  if (file.omitted) {
    return (
      <div className="px-3 py-6 text-center text-[12px] text-tertiary">
        {omittedMessage(file.omitted)}
      </div>
    )
  }
  if (rows.length === 0) return null

  const commenting = Boolean(draftKey)
  const bounds = selection ? selectionBounds(selection) : null
  let lastSelectedGroup = -1

  if (selection) {
    for (const [index, group] of groups.entries()) {
      const hit = group.cells.some((cell) => {
        if (!cell) return false
        const target = lineTargetForRow(cell.row, cell.cellSide)

        return target !== null && selectionContains(selection, target)
      })

      if (hit) lastSelectedGroup = index
    }
  }
  let boxKey = ''

  if (editor.editingId) boxKey = `edit:${editor.editingId}`
  else if (selection && bounds) {
    boxKey = `${selection.side}:${String(bounds.startLine)}-${String(bounds.endLine)}`
  }

  function renderCell(cell: GroupCell, reactKey: string, className?: string) {
    const target = lineTargetForRow(cell.row, cell.cellSide)
    const rowKey = target ? `${target.side}:${String(target.line)}` : ''
    const selected = selection !== null && target !== null && selectionContains(selection, target)

    return (
      <DiffRow
        key={reactKey}
        row={cell.row}
        side={cell.cellSide}
        colorBlind={colorBlind}
        selected={selected}
        selectable={commenting && target !== null}
        hasComment={target !== null && editor.hasComment(target)}
        onSelectLine={(_row, _side, options) => {
          if (target) editor.selectLine(target, Boolean(options?.shiftKey))
        }}
        elementRef={(element) => editor.rememberRow(rowKey, element)}
        className={className}
      />
    )
  }

  function renderPair(group: RenderGroup) {
    const left = group.cells[0]
    const right = group.cells[1]

    return (
      <>
        {left ? (
          renderCell(left, `${group.key}:left`)
        ) : (
          <div
            data-line-old=""
            data-line-new=""
            data-side="left"
            className="min-h-5 bg-surface-muted/30"
          />
        )}
        {right ? (
          renderCell(right, `${group.key}:right`)
        ) : (
          <div
            data-line-old=""
            data-line-new=""
            data-side="right"
            className="min-h-5 bg-surface-muted/30"
          />
        )}
      </>
    )
  }

  const box = selection ? (
    <DiffCommentBox
      key={boxKey}
      comment={editor.comment}
      editing={Boolean(editor.editingId)}
      focusOnOpen={editor.focusOnOpen}
      onChange={editor.changeComment}
      onSubmit={editor.submitComment}
      onCancel={editor.closeComment}
      onRemove={editor.editingId ? editor.removeEditing : undefined}
    />
  ) : null

  if (layout === 'stacked') {
    return (
      <div className="overflow-x-auto py-1 scrollbar-thin">
        {groups.map((group, index) => (
          <Fragment key={group.key}>
            {group.cells[0] ? renderCell(group.cells[0], group.key) : null}
            {index === lastSelectedGroup && box ? <div className="px-3 py-2">{box}</div> : null}
          </Fragment>
        ))}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 py-1">
      {groups.map((group, index) => (
        <Fragment key={group.key}>
          {group.fullWidth && group.cells[0]
            ? renderCell(group.cells[0], `${group.key}:full`, 'col-span-2')
            : null}
          {group.fullWidth ? null : renderPair(group)}
          {index === lastSelectedGroup && box ? (
            <div className="col-span-2 px-3 py-2">{box}</div>
          ) : null}
        </Fragment>
      ))}
    </div>
  )
}
