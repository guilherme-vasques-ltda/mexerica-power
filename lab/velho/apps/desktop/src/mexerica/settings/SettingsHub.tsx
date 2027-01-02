import { ChevronRight } from 'lucide-react'

import { SubSection } from '../../views/settings/sub-section'

import { SECTION_HINTS } from './pages'
import { MoreOptions } from './MoreOptions'

import type { SettingsPageDef } from './pages'
import type { SettingsNavItem } from '../../views/settings/settingsNav'
import type { ReactNode } from 'react'

function SectionLinks({
  items,
  onSelect,
}: {
  items: SettingsNavItem[]
  onSelect: (section: string) => void
}) {
  return (
    <ul className="divide-y divide-line-control/60 overflow-hidden rounded-xl border border-line-control/60 bg-surface/40">
      {items.map(({ key, label, icon: Icon }) => (
        <li key={key}>
          <button
            type="button"
            onClick={() => onSelect(key)}
            className="flex w-full items-center gap-3 px-4 py-3 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
          >
            <Icon aria-hidden className="size-4 shrink-0 text-action-primary" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-main">{label}</span>
              {SECTION_HINTS[key] && (
                <span className="mt-0.5 block text-[12px] text-tertiary">{SECTION_HINTS[key]}</span>
              )}
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary rtl:rotate-180" />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** A page of Settings: the sections that open from it, then its own options. */
export function SettingsHub({
  page,
  items,
  onSelect,
  children,
}: {
  /** None while a section of a page is open: only that section shows. */
  page: SettingsPageDef | undefined
  /** The sections of this page that this server and computer offer. */
  items: SettingsNavItem[]
  onSelect: (section: string) => void
  children: ReactNode
}) {
  if (!page?.rows) return <>{children}</>
  const rows = items.filter(({ key }) => page.rows?.includes(key))
  const more = items.filter(({ key }) => page.more?.includes(key))

  return (
    <div className="space-y-8">
      <h1 className="text-[20px] font-semibold text-main">{page.title}</h1>
      {rows.length > 0 && <SectionLinks items={rows} onSelect={onSelect} />}
      <SubSection value>{children}</SubSection>
      {more.length > 0 && (
        <MoreOptions>
          <SectionLinks items={more} onSelect={onSelect} />
        </MoreOptions>
      )}
    </div>
  )
}
