// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Fragment, useMemo, useRef, useState } from 'react'

import {
  addCitation,
  removeCitation,
  updateCitationComment,
  useDraftCitations,
} from '../citations/citationStore.ts'

import { DiffCommentBox } from './DiffCommentBox.tsx'
import { buildSideBySide, parseUnifiedDiff } from './diffModel.ts'
import { DiffRow } from './DiffRow.tsx'
import {
  applyLineClick,
  buildDiffExcerpt,
  diffCitationCovers,
  findDiffCitation,
  lineTargetForRow,
  selectionBounds,
  selectionContains,
  selectionFromRange,
} from './diffSelection.ts'
import { omittedMessage } from './turnChangesText.ts'

import type { ChangedFileView } from '../project-workspaces/contract.ts'
import type { DiffRow as DiffRowModel, DiffSide } from './diffModel.ts'
import type { DiffLineTarget, DiffRowEntry, DiffSelectionState } from './diffSelection.ts'
import type { TurnChangesLayout } from './preference.ts'

type GroupCell = { row: DiffRowModel; cellSide: DiffSide }
type RenderGroup = { key: string; fullWidth: boolean; cells: (GroupCell | null)[] }
export function DiffFileBody({
  file,
  layout,
  colorBlind,
  draftKey,
}: {
  file: ChangedFileView
  layout: TurnChangesLayout
  colorBlind: boolean
  draftKey?: string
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
  const citations = useDraftCitations(draftKey)
  const diffCitations = useMemo(
    () =>
      citations.filter(
        (citation) => citation.source.kind === 'diff' && citation.source.filePath === file.path,
      ),
    [citations, file.path],
  )
  const [selection, setSelection] = useState<DiffSelectionState | null>(null)
  const [editingId, setEditingId] = useState<string | undefined>()
  const [initialComment, setInitialComment] = useState('')
  const rowElements = useRef(new Map<string, HTMLDivElement>())
  const returnFocusKey = useRef<string | undefined>(undefined)

  if (file.omitted) {
    return (
      <div className="px-3 py-6 text-center text-[12px] text-tertiary">
        {omittedMessage(file.omitted)}
      </div>
    )
  }
  if (rows.length === 0) return null

  const commenting = Boolean(draftKey)
  const editingCitation = editingId
    ? diffCitations.find((citation) => citation.id === editingId)
    : undefined
  const bounds = selection ? selectionBounds(selection) : null
  const excerpt = selection ? buildDiffExcerpt(entries, selection) : ''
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

  if (editingCitation) boxKey = `edit:${editingCitation.id}`
  else if (selection && bounds) {
    boxKey = `${selection.side}:${String(bounds.startLine)}-${String(bounds.endLine)}`
  }

  function closeComment(returnFocus: boolean) {
    const key = returnFocusKey.current

    setSelection(null)
    setEditingId(undefined)
    setInitialComment('')
    if (returnFocus && key) rowElements.current.get(key)?.focus()
  }

  function submitComment(comment: string) {
    if (!draftKey || !selection || !bounds) return
    const cleaned = comment.trim() || undefined

    if (editingCitation) {
      updateCitationComment(draftKey, editingCitation.id, cleaned)
    } else {
      addCitation(draftKey, {
        source: {
          kind: 'diff',
          filePath: file.path,
          startLine: bounds.startLine,
          endLine: bounds.endLine,
          side: selection.side,
        },
        excerpt,
        comment: cleaned,
      })
    }
    closeComment(true)
  }

  function removeEditing() {
    if (!draftKey || !editingCitation) return
    removeCitation(draftKey, editingCitation.id)
    closeComment(true)
  }

  function handleSelect(row: DiffRowModel, side: DiffSide, options?: { shiftKey?: boolean }) {
    const target = lineTargetForRow(row, side)

    if (!draftKey || !target) return
    const rowKey = `${target.side}:${String(target.line)}`

    returnFocusKey.current = rowKey
    const extend =
      Boolean(options?.shiftKey) && selection !== null && selection.side === target.side

    if (extend && selection) {
      setSelection({ side: target.side, anchor: selection.anchor, focus: target.line })
      setEditingId(undefined)
      setInitialComment('')

      return
    }
    const citation = findDiffCitation(diffCitations, file.path, target)

    if (citation?.source.kind === 'diff') {
      setSelection(
        selectionFromRange(target.side, citation.source.startLine, citation.source.endLine),
      )
      setEditingId(citation.id)
      setInitialComment(citation.comment ?? '')

      return
    }
    setSelection(applyLineClick(selection, target, false))
    setEditingId(undefined)
    setInitialComment('')
  }

  function hasComment(target: DiffLineTarget | null) {
    if (!target) return false

    return diffCitations.some((citation) => diffCitationCovers(citation, file.path, target))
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
        hasComment={hasComment(target)}
        onSelectLine={handleSelect}
        elementRef={(element) => {
          if (!rowKey) return
          if (element) rowElements.current.set(rowKey, element)
          else rowElements.current.delete(rowKey)
        }}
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
      initialComment={initialComment}
      editing={Boolean(editingCitation)}
      onSubmit={submitComment}
      onCancel={() => closeComment(true)}
      onRemove={editingCitation ? removeEditing : undefined}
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
