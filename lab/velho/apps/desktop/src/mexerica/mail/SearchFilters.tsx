// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { SlidersHorizontal } from 'lucide-react'
import { useRef } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import type { RefObject } from 'react'

/** The way of writing a day that every provider reads. */
function day(daysAgo: number) {
  const date = new Date()

  date.setDate(date.getDate() - daysAgo)

  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('/')
}

const FILTERS: { label: () => string; filter: () => string }[] = [
  { label: () => t('Sender|email'), filter: () => 'from:' },
  { label: () => t('Person in Cc'), filter: () => 'cc:' },
  { label: () => t('Read emails'), filter: () => 'is:read ' },
  { label: () => t('Unread emails'), filter: () => 'is:unread ' },
  { label: () => t('Last 7 days'), filter: () => 'newer_than:7d ' },
  { label: () => t('From a date on'), filter: () => `after:${day(30)}` },
  { label: () => t('Before a date'), filter: () => `before:${day(0)}` },
]

/** Writes a filter in the search field, where the person completes it. */
export function SearchFilters({
  field,
  onPick,
}: {
  field: RefObject<HTMLInputElement | null>
  onPick: (filter: string) => void
}) {
  const picked = useRef(false)

  return (
    <Menu
      onOpenChange={(open) => {
        if (open) picked.current = false
      }}
      onOpenChangeComplete={(open) => {
        if (!open && picked.current) field.current?.focus()
      }}
    >
      <MenuTrigger
        render={<IconButton size="sm" label={t('Search filters')} icon={<SlidersHorizontal />} />}
      />
      <MenuContent align="end" finalFocus={() => !picked.current}>
        {FILTERS.map(({ label, filter }) => (
          <MenuItem
            key={filter()}
            onClick={() => {
              picked.current = true
              onPick(filter())
            }}
          >
            {label()}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}
