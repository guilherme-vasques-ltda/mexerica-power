// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { ChevronDown, ChevronRight, History, Star } from 'lucide-react'

import { t } from '../../i18n'

import type { Item } from '../../components/sidebar/types'
import type { NewTabOption } from '../../lib/launcherMatch'
import type { ReactNode } from 'react'

export function LauncherIcon({ item }: { item: Item }) {
  const Icon = item.icon

  return (
    <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-secondary transition-colors group-data-[active]:text-main">
      {item.iconNode ?? (Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={1.7} /> : null)}
    </span>
  )
}

export function NewTabOptionRow({
  option,
  index,
  active,
  onHover,
  id,
  tile,
  starred,
  onToggleFavorite,
}: {
  option: NewTabOption
  index: number
  active: boolean
  onHover: (index: number) => void
  id: string
  tile?: boolean
  starred: boolean
  onToggleFavorite?: (item: Item) => void
}) {
  const { item } = option

  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      data-active={active ? '' : undefined}
      onMouseMove={() => onHover(index)}
      className={clsx(
        'group relative flex min-w-0 items-center transition-colors',
        tile ? 'rounded-xl border border-line-control/70' : 'rounded-lg',
        active ? 'bg-state-selected' : tile && 'bg-surface-panel',
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        onClick={(event) => option.open(event.metaKey || event.ctrlKey)}
        title={option.label}
        className={clsx(
          'flex min-w-0 flex-1 items-center px-2 outline-none',
          tile
            ? 'h-16 flex-col justify-center gap-1 text-xs font-medium [&>span:first-child]:text-link [&_svg]:size-[18px]'
            : 'gap-2 py-1.5 text-start text-[13px]',
        )}
      >
        {option.icon}
        <span className="w-full min-w-0 truncate text-main">{option.label}</span>
        {option.detail && (
          <span className="max-w-[45%] flex-shrink-0 truncate text-xs text-tertiary">
            {option.detail}
          </span>
        )}
      </button>
      {onToggleFavorite && item && (
        <button
          type="button"
          onClick={() => onToggleFavorite(item)}
          className={clsx(
            'me-1 flex size-6 shrink-0 items-center justify-center rounded-md transition-opacity hover:bg-state-hover group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-line-focus',
            tile && 'absolute end-0 top-1',
            starred ? 'text-link' : 'text-tertiary',
            (tile || !starred) && 'opacity-0',
          )}
          aria-pressed={starred}
          aria-label={
            starred
              ? t('Remove {title} from Favorites', { title: option.label })
              : t('Add {title} to Favorites', { title: option.label })
          }
        >
          <Star className="size-3.5" fill={starred ? 'currentColor' : 'none'} strokeWidth={1.7} />
        </button>
      )}
    </div>
  )
}

export function HistoryIcon() {
  return (
    <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center text-tertiary">
      <History className="h-3.5 w-3.5" />
    </span>
  )
}

export function NewTabGroupSection({
  title,
  favorites,
  count,
  collapsed,
  onToggle,
  children,
}: {
  title: string
  favorites?: boolean
  count: number
  collapsed: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <section className="border-b border-line-control/60 py-2 last:border-0">
      <h2 className="mb-1">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={onToggle}
          className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-start text-xs font-semibold text-secondary outline-none transition-colors hover:text-secondary focus-visible:text-secondary focus-visible:ring-1 focus-visible:ring-line-control"
        >
          <span className="t-icon-swap h-3 w-3 shrink-0" data-state={collapsed ? 'a' : 'b'}>
            <ChevronRight className="t-icon h-3 w-3 rtl:-scale-x-100" data-icon="a" />
            <ChevronDown className="t-icon h-3 w-3" data-icon="b" />
          </span>
          <span>{title}</span>
          {collapsed && <span className="tabular-nums font-normal">{count}</span>}
        </button>
      </h2>
      {!collapsed && (
        <div
          className={
            favorites
              ? 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,100px),1fr))] gap-1 pb-1'
              : undefined
          }
        >
          {children}
        </div>
      )}
    </section>
  )
}
