import { Check, Copy, Download, Maximize2 } from 'lucide-react'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  extractTableDataFromElement,
  StreamdownContext,
  tableDataToMarkdown,
  tableDataToTSV,
} from 'streamdown'

import { Modal } from '../../components/Modal'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import {
  canWriteClipboardItems,
  serializeTableElementForChat,
  serializeTableElementToHtml,
  writeRichTableToClipboard,
} from './tableClipboard'
import { nextSortState, safeTableDataToCsv } from './tableSort'
import { enhanceTableChildren } from './tableTransform'

import type { SortState } from './tableSort'
import type { ReactNode } from 'react'
import type { ControlsConfig, CSVSeparator, TableData } from 'streamdown'

type CopyFormat = 'md' | 'tsv' | 'csv' | 'html' | 'chat' | 'png'

function resolveTableControls(controls: ControlsConfig | undefined): {
  showCopy: boolean
  showDownload: boolean
  showFullscreen: boolean
  csvSeparator: CSVSeparator | undefined
} {
  if (controls === false) {
    return { showCopy: false, showDownload: false, showFullscreen: false, csvSeparator: undefined }
  }
  if (controls === true || controls === undefined) {
    return { showCopy: true, showDownload: true, showFullscreen: true, csvSeparator: undefined }
  }
  const table = controls.table

  if (table === false) {
    return { showCopy: false, showDownload: false, showFullscreen: false, csvSeparator: undefined }
  }
  if (table === true || table === undefined) {
    return { showCopy: true, showDownload: true, showFullscreen: true, csvSeparator: undefined }
  }

  return {
    showCopy: table.copy !== false,
    showDownload: table.download !== false,
    showFullscreen: table.fullscreen !== false,
    csvSeparator: table.csvSeparator,
  }
}

function serializeTableData(
  data: TableData,
  format: CopyFormat,
  csvSeparator: CSVSeparator | undefined,
): string {
  if (format === 'csv') return safeTableDataToCsv(data, csvSeparator)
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

type ToolbarProps = {
  disabled: boolean
  copied: boolean
  showCopy: boolean
  showDownload: boolean
  showFullscreen: boolean
  onCopy: (format: CopyFormat) => void
  onDownloadCsv: () => void
  onFullscreen?: () => void
}

function TableToolbar({
  disabled,
  copied,
  showCopy,
  showDownload,
  showFullscreen,
  onCopy,
  onDownloadCsv,
  onFullscreen,
}: ToolbarProps) {
  const showPng = canWriteClipboardItems()

  return (
    <div className="flex items-center gap-0.5">
      {showCopy && (
        <Menu>
          <MenuTrigger
            render={
              <IconButton
                size="sm"
                disabled={disabled}
                label={copied ? t('Copied') : t('Copy table')}
                icon={copied ? <Check className="text-success" /> : <Copy />}
              />
            }
          />
          <MenuContent align="end" className="min-w-[180px]">
            <MenuItem onClick={() => onCopy('md')}>{t('Copy as Markdown')}</MenuItem>
            <MenuItem onClick={() => onCopy('tsv')}>{t('Copy as TSV')}</MenuItem>
            <MenuItem onClick={() => onCopy('csv')}>{t('Copy as CSV')}</MenuItem>
            <MenuItem onClick={() => onCopy('html')}>{t('Copy as HTML')}</MenuItem>
            <MenuItem onClick={() => onCopy('chat')}>{t('Copy for chat')}</MenuItem>
            {showPng && <MenuItem onClick={() => onCopy('png')}>{t('Copy as PNG')}</MenuItem>}
          </MenuContent>
        </Menu>
      )}
      {showDownload && (
        <IconButton
          size="sm"
          disabled={disabled}
          label={t('Download as CSV')}
          icon={<Download />}
          onClick={onDownloadCsv}
        />
      )}
      {showFullscreen && onFullscreen && (
        <IconButton
          size="sm"
          disabled={disabled}
          label={t('View fullscreen')}
          icon={<Maximize2 />}
          onClick={onFullscreen}
        />
      )}
    </div>
  )
}

export function SortableTable({ children }: { children?: ReactNode }) {
  const { controls, isAnimating } = useContext(StreamdownContext)
  const [sort, setSort] = useState<SortState>(null)
  const [copied, setCopied] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const tableRef = useRef<HTMLTableElement>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const { showCopy, showDownload, showFullscreen, csvSeparator } = useMemo(
    () => resolveTableControls(controls),
    [controls],
  )
  const hasToolbar = showCopy || showDownload || showFullscreen

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handleSort = useCallback((column: number) => {
    setSort((prev) => nextSortState(prev, column))
  }, [])

  const handleCopy = useCallback(
    async (format: CopyFormat) => {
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
          const text = serializeTableData(data, format, csvSeparator)

          await navigator.clipboard.writeText(text)
        }
        setCopied(true)
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
        copyTimerRef.current = setTimeout(() => setCopied(false), 2000)
      } catch {
        toast.error(t('Copy failed'))
      }
    },
    [csvSeparator],
  )

  const handleDownloadCsv = useCallback(() => {
    const table = tableRef.current

    if (!table) return
    const data = extractTableDataFromElement(table)
    const csv = safeTableDataToCsv(data, csvSeparator)

    triggerFileDownload(csv, 'table.csv', 'text/csv;charset=utf-8')
  }, [csvSeparator])

  const renderedChildren = useMemo(
    () => enhanceTableChildren(children, sort, isAnimating, handleSort),
    [children, sort, isAnimating, handleSort],
  )

  return (
    <div className="my-2 overflow-hidden rounded-md border border-line-control bg-surface">
      {hasToolbar && (
        <div className="flex items-center justify-end border-b border-line-control/70 bg-surface-sunken/40 px-2 py-1">
          <TableToolbar
            disabled={isAnimating}
            copied={copied}
            showCopy={showCopy}
            showDownload={showDownload}
            showFullscreen={showFullscreen}
            onCopy={(format) => {
              void handleCopy(format)
            }}
            onDownloadCsv={handleDownloadCsv}
            onFullscreen={() => setFullscreen(true)}
          />
        </div>
      )}
      <div className="overflow-x-auto scrollbar-thin">
        <table ref={tableRef} className="w-full border-separate border-spacing-0 text-[13.5px]">
          {renderedChildren}
        </table>
      </div>
      {showFullscreen && (
        <Modal
          open={fullscreen}
          onClose={() => setFullscreen(false)}
          title={t('Table')}
          width={1040}
          headerCompact
          headerDivider
          headerActions={
            <TableToolbar
              disabled={isAnimating}
              copied={copied}
              showCopy={showCopy}
              showDownload={showDownload}
              showFullscreen={false}
              onCopy={(format) => {
                void handleCopy(format)
              }}
              onDownloadCsv={handleDownloadCsv}
            />
          }
        >
          <div className="overflow-x-auto scrollbar-thin p-4">
            <table className="w-full border-separate border-spacing-0 rounded-md border border-line-control text-[13.5px]">
              {renderedChildren}
            </table>
          </div>
        </Modal>
      )}
    </div>
  )
}
