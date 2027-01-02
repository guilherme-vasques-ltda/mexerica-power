import { ChevronDown, ChevronRight } from 'lucide-react'

/** A foldable section's title in the Bots list: its arrow, its name and how many it holds. */
export function SidebarGroupTitle({
  name,
  count,
  collapsed,
  onToggle,
  label,
}: {
  name: string
  count?: number
  collapsed: boolean
  onToggle: () => void
  /** Read instead of the name and number, where the number needs its noun. */
  label?: string
}) {
  const Chevron = collapsed ? ChevronRight : ChevronDown

  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={label}
      onClick={onToggle}
      className="flex h-6 min-w-0 flex-1 items-center gap-1 rounded-md px-2 text-start text-[11.5px] font-normal text-tertiary outline-none hover:text-secondary focus-visible:ring-1 focus-visible:ring-line-focus"
    >
      <Chevron className={`size-3 shrink-0 ${collapsed ? 'rtl:-scale-x-100' : ''}`} aria-hidden />
      <span className="min-w-0 truncate">{name}</span>
      {count !== undefined && (
        <span className="shrink-0 tabular-nums text-tertiary/80">{count}</span>
      )}
    </button>
  )
}
