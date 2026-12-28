import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  extractTableDataFromElement,
  StreamdownContext,
  tableDataToMarkdown,
  tableDataToTSV,
} from 'streamdown'

import { Modal } from '../../components/Modal'
import { MenuItem } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import {
  canWriteClipboardItems,
  serializeTableElementForChat,
  serializeTableElementToHtml,
  writeRichTableToClipboard,
} from './tableClipboard'
import { nextSortState, safeTableDataToCsv } from './tableSort'
import { TableToolbar } from './TableToolbar'
import { enhanceTableChildren } from './tableTransform'

import type { SortState } from './tableSort'
import type { ReactNode } from 'react'
import type { TableData } from 'streamdown'

type CopyFormat = 'md' | 'tsv' | 'csv' | 'html' | 'chat' | 'png'

function serializeTableData(data: TableData, format: CopyFormat): string {
  if (format === 'csv') return safeTableDataToCsv(data)
  if (format === 'tsv') return tableDataToTSV(data)

  return tableDataToMarkdown(data)
}

function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function SortableTable({ children }: { children?: ReactNode }) {
  const { isAnimating } = useContext(StreamdownContext)
  const [sort, setSort] = useState<SortState>(null)
  const [copied, setCopied] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const tableRef = useRef<HTMLTableElement>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handleSort = useCallback((column: number) => {
    setSort((prev) => nextSortState(prev, column))
  }, [])

  const handleCopy = useCallback(async (format: CopyFormat) => {
    const table = tableRef.current

    if (!table) return

    try {
      if (format === 'png') {
        if (!canWriteClipboardItems()) throw new Error('Image clipboard unavailable')
        // Start the clipboard write synchronously inside the click handler to keep user activation.
        const pngPromise = import('./tablePng').then((module) => module.renderTablePng(table))

        await Promise.all([
          navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })]),
          pngPromise,
        ])
      } else if (format === 'html') {
        const html = serializeTableElementToHtml(table)

        await writeRichTableToClipboard(html, `<meta charset="utf-8">${html}`)
      } else if (format === 'chat') {
        const { text, html } = serializeTableElementForChat(table)

        await writeRichTableToClipboard(text, html)
      } else {
        const data = extractTableDataFromElement(table)
        const text = serializeTableData(data, format)

        await navigator.clipboard.writeText(text)
      }
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error(t('Copy failed'))
    }
  }, [])

  const handleDownloadCsv = useCallback(() => {
    const table = tableRef.current

    if (!table) return
    const data = extractTableDataFromElement(table)
    const csv = safeTableDataToCsv(data)

    triggerFileDownload(csv, 'table.csv', 'text/csv;charset=utf-8')
  }, [])

  const renderedChildren = useMemo(
    () => enhanceTableChildren(children, sort, isAnimating, handleSort),
    [children, sort, isAnimating, handleSort],
  )

  const copyItem = (format: CopyFormat, label: string) => (
    <MenuItem onClick={() => void handleCopy(format)}>{label}</MenuItem>
  )
  const renderToolbar = (onFullscreen?: () => void) => (
    <TableToolbar
      menuClassName="min-w-[180px]"
      disabled={isAnimating}
      copied={copied}
      onDownloadCsv={handleDownloadCsv}
      onFullscreen={onFullscreen}
    >
      {copyItem('md', t('Copy as Markdown'))}
      {copyItem('tsv', t('Copy as TSV'))}
      {copyItem('csv', t('Copy as CSV'))}
      {copyItem('html', t('Copy as HTML'))}
      {copyItem('chat', t('Copy for chat'))}
      {canWriteClipboardItems() && copyItem('png', t('Copy as PNG'))}
    </TableToolbar>
  )

  return (
    <div className="my-2 overflow-hidden rounded-md border border-line-control bg-surface">
      <div className="flex items-center justify-end border-b border-line-control/70 bg-surface-sunken/40 px-2 py-1">
        {renderToolbar(() => setFullscreen(true))}
      </div>
      <div className="overflow-x-auto scrollbar-thin">
        <table ref={tableRef} className="w-full border-separate border-spacing-0 text-[13.5px]">
          {renderedChildren}
        </table>
      </div>
      <Modal
        open={fullscreen}
        onClose={() => setFullscreen(false)}
        title={t('Table')}
        width={1040}
        headerCompact
        headerDivider
        headerActions={renderToolbar()}
      >
        <div className="overflow-x-auto scrollbar-thin p-4">
          <table className="w-full border-separate border-spacing-0 rounded-md border border-line-control text-[13.5px]">
            {renderedChildren}
          </table>
        </div>
      </Modal>
    </div>
  )
}
