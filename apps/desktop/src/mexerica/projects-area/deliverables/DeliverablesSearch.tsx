import { Search, X } from 'lucide-react'
import { useRef } from 'react'

import { IconButton } from '../../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

export function DeliverablesSearch({
  search,
  change,
}: {
  search: string
  change: (value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const label = t('Search by title or author')

  return (
    <InputGroup
      render={<label />}
      className="flex h-8 min-w-0 items-center gap-2 rounded-md border border-main bg-surface pe-1 ps-2.5 text-tertiary"
    >
      <Search aria-hidden className="size-3.5 shrink-0" />
      <InputGroupInput
        ref={input}
        type="search"
        className="h-full text-[12.5px] text-main placeholder:text-tertiary [&::-webkit-search-cancel-button]:hidden"
        value={search}
        placeholder={label}
        aria-label={label}
        onChange={(event) => change(event.target.value)}
      />
      {search && (
        <IconButton
          size="sm"
          icon={<X />}
          label={t('Clear search')}
          onClick={() => {
            change('')
            input.current?.focus()
          }}
        />
      )}
    </InputGroup>
  )
}
