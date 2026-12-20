import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Maximize2,
  Search,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import { DataTableGrid } from './DataTableGrid'
import {
  DATA_TABLE_PAGE_SIZE,
  exportDataTable,
  filterDataTableRows,
  paginateDataTableRows,
  sortDataTableRows,
} from './dataTableLogic'
import { nextSortState } from './tableSort'

import type { DataTableExportFormat } from './dataTableLogic'
import type { SortState } from './tableSort'
import type { DataTableBlock } from '@mexerica/chat-ui'

function triggerCsvDownload(csv: string, title?: string): void {
  const slug = title
    ? title
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-|-$/g, '')
    : ''
  const filename = `${slug || 'table'}.csv`
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function TableActions({
  copied,
  showFullscreen,
  onCopy,
  onDownloadCsv,
  onFullscreen,
}: {
  copied: boolean
  showFullscreen: boolean
  onCopy: (format: DataTableExportFormat) => void
  onDownloadCsv: () => void
  onFullscreen?: () => void
}) {
  return (
    <div className="flex items-center gap-0.5">
      <Menu>
        <MenuTrigger
          render={
            <IconButton
              size="sm"
              label={copied ? t('Copied') : t('Copy table')}
              icon={copied ? <Check className="text-success" /> : <Copy />}
            />
          }
        />
        <MenuContent align="end" className="min-w-[140px]">
          <MenuItem title={t('Copy as Markdown')} onClick={() => onCopy('md')}>
            {t('Markdown')}
          </MenuItem>
          <MenuItem title={t('Copy as TSV')} onClick={() => onCopy('tsv')}>
            {t('TSV')}
          </MenuItem>
          <MenuItem title={t('Copy as CSV')} onClick={() => onCopy('csv')}>
            {t('CSV')}
          </MenuItem>
        </MenuContent>
      </Menu>
      <IconButton
        size="sm"
        label={t('Download as CSV')}
        icon={<Download />}
        onClick={onDownloadCsv}
      />
      {showFullscreen && onFullscreen && (
        <IconButton
          size="sm"
          label={t('View fullscreen')}
          icon={<Maximize2 />}
          onClick={onFullscreen}
        />
      )}
    </div>
  )
}

/** Rich catalog `data-table@1` block: typed formatting, sort, filter, 50-row pagination, and safe CSV export. */
export function DataTable({ block }: { block: DataTableBlock }) {
  const { title, columns, rows, currency, caption } = block.props
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortState>(null)
  const [page, setPage] = useState(1)
  const [copied, setCopied] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const filtered = useMemo(
    () => filterDataTableRows(rows, columns, query, currency, locale),
    [rows, columns, query, currency],
  )
  const sorted = useMemo(
    () => sortDataTableRows(filtered, columns, sort, locale),
    [filtered, columns, sort],
  )
  const paged = useMemo(
    () => paginateDataTableRows(sorted, page, DATA_TABLE_PAGE_SIZE),
    [sorted, page],
  )

  const handleFilterChange = useCallback((value: string) => {
    setQuery(value)
    setPage(1)
  }, [])

  const handleSort = useCallback((columnIndex: number) => {
    setSort((prev) => nextSortState(prev, columnIndex))
    setPage(1)
  }, [])

  const handleCopy = useCallback(
    async (format: DataTableExportFormat) => {
      const text = exportDataTable(columns, sorted, format, currency, locale)

      try {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
        copyTimerRef.current = setTimeout(() => setCopied(false), 2000)
      } catch {
        toast.error(t('Copy failed'))
      }
    },
    [columns, sorted, currency],
  )

  const handleDownloadCsv = useCallback(() => {
    const csv = exportDataTable(columns, sorted, 'csv', currency, locale)

    triggerCsvDownload(csv, title)
  }, [columns, sorted, currency, title])

  const emptyLabel = query.trim() ? t('No matching rows') : t('No rows')
  const showFilter = rows.length > 1

  const renderPagination = () =>
    paged.total > DATA_TABLE_PAGE_SIZE ? (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-control/70 bg-surface-sunken/30 px-3 py-1.5 text-[12px] text-secondary">
        <span className="tabular-nums">
          {t('Showing {start}–{end} of {total}', {
            start: paged.start,
            end: paged.end,
            total: paged.total,
          })}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={paged.page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-md border border-line-control bg-surface px-2 py-1 text-[12px] text-main hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <ChevronLeft aria-hidden="true" className="size-3.5" strokeWidth={2} />
            <span>{t('Previous')}</span>
          </button>
          <button
            type="button"
            disabled={paged.page >= paged.pageCount}
            onClick={() => setPage((p) => Math.min(paged.pageCount, p + 1))}
            className="inline-flex items-center gap-1 rounded-md border border-line-control bg-surface px-2 py-1 text-[12px] text-main hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <span>{t('Next')}</span>
            <ChevronRight aria-hidden="true" className="size-3.5" strokeWidth={2} />
          </button>
        </div>
      </div>
    ) : null

  return (
    <section
      aria-label={title ?? t('Table')}
      data-ui-block="data-table"
      className="my-2 overflow-hidden rounded-lg border border-line-control bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-control/70 bg-surface-sunken/40 px-3 py-1.5">
        <div className="min-w-0 flex-1">
          {title && <h4 className="truncate text-[13.5px] font-semibold text-main">{title}</h4>}
        </div>
        <div className="flex items-center gap-1.5">
          {showFilter && (
            <div className="relative flex items-center">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2 size-3.5 text-tertiary"
                strokeWidth={2}
              />
              <input
                type="search"
                value={query}
                onChange={(e) => handleFilterChange(e.target.value)}
                placeholder={t('Filter rows')}
                aria-label={t('Filter rows')}
                className="h-7 w-40 rounded-md border border-line-control bg-surface pl-7 pr-6 text-[12.5px] text-main placeholder:text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus sm:w-48"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t('Clear')}
                  onClick={() => handleFilterChange('')}
                  className="absolute right-1.5 rounded p-0.5 text-tertiary hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <X aria-hidden="true" className="size-3" strokeWidth={2} />
                </button>
              )}
            </div>
          )}
          <TableActions
            copied={copied}
            showFullscreen
            onCopy={(format) => {
              void handleCopy(format)
            }}
            onDownloadCsv={handleDownloadCsv}
            onFullscreen={() => setFullscreen(true)}
          />
        </div>
      </div>
      <DataTableGrid
        columns={columns}
        rows={paged.items}
        currency={currency}
        sort={sort}
        onSort={handleSort}
        emptyLabel={emptyLabel}
      />
      {renderPagination()}
      {caption && (
        <div className="border-t border-line-control/50 px-3 py-1.5 text-[11.5px] text-tertiary">
          {caption}
        </div>
      )}
      <Modal
        open={fullscreen}
        onClose={() => setFullscreen(false)}
        title={title ?? t('Table')}
        width={1040}
        headerCompact
        headerDivider
        headerActions={
          <TableActions
            copied={copied}
            showFullscreen={false}
            onCopy={(format) => {
              void handleCopy(format)
            }}
            onDownloadCsv={handleDownloadCsv}
          />
        }
      >
        <div className="overflow-hidden rounded-md border border-line-control bg-surface">
          <DataTableGrid
            columns={columns}
            rows={paged.items}
            currency={currency}
            sort={sort}
            onSort={handleSort}
            emptyLabel={emptyLabel}
          />
          {renderPagination()}
        </div>
      </Modal>
    </section>
  )
}
