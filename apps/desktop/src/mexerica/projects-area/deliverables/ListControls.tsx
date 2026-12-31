// The search, filters and order of the deliverables list (MEP-1296, MEP-2639).
import { ListTodo, Search, X } from 'lucide-react'
import { useRef } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { kindOptions, statusOptions } from './labels'

import type { DeliverableOrder } from './listView'

export function ListControls({
  search,
  onSearch,
  kind,
  onKind,
  status,
  onStatus,
  order,
  onOrder,
  toFix,
  onlyToFix,
  onOnlyToFix,
}: {
  search: string
  onSearch: (value: string) => void
  kind: string
  onKind: (value: string) => void
  status: string
  onStatus: (value: string) => void
  order: DeliverableOrder
  onOrder: (value: DeliverableOrder) => void
  /** How many deliverables still have something to fix. */
  toFix: number
  onlyToFix: boolean
  onOnlyToFix: (on: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)

  return (
    <>
      <InputGroup
        render={<label />}
        className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md border border-main bg-surface pe-1 ps-2.5 text-tertiary sm:w-[240px]"
      >
        <Search aria-hidden className="size-3.5 shrink-0" />
        <InputGroupInput
          ref={input}
          type="search"
          className="h-full text-[12.5px] text-main placeholder:text-tertiary [&::-webkit-search-cancel-button]:hidden"
          value={search}
          placeholder={t('Search title or folder')}
          aria-label={t('Search title or folder')}
          onChange={(event) => onSearch(event.target.value)}
        />
        {search && (
          <IconButton
            size="sm"
            icon={<X />}
            label={t('Clear search')}
            onClick={() => {
              onSearch('')
              input.current?.focus()
            }}
          />
        )}
      </InputGroup>
      <AppSelect
        size="sm"
        className="w-[150px]"
        value={kind}
        ariaLabel={t('Type')}
        options={[{ value: '', label: t('All types') }, ...kindOptions()]}
        onValueChange={onKind}
      />
      <AppSelect
        size="sm"
        className="w-[150px]"
        value={status}
        ariaLabel={t('Status|deliverable')}
        options={[{ value: '', label: t('All statuses|deliverable') }, ...statusOptions()]}
        onValueChange={onStatus}
      />
      <AppSelect
        size="sm"
        className="w-[150px]"
        value={order}
        ariaLabel={t('Sort')}
        options={[
          { value: 'folder', label: t('By folder') },
          { value: 'recent', label: t('Last change') },
        ]}
        onValueChange={(value) => onOrder(value as DeliverableOrder)}
      />
      {(toFix > 0 || onlyToFix) && (
        <Button
          size="sm"
          variant={onlyToFix ? 'secondary' : 'ghost'}
          aria-pressed={onlyToFix}
          onClick={() => onOnlyToFix(!onlyToFix)}
        >
          <ListTodo className="size-3.5" aria-hidden />
          {t('To fix: {count}', { count: String(toFix) })}
        </Button>
      )}
    </>
  )
}
