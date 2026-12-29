import { t } from '../../i18n'
import { FileStatusIcon } from '../../views/github-repo/FileStatusIcon'
import { DiffFileBody } from '../turn-changes/DiffFileBody'
import { parseUnifiedDiff } from '../turn-changes/diffModel'
import { useTurnChangesColorBlind } from '../turn-changes/preference'

import type { AskedChange } from '../../../../backend/src/mexerica/file-approval/title.ts'

/** Each file a request would change, with its whole path and what leaves and enters it. */
export function FileChanges({ changes }: { changes: readonly AskedChange[] }) {
  const colorBlind = useTurnChangesColorBlind()

  return (
    <ul className="mt-2 flex flex-col gap-2">
      {changes.map((change, index) => {
        const rows = parseUnifiedDiff(change.patch)
        const count = (kind: string) => rows.filter((row) => row.kind === kind).length

        return (
          <li
            key={`${String(index)}:${change.path}`}
            data-file-change={change.path}
            className="overflow-hidden rounded-lg border border-line-control/80 bg-surface-sheet"
          >
            <div className="flex items-start gap-2 px-3 py-2">
              <span className="mt-0.5">
                <FileStatusIcon status={change.status === 'deleted' ? 'removed' : change.status} />
              </span>
              <span className="min-w-0 flex-1 break-all font-mono text-[12px] text-main">
                {change.path}
              </span>
              <span className="shrink-0 text-[11px] font-medium tabular-nums text-secondary">
                +{count('add')} −{count('del')}
              </span>
            </div>
            {change.previousPath && (
              <div className="border-t border-line-control/60 px-3 py-1.5 text-[11px] text-secondary">
                {t('Renamed from')}{' '}
                <span className="break-all font-mono">{change.previousPath}</span>
              </div>
            )}
            {rows.length > 0 && (
              <div className="max-h-72 overflow-y-auto border-t border-line-control/70 scrollbar-thin">
                <DiffFileBody
                  file={{ ...change, additions: count('add'), deletions: count('del') }}
                  layout="stacked"
                  colorBlind={colorBlind}
                />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
