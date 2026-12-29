import clsx from 'clsx'
import { Plus as PlusIcon } from 'lucide-react'
import { useMemo, useState } from 'react'

import { PageHeader } from '../../components/PageHeader'
import { SearchBox } from '../../components/Toolbar'
import { Button } from '../../components/ui/button'
import { UiIcon } from '../../components/ui/ui-icon'
import { ToolbarSlotsContext } from '../../hooks/useToolbarControls'
import { ToolbarPrimaryActionContext } from '../../hooks/useToolbarPrimaryAction'
import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { TeamSkillsView } from '../TeamSkillsView'

import type { ToolbarPrimaryAction } from '../../hooks/useToolbarPrimaryAction'
import type { ReactNode } from 'react'

type OpenAgentChat = (prompt: string, options?: { send?: boolean }) => void

type PageProps = {
  teamId: string | undefined
  currentUserId: string
  onOpenAgentChat?: OpenAgentChat
}

// The page views read whether their tab is in front; inside Settings it always is.
const SETTINGS_TAB = { tabId: 'settings', refreshKey: 0, pollTick: 0, isActive: true }
const noop = () => {}

/**
 * A workspace team page hosted in Settings: the header, and the one controls
 * row the page portals its filters and actions into — the same slots and
 * primary action the workspace toolbar offers it, so the page itself is reused
 * unchanged.
 */
export function SettingsPageFrame({
  title,
  subtitle,
  searchable = true,
  filter,
  onFilterChange,
  count,
  searchLabel,
  searchPlaceholder,
  navigation,
  wrapControls = false,
  children,
}: {
  title: string
  subtitle?: string
  /** Hide the search where there is nothing to filter, such as a form. */
  searchable?: boolean
  filter: string
  onFilterChange: (filter: string) => void
  /** Left out where it would count something the page does not show as a list. */
  count?: number
  /** What the search searches, when that is not plain from the page. */
  searchLabel?: string
  searchPlaceholder?: string
  navigation?: ReactNode
  wrapControls?: boolean
  children: ReactNode
}) {
  const [left, setLeft] = useState<HTMLElement | null>(null)
  const [right, setRight] = useState<HTMLElement | null>(null)
  const [primaryAction, setPrimaryAction] = useState<ToolbarPrimaryAction | null>(null)
  const slots = useMemo(() => ({ left, right, setOccupied: noop }), [left, right])

  return (
    <div
      className={clsx('flex h-full min-h-0 flex-1 flex-col bg-main', wrapControls && '@container')}
    >
      <PageHeader title={title} subtitle={subtitle} />
      {navigation}
      {/* Shown only while something is in it: a form has no search and no controls. */}
      <div
        className={clsx(
          'hidden flex-shrink-0 items-center gap-2 border-b border-line-control/60 px-6 has-[>:not(:empty)]:flex',
          wrapControls
            ? 'min-h-[42px] flex-wrap py-1 @[850px]:h-[42px] @[850px]:flex-nowrap @[850px]:py-0'
            : 'h-[42px]',
        )}
      >
        {searchable && (
          <SearchBox
            filter={filter}
            onFilterChange={onFilterChange}
            count={count}
            label={searchLabel}
            placeholder={searchPlaceholder}
          />
        )}
        <div ref={setLeft} className="flex min-w-0 items-center gap-1 empty:hidden" />
        <div className="flex-1" />
        <div
          ref={setRight}
          className={clsx(
            'flex items-center gap-2 empty:hidden',
            wrapControls && 'min-w-0 flex-wrap @[850px]:min-w-[auto] @[850px]:flex-nowrap',
          )}
        />
        {primaryAction && (
          <Button
            size="sm"
            type="button"
            disabled={primaryAction.disabled}
            onClick={primaryAction.onClick}
          >
            <UiIcon size={16} icon={PlusIcon} className="h-4 w-4" />
            {primaryAction.label}
          </Button>
        )}
      </div>
      <WorkspaceTabContext.Provider value={SETTINGS_TAB}>
        <ToolbarPrimaryActionContext.Provider value={setPrimaryAction}>
          <ToolbarSlotsContext.Provider value={slots}>
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
          </ToolbarSlotsContext.Provider>
        </ToolbarPrimaryActionContext.Provider>
      </WorkspaceTabContext.Provider>
    </div>
  )
}

export function NoTeam() {
  return (
    <div className="max-w-[640px] mx-auto py-10 px-8 text-[13px] text-tertiary">
      {t('No team selected.')}
    </div>
  )
}

export function SkillsSection({
  teamId,
  currentUserId,
  onOpenAgentChat,
  initialFilter = '',
}: PageProps & { initialFilter?: string }) {
  const [filter, setFilter] = useState(initialFilter)
  const [count, setCount] = useState(0)
  const [approvalOpen, setApprovalOpen] = useState(false)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Skills')}
      wrapControls
      searchable={!approvalOpen}
      filter={filter}
      onFilterChange={setFilter}
      count={approvalOpen ? undefined : count}
    >
      <TeamSkillsView
        teamId={teamId}
        currentUserId={currentUserId}
        filter={filter}
        onCount={setCount}
        onOpenAgentChat={onOpenAgentChat}
        onApprovalOpenChange={setApprovalOpen}
      />
    </SettingsPageFrame>
  )
}
