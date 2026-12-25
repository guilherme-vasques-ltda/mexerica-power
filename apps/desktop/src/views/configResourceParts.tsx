import { t } from '../i18n'

import type { LucideIcon } from 'lucide-react'

type SummaryItem = {
  label: string
  value: number
  icon: LucideIcon
}

export function ResourceSummary({ items }: { items: SummaryItem[] }) {
  return (
    <div className="grid grid-cols-4 border-b border-line-control/70 bg-surface-canvas">
      {items.map(({ label, value, icon: Icon }) => (
        <div key={label} className="min-w-0 border-r border-line-control px-4 py-3 last:border-r-0">
          <div className="flex items-center gap-2 text-[11.5px] uppercase tracking-wider text-tertiary">
            <Icon className="w-3.5 h-3.5" strokeWidth={1.8} />
            <span className="truncate">{label}</span>
          </div>
          <div className="mt-1 text-[18px] font-semibold text-main tabular-nums">{value}</div>
        </div>
      ))}
    </div>
  )
}

export function KeyChips({ keys, count }: { keys: string[]; count: number }) {
  if (count === 0) return <span className="text-tertiary">{t('No keys')}</span>
  const visible = keys.slice(0, 3)

  return (
    <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
      {visible.map((key) => (
        <span
          key={key}
          className="min-w-0 truncate rounded bg-surface-sunken px-1.5 py-0.5 font-mono text-[11.5px] text-secondary"
          title={key}
        >
          {key}
        </span>
      ))}
      {count > visible.length && (
        <span className="flex-shrink-0 text-[11.5px] text-tertiary">+{count - visible.length}</span>
      )}
    </div>
  )
}
