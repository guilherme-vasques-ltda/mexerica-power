// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { CitationItem } from '../citations/citationModel.ts'
import type { DiffRow, DiffRowKind, DiffSide } from './diffModel.ts'

export type DiffLineSide = 'old' | 'new'

export type DiffLineTarget = {
  side: DiffLineSide
  line: number
}

export type DiffSelectionState = {
  side: DiffLineSide
  anchor: number
  focus: number
}

export type DiffRowEntry = {
  row: DiffRow
  cellSide: DiffSide
}

export function lineMarker(kind: DiffRowKind) {
  if (kind === 'add') return '+'
  if (kind === 'del') return '−'
  if (kind === 'context') return ' '

  return ''
}

export function lineTargetForRow(row: DiffRow, cellSide: DiffSide): DiffLineTarget | null {
  if (row.kind === 'hunk' || row.kind === 'noNewline') return null
  if (cellSide === 'left') {
    return row.oldLine === null ? null : { side: 'old', line: row.oldLine }
  }
  if (cellSide === 'right') {
    return row.newLine === null ? null : { side: 'new', line: row.newLine }
  }
  if (row.kind === 'del') {
    return row.oldLine === null ? null : { side: 'old', line: row.oldLine }
  }

  return row.newLine === null ? null : { side: 'new', line: row.newLine }
}

export function selectionBounds(selection: DiffSelectionState) {
  return selection.anchor <= selection.focus
    ? { startLine: selection.anchor, endLine: selection.focus }
    : { startLine: selection.focus, endLine: selection.anchor }
}

export function selectionContains(selection: DiffSelectionState, target: DiffLineTarget) {
  if (selection.side !== target.side) return false
  const { startLine, endLine } = selectionBounds(selection)

  return target.line >= startLine && target.line <= endLine
}

export function applyLineClick(
  current: DiffSelectionState | null,
  target: DiffLineTarget,
  extend: boolean,
): DiffSelectionState {
  if (extend && current?.side === target.side) {
    return { side: target.side, anchor: current.anchor, focus: target.line }
  }

  return { side: target.side, anchor: target.line, focus: target.line }
}

export function selectionFromRange(
  side: DiffLineSide,
  startLine: number,
  endLine: number,
): DiffSelectionState {
  return { side, anchor: startLine, focus: endLine }
}

export function buildDiffExcerpt(
  entries: readonly DiffRowEntry[],
  selection: DiffSelectionState,
): string {
  const lines: string[] = []

  for (const entry of entries) {
    const target = lineTargetForRow(entry.row, entry.cellSide)

    if (!target || !selectionContains(selection, target)) continue
    lines.push(`${lineMarker(entry.row.kind)}${entry.row.text}`)
  }

  return lines.join('\n')
}

export function diffCitationCovers(
  citation: CitationItem,
  filePath: string,
  target: DiffLineTarget,
): boolean {
  if (citation.source.kind !== 'diff') return false
  const source = citation.source

  if (source.filePath !== filePath) return false
  if (target.line < source.startLine || target.line > source.endLine) return false

  return source.side === undefined || source.side === 'unified' || source.side === target.side
}

export function findDiffCitation(
  citations: readonly CitationItem[],
  filePath: string,
  target: DiffLineTarget,
): CitationItem | undefined {
  return citations.find((citation) => diffCitationCovers(citation, filePath, target))
}
