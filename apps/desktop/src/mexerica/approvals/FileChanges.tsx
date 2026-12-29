import { t } from '../../i18n'
import { FileStatusIcon } from '../../views/github-repo/FileStatusIcon'
import { DiffFileBody } from '../turn-changes/DiffFileBody'
import { parseUnifiedDiff } from '../turn-changes/diffModel'
import { useTurnChangesColorBlind } from '../turn-changes/preference'

import type { AskedChange } from '../../../../../packages/file-changes/src/title.ts'

/** Characters that show nothing, or turn the text around them, written out as their code. */
const HIDDEN =
  /[\u00AD\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu
const inSight = (text: string) =>
  text.replaceAll(
    HIDDEN,
    (hidden) => `[U+${(hidden.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}]`,
  )

/** Each file a request would change, with its whole path and what leaves and enters it. */
export function FileChanges({ changes }: { changes: readonly AskedChange[] }) {
  const colorBlind = useTurnChangesColorBlind()

  return (
    <ul className="flex flex-col gap-2">
      {changes.map((change, index) => {
        const patch = inSight(change.patch)
        const rows = parseUnifiedDiff(patch)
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
                <bdi>{change.path}</bdi>
              </span>
              <span className="shrink-0 text-[11px] font-medium tabular-nums text-secondary">
                +{count('add')} −{count('del')}
              </span>
            </div>
            {change.previousPath && (
              <div className="border-t border-line-control/60 px-3 py-1.5 text-[11px] text-secondary">
                {t('Renamed from')} <bdi className="break-all font-mono">{change.previousPath}</bdi>
              </div>
            )}
            {rows.length > 0 && (
              <div
                dir="ltr"
                className="max-h-72 overflow-y-auto border-t border-line-control/70 scrollbar-thin [&_[data-side]]:min-w-0 [&_[data-side]]:whitespace-pre-wrap [&_[data-side]]:break-all"
              >
                <DiffFileBody
                  file={{ ...change, patch, additions: count('add'), deletions: count('del') }}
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
