import clsx from 'clsx'
import { Search, X } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'

import { sky } from './copy.ts'
import { SECTIONS } from './settings-sections.ts'

import type { SectionId } from './settings-sections.ts'

/** The sections of Skyberga's settings, and a field to look for a setting in all of them. */
export function SettingsNav({
  sections,
  at,
  typed,
  onType,
  onPick,
}: {
  sections: readonly SectionId[]
  /** None while the page shows what was found. */
  at: SectionId | null
  typed: string
  onType: (typed: string) => void
  onPick: (section: SectionId) => void
}) {
  return (
    <nav aria-label={sky('Skyberga')} className="@[600px]:w-[192px] @[600px]:shrink-0">
      <label className="relative block">
        <span className="sr-only">{sky('Search settings')}</span>
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-tertiary"
        />
        <input
          type="text"
          role="searchbox"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          placeholder={sky('Search settings')}
          onChange={(event) => onType(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !typed) return
            // Esc also leaves the settings of the app.
            event.stopPropagation()
            onType('')
          }}
          className={clsx(fieldClass, 'h-8 ps-8 text-[13px]', typed && 'pe-8')}
        />
        {typed && (
          <IconButton
            label={sky('Clear search')}
            icon={<X />}
            size="sm"
            className="absolute end-1 top-1/2 -translate-y-1/2"
            onClick={() => onType('')}
          />
        )}
      </label>
      <ul className="m-0 mt-3 flex list-none flex-wrap gap-1 p-0 @[600px]:flex-col">
        {sections.map((id) => {
          const { icon: Icon, name } = SECTIONS[id]

          return (
            <li key={id}>
              <button
                type="button"
                aria-current={id === at ? 'page' : undefined}
                onClick={() => onPick(id)}
                className={clsx(
                  'flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[13px] outline-none',
                  'focus-visible:ring-1 focus-visible:ring-line-focus',
                  id === at
                    ? 'bg-state-selected font-semibold text-main'
                    : 'text-secondary hover:bg-state-hover hover:text-main',
                )}
              >
                <Icon
                  aria-hidden
                  className={clsx('size-4 shrink-0', id === at && 'text-action-primary')}
                />
                {sky(name)}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
