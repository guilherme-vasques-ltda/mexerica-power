import { ListFilter as FilterIcon, Search, SlidersHorizontal, X } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, inputGroupControlClass } from '../../components/ui/input-group'
import { Kbd } from '../../components/ui/kbd'
import { t } from '../../i18n'

import { chipFieldName } from './choices'

import type { Chip, Tab } from './model'
import type { RefObject } from 'react'

const tabs = (): [Tab, string][] => [
  ['all', t('All|issues')],
  ['active', t('Active|issues')],
  ['backlog', t('Backlog')],
  ['mine', t('My issues')],
]

export function Toolbar({
  tab,
  chips,
  q,
  searchRef,
  onTab,
  onSearch,
  onRemove,
  onClear,
  onFilter,
  onDisplay,
}: {
  tab: Tab
  chips: Chip[]
  q: string
  searchRef: RefObject<HTMLInputElement | null>
  onTab: (tab: Tab) => void
  onSearch: (q: string) => void
  onRemove: (chip: Chip) => void
  onClear: () => void
  onFilter: (anchor: Element) => void
  onDisplay: (anchor: Element) => void
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-[var(--issues-edge,0.875rem)] py-2">
      <div role="group" aria-label={t('Views')} className="flex gap-1">
        {tabs().map(([key, name]) => (
          <Button
            key={key}
            variant="ghost"
            size="sm"
            aria-pressed={tab === key}
            onClick={() => onTab(key)}
            className="font-normal aria-pressed:bg-surface-sunken aria-pressed:font-semibold aria-pressed:text-primary"
          >
            {name}
          </Button>
        ))}
      </div>
      {chips.map((chip) => (
        <span
          key={`${chip.field}:${chip.name}`}
          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-surface-sunken ps-2.5 text-[12.5px] text-main"
        >
          {chipFieldName(chip.field)}: <b className="font-semibold">{chip.name}</b>
          <IconButton
            size="sm"
            label={t('Remove filter')}
            icon={<X aria-hidden />}
            onClick={() => onRemove(chip)}
          />
        </span>
      ))}
      <Button
        variant="ghost"
        size="sm"
        data-shortcut="filter"
        aria-haspopup="listbox"
        onClick={(event) => onFilter(event.currentTarget)}
        className="gap-1.5 font-normal"
      >
        <FilterIcon className="h-4 w-4" aria-hidden />
        {t('Filter')}
      </Button>
      {chips.length > 0 && (
        <Button variant="ghost" size="sm" onClick={onClear} className="font-normal">
          {t('Clear')}
        </Button>
      )}
      <span className="flex-1" />
      <InputGroup className="flex h-8 min-w-[132px] max-w-[190px] flex-[1000] items-center gap-1.5 rounded-md bg-surface-sunken px-2">
        <Search className="h-3.5 w-3.5 shrink-0 text-tertiary" aria-hidden />
        <input
          ref={searchRef}
          type="search"
          value={q}
          maxLength={200}
          aria-label={t('Search issues')}
          placeholder={t('Search')}
          onChange={(event) => onSearch(event.target.value)}
          className={`min-w-0 flex-1 text-[13px] placeholder:text-tertiary ${inputGroupControlClass}`}
        />
        <Kbd combo="/" />
      </InputGroup>
      <Button
        variant="ghost"
        size="sm"
        aria-haspopup="listbox"
        onClick={(event) => onDisplay(event.currentTarget)}
        className="gap-1.5 font-normal"
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
        {t('Display')}
      </Button>
    </div>
  )
}
