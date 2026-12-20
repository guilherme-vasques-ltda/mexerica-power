import { Download } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

export type DeliverablesZipBusy = 'selected' | 'all' | null

/** The selection bar of the deliverables list: count in words, clearing it and both ZIP downloads. */
export function DeliverablesZipBar({
  selectedCount,
  totalCount,
  busy,
  onDownloadSelected,
  onDownloadAll,
  onClearSelection,
}: {
  selectedCount: number
  totalCount: number
  busy: DeliverablesZipBusy
  onDownloadSelected: () => void
  onDownloadAll: () => void
  onClearSelection: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {selectedCount > 0 && (
        <span className="flex items-center gap-1">
          <span className="text-[12px] tabular-nums text-tertiary">
            {selectedCount === 1
              ? t('1 selected')
              : t('{count} selected', { count: String(selectedCount) })}
          </span>
          <Button size="xs" variant="ghost" disabled={busy !== null} onClick={onClearSelection}>
            {t('Clear selection')}
          </Button>
        </span>
      )}
      <Button
        size="sm"
        variant="secondary"
        disabled={busy !== null || selectedCount === 0}
        aria-busy={busy === 'selected' || undefined}
        onClick={onDownloadSelected}
      >
        <Download className="size-3.5" aria-hidden />
        {busy === 'selected' ? t('Zipping…') : t('Download selected (.zip)')}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy !== null || totalCount === 0}
        aria-busy={busy === 'all' || undefined}
        onClick={onDownloadAll}
      >
        <Download className="size-3.5" aria-hidden />
        {busy === 'all' ? t('Zipping…') : t('Download all (.zip)')}
      </Button>
    </div>
  )
}
