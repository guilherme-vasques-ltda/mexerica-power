import { Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { filterShortcutGroups } from './shortcut-search'

import type { ShortcutGroup } from '../../lib/shortcutsCatalog'
import type { ReactNode } from 'react'

function countText(count: number): string {
  if (count === 0) return t('No shortcuts match this search.')

  return count === 1 ? t('1 shortcut') : t('{n} shortcuts', { n: count.toLocaleString() })
}

/** Searches the shortcuts sheet by action or keys; the sheet draws the groups that match. */
export function ShortcutSearch({
  groups,
  children,
}: {
  groups: ShortcutGroup[]
  children: (visible: ShortcutGroup[]) => ReactNode
}) {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const visible = filterShortcutGroups(groups, query)
  const count = visible.reduce((sum, group) => sum + group.entries.length, 0)
  const searching = query.trim() !== ''

  useEffect(() => {
    if (!searching) return
    const timer = setTimeout(() => announce(countText(count)), 400)

    return () => clearTimeout(timer)
  }, [count, query, searching])

  function clear() {
    setQuery('')
    input.current?.focus()
  }

  return (
    <>
      <div className="px-5 pt-3">
        <InputGroup
          render={<label />}
          className="flex h-8 items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2.5 text-tertiary"
        >
          <Search className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
          <InputGroupInput
            ref={input}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.preventDefault()
                setQuery('')
              }
            }}
            placeholder={t('Search by action or key')}
            aria-label={t('Search shortcuts')}
            className="h-full text-[12.5px] text-main placeholder:text-tertiary [&::-webkit-search-cancel-button]:hidden"
          />
          {searching && (
            <IconButton size="sm" icon={<X />} label={t('Clear search')} onClick={clear} />
          )}
        </InputGroup>
      </div>
      {count === 0 ? (
        <div className="flex items-center gap-2 px-5 py-4 text-[12.5px] text-secondary">
          <span>{countText(0)}</span>
          <Button variant="ghost" size="xs" onClick={clear}>
            {t('Clear search')}
          </Button>
        </div>
      ) : (
        children(visible)
      )}
    </>
  )
}
