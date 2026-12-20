import { Download } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

export type DeliverablesZipBusy = 'selected' | 'all' | null

/** The selection bar of the deliverables list: count in words and both ZIP downloads. */
export function DeliverablesZipBar({
  selectedCount,
  totalCount,
  busy,
  onDownloadSelected,
  onDownloadAll,
}: {
  selectedCount: number
  totalCount: number
  busy: DeliverablesZipBusy
  onDownloadSelected: () => void
  onDownloadAll: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {selectedCount > 0 && (
        <span className="text-[12px] tabular-nums text-tertiary">
          {t('{count} selected', { count: String(selectedCount) })}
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
        {busy === 'all' ? t('Zipping…') : t('Download all (.zip)')}
      </Button>
    </div>
  )
}
