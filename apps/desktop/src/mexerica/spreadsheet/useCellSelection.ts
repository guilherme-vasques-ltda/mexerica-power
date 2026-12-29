import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { copySpreadsheetRange, selectionBounds } from './rangeClipboard'

import type { XlsxSheet } from '../../lib/xlsxXml'
import type { CellAddress, CellSelection } from './rangeClipboard'
import type { KeyboardEvent, MouseEvent } from 'react'

const DIRECTIONS = new Map<string, CellAddress>([
  ['ArrowDown', { row: 1, column: 0 }],
  ['ArrowUp', { row: -1, column: 0 }],
  ['ArrowLeft', { row: 0, column: -1 }],
  ['ArrowRight', { row: 0, column: 1 }],
])

export function useCellSelection(sheet: XlsxSheet, scrollToRow: (row: number) => void) {
  const id = useId()
  const grid = useRef<HTMLTableElement>(null)
  const dragAnchor = useRef<CellAddress | null>(null)
  const scrollFocus = useRef(false)
  const [selection, setSelection] = useState<CellSelection | null>(null)
  const bounds = selection && selectionBounds(selection)
  const cellId = ({ row, column }: CellAddress) => `${id}-${String(row)}-${String(column)}`
  const activeId = selection && cellId(selection.focus)

  useEffect(() => {
    const window = grid.current?.ownerDocument.defaultView
    const stopDragging = () => {
      dragAnchor.current = null
    }

    window?.addEventListener('mouseup', stopDragging)
    window?.addEventListener('blur', stopDragging)

    return () => {
      window?.removeEventListener('mouseup', stopDragging)
      window?.removeEventListener('blur', stopDragging)
    }
  }, [])

  useLayoutEffect(() => {
    if (!scrollFocus.current || !activeId) return
    const cell = grid.current?.ownerDocument.getElementById(activeId)
    const viewport = grid.current?.parentElement

    if (!cell || !viewport) return
    scrollFocus.current = false
    const { left, right } = cell.getBoundingClientRect()
    const viewportRect = viewport.getBoundingClientRect()
    const end = viewportRect.left + viewport.clientWidth

    if (left < viewportRect.left) viewport.scrollLeft += left - viewportRect.left
    else if (right > end) viewport.scrollLeft += right - end
  })

  const copy = async () => {
    if (!selection) return
    try {
      if (await copySpreadsheetRange(sheet, selection)) toast.success(t('Copied'))
      else toast.error(t('Select fewer cells to copy'))
    } catch {
      toast.error(t('Copy failed'))
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && selection) {
      event.preventDefault()
      void copy()

      return
    }

    if (event.key === 'Escape' && selection) {
      event.stopPropagation()
      dragAnchor.current = null
      scrollFocus.current = false
      setSelection(null)

      return
    }

    const step = DIRECTIONS.get(event.key)

    if (!step || event.altKey || event.ctrlKey || event.metaKey) return
    if (!sheet.rows.length || !sheet.columns) return
    event.preventDefault()
    const before = selection?.focus ?? { row: 0, column: 0 }
    const direction = grid.current && getComputedStyle(grid.current).direction === 'rtl' ? -1 : 1
    const focus = {
      row: Math.max(0, Math.min(before.row + step.row, sheet.rows.length - 1)),
      column: Math.max(0, Math.min(before.column + step.column * direction, sheet.columns - 1)),
    }

    setSelection({ anchor: event.shiftKey ? (selection?.anchor ?? before) : focus, focus })
    scrollFocus.current = true
    scrollToRow(focus.row)
  }

  const startSelection = (event: MouseEvent, focus: CellAddress) => {
    if (event.button !== 0) return
    event.preventDefault()
    scrollFocus.current = false
    grid.current?.focus({ preventScroll: true })
    const anchor = event.shiftKey && selection ? selection.anchor : focus

    dragAnchor.current = anchor
    setSelection({ anchor, focus })
  }

  const extendSelection = (event: MouseEvent, focus: CellAddress) => {
    if (!(event.buttons & 1)) dragAnchor.current = null
    if (dragAnchor.current) setSelection({ anchor: dragAnchor.current, focus })
  }

  return {
    grid,
    activeId,
    activeRow: selection?.focus.row,
    cellId,
    bounds,
    copy,
    onKeyDown,
    startSelection,
    extendSelection,
  }
}
