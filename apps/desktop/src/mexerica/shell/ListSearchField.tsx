// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button as BaseButton } from '@base-ui/react/button'
import { Search } from 'lucide-react'

import { noteSearchSource } from '../../components/session-search/searchSource'
import { Kbd } from '../../components/ui/kbd'
import { t } from '../../i18n'

/**
 * The search field at the top of the list card: a button dressed as a field
 * that opens the ⌘K search, as the top bar's search button did. Same name, same
 * handler, and the same `data-search-trigger` so the dialog hands focus back alike.
 */
export function ListSearchField({ onSearch }: { onSearch: () => void }) {
  const open = () => {
    noteSearchSource('button')
    onSearch()
  }

  return (
    <BaseButton
      type="button"
      // Base UI's button renders a native button: Enter and Space click it, as they did the top bar's button.
      onClick={open}
      aria-label={t('Search')}
      data-search-trigger
      className="titlebar-no-drag flex h-8 w-full items-center gap-2 rounded-lg border border-line-control bg-surface-sheet px-2.5 text-left text-[13px] text-tertiary transition-colors hover:bg-surface-sunken hover:text-secondary"
    >
      <Search className="h-[15px] w-[15px] flex-shrink-0" strokeWidth={1.5} />
      <span className="min-w-0 flex-1 truncate">{t('Search')}</span>
      <Kbd combo="mod+k" />
    </BaseButton>
  )
}
