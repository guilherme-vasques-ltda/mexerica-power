// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { t } from '../../../i18n'
import { PrivateMedia, PrivateMediaToggle } from '../../../mexerica/broadcast-mode/PrivateMedia'

import { KIND_ICON } from './viewerItems'
import { PrivateMediaPosition } from '../../../mexerica/broadcast-mode/mediaLabel'

import type { ViewerItem } from './viewerItems'

/** The viewer's side panel: the shown file's name and size, and the rest of its group to jump to. */
export function ViewerDetails({
  items,
  index,
  size,
  onSelect,
}: {
  items: readonly ViewerItem[]
  index: number
  /** Pixel size of the shown image, once it has loaded. */
  size?: { width: number; height: number }
  onSelect: (index: number) => void
}) {
  const item = items.at(index)

  return (
    <aside
      aria-label={t('Details')}
      data-private-area=""
      className="mb-1 mr-4 mt-10 flex w-64 flex-shrink-0 flex-col overflow-hidden rounded-xl border border-main bg-elevated text-[12px] text-secondary [box-shadow:var(--surface-shadow-raised)]"
    >
      <div className="border-b border-main px-3 py-2.5">
        <div className="break-words text-[13px] font-medium text-main">
          {item?.shownName ?? item?.fileName}
        </div>
        {size && size.width > 0 && (
          <div className="mt-0.5 tabular-nums text-tertiary">
            <span className="sr-only">{t('Dimensions')} </span>
            {size.width} × {size.height}
          </div>
        )}
      </div>
      {items.length > 1 && (
        <ol className="min-h-0 flex-1 space-y-0.5 overflow-y-auto scrollbar-thin p-1.5">
          {items.map((entry, n) => {
            const Icon = KIND_ICON[entry.kind]

            return (
              <li key={`${String(n)}:${entry.fileName}`} className="relative">
                <button
                  type="button"
                  aria-current={n === index || undefined}
                  onClick={() => onSelect(n)}
                  className={clsx(
                    'flex w-full items-center gap-2 rounded-lg p-1.5 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus motion-reduce:transition-none',
                    n === index && 'bg-state-selected text-main',
                  )}
                >
                  <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-md border border-line-control bg-surface-sheet text-tertiary">
                    {entry.kind === 'image' && entry.url ? (
                      <PrivateMedia
                        itemKey={entry.key}
                        toggle={false}
                        inert={false}
                        className="block h-full w-full"
                      >
                        <img src={entry.url} alt="" className="h-full w-full object-cover" />
                      </PrivateMedia>
                    ) : (
                      <Icon className="h-4 w-4" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {entry.shownName ?? entry.fileName}
                  </span>
                </button>
                {/* Over the thumbnail, beside the row's button: a button cannot hold another. */}
                {entry.kind === 'image' && entry.url && (
                  <PrivateMediaPosition value={n + 1}>
                    <PrivateMediaToggle
                      itemKey={entry.key}
                      coverClassName="inset-auto start-1.5 top-1.5 h-10 min-h-0 w-10 min-w-0"
                      revealedClassName="bottom-auto end-auto start-1.5 top-1.5 h-5 w-5"
                    />
                  </PrivateMediaPosition>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </aside>
  )
}
