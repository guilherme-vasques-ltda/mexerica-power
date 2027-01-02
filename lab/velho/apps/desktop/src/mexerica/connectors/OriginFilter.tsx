import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../../components/ui/menu'
import { t } from '../../i18n'

import type { CardSort } from '../composio/browse-card'
import type { CardOrigin } from '../composio/card-source'

const labelOf = (origin: CardOrigin) =>
  origin === 'all' ? t('All') : origin === 'native' ? t('Mexerica Native') : t('Mexerica Plugins')

/** The quiet button beside the search that keeps one origin in the grid; a dot says it is on. */
export function OriginFilter({
  value,
  onChange,
  sort,
  onSort,
}: {
  sort: CardSort
  onSort: (sort: CardSort) => void
  value: CardOrigin
  onChange: (origin: CardOrigin) => void
}) {
  const [open, setOpen] = useState(false)
  const active = value !== 'all' || sort !== 'default'
  const sorts = { default: t('Default'), name: t('Name (A–Z)'), connected: t('Connected first') }

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        aria-label={`${t('Filter by origin')}: ${labelOf(value)} · ${t('Sort')}: ${sorts[sort]}`}
        className="relative flex h-8 w-8 flex-none items-center justify-center rounded-lg text-secondary transition-colors hover:bg-state-hover hover:text-main focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus data-[popup-open]:bg-state-hover"
      >
        <SlidersHorizontal aria-hidden className="h-4 w-4" strokeWidth={2} />
        {active && (
          <span
            aria-hidden
            data-filtered
            className="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-action-primary"
          />
        )}
      </MenuTrigger>
      <MenuContent align="end">
        <MenuGroup>
          <MenuGroupLabel>{t('Filter by origin')}</MenuGroupLabel>
          <MenuRadioGroup
            value={value}
            onValueChange={(next) => {
              onChange(next as CardOrigin)
              setOpen(false)
            }}
          >
            {(['all', 'native', 'plugins'] as const).map((origin) => (
              <MenuRadioItem key={origin} value={origin}>
                {labelOf(origin)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>{t('Sort')}</MenuGroupLabel>
          <MenuRadioGroup
            value={sort}
            onValueChange={(next) => {
              onSort(next as CardSort)
              setOpen(false)
            }}
          >
            {Object.entries(sorts).map(([key, label]) => (
              <MenuRadioItem key={key} value={key}>
                {label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        {active && (
          <>
            <MenuSeparator />
            <MenuItem
              onClick={() => {
                onChange('all')
                onSort('default')
              }}
            >
              {t('Clear filter')}
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
