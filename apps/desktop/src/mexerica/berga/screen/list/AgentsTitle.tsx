import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'

import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../../../../components/ui/menu'
import { StatusDot } from '../../../../components/ui/status-dot'
import { t } from '../../../../i18n'

import type { ConversationLifecycleFilter } from '../../../conversation-lifecycle/contract'
import type { ReactNode } from 'react'

const FILTERS: Record<ConversationLifecycleFilter, () => string> = {
  active: () => t('Active|filter'),
  snoozed: () => t('Snoozed|filter'),
  settled: () => t('Done|filter'),
}

/** "Agents", with the one menu that filters them and the "+" that adds to them. */
export function AgentsTitle({
  filter,
  onFilter,
  unreadOnly,
  onUnreadOnly,
  onOpenArchive,
  add,
  collapsed,
  onToggle,
  news,
}: {
  /** Absent where the server has no lifecycle to filter by. */
  filter?: ConversationLifecycleFilter
  onFilter?: (filter: ConversationLifecycleFilter) => void
  unreadOnly: boolean
  /** Absent outside the active conversations, which alone have unread ones. */
  onUnreadOnly?: (unreadOnly: boolean) => void
  onOpenArchive?: () => void
  add: ReactNode
  collapsed: boolean
  onToggle: () => void
  /** Folded, it hides something to read. */
  news: boolean
}) {
  const Chevron = collapsed ? ChevronRight : ChevronDown
  const choice = unreadOnly ? t('Unread') : filter ? FILTERS[filter]() : t('All|readFilter')

  return (
    <div className="flex h-8 shrink-0 items-center gap-1">
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={onToggle}
        className="group/title flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 py-1 text-start outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <span className="truncate text-[14px] font-bold text-main">{t('Agents')}</span>
        <Chevron
          aria-hidden
          className={clsx(
            'size-3 shrink-0 text-tertiary',
            collapsed
              ? 'rtl:-scale-x-100'
              : 'opacity-0 group-hover/title:opacity-100 group-focus-visible/title:opacity-100',
          )}
        />
        {news && <StatusDot tone="unread" label={t('Unread reply')} />}
      </button>
      <Menu>
        <MenuTrigger
          aria-label={`${t('Status')}: ${choice}`}
          className="flex h-7 shrink-0 items-center gap-1 rounded-lg px-1.5 text-[12.5px] text-secondary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          {choice}
          <ChevronDown aria-hidden className="size-3" />
        </MenuTrigger>
        <MenuContent align="end">
          {filter && onFilter && (
            <MenuRadioGroup value={filter} onValueChange={onFilter}>
              {(Object.keys(FILTERS) as ConversationLifecycleFilter[]).map((option) => (
                <MenuRadioItem key={option} value={option} closeOnClick>
                  {FILTERS[option]()}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          )}
          {filter && onUnreadOnly && <MenuSeparator />}
          {onUnreadOnly && (
            <MenuCheckboxItem checked={unreadOnly} onCheckedChange={onUnreadOnly}>
              {t('Unread only')}
            </MenuCheckboxItem>
          )}
          {onOpenArchive && (
            <>
              <MenuSeparator />
              {/* The empty mark keeps its text under the ones above. */}
              <MenuItem icon={<span />} onClick={onOpenArchive}>
                {t('Archived')}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      {add}
    </div>
  )
}
