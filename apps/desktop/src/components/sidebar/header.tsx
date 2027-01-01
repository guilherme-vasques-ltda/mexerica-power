// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { waitingAccounts } from '../../app/accounts'
import { openUpdates } from '../../mexerica/desktop-updates/open'
import { ProfileMenuItems } from '../../mexerica/shell/ProfileMenuItems'
import { Avatar } from '../Avatar'
import { SidebarSearchButton } from '../session-search/SidebarSearchButton'
import { SkeletonReveal } from '../SkeletonReveal'
import { Menu, MenuContent, MenuSeparator, MenuTrigger } from '../ui/menu'

import { SidebarHistoryButtons } from './history-buttons'
import { SidebarToggleButton } from './nav-stack'
import { TeamSwitcherMenu } from './team-switcher-menu'
import type { TeamSwitcherActions } from './team-switcher-menu'

import type { ChatLookup, HistoryTimeline } from './historyRows'
import type { AccountSummary, UserInfo } from '../../types'
import type { BreadcrumbSegment } from '../Toolbar'
import type { ReactNode } from 'react'

/**
 * The 44px strip at the top of the sidebar: the collapse toggle on the leading
 * edge, history buttons on the trailing one. Doubles as the window titlebar.
 */
export function SidebarHeaderBar({
  onToggleCollapse,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  history,
  chatOf,
  onSearch,
}: {
  onToggleCollapse?: () => void
  canGoBack: boolean
  canGoForward: boolean
  onBack?: () => void
  onForward?: () => void
  history?: HistoryTimeline
  chatOf?: ChatLookup
  /** Opens ⌘K. */
  onSearch?: () => void
}) {
  return (
    <div className="titlebar-drag desk-titlebar-row flex-shrink-0 flex items-center justify-between px-3.5">
      {/* On macOS the leading padding clears the traffic lights; elsewhere
        (Windows/Linux) there are none, so the toggle sits flush left. */}
      <div className="titlebar-no-drag flex items-center titlebar-lead-pad">
        {onToggleCollapse && <SidebarToggleButton collapsed={false} onClick={onToggleCollapse} />}
        {onSearch && <SidebarSearchButton onSearch={onSearch} />}
      </div>
      <div>
        <SidebarHistoryButtons
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onBack={onBack}
          onForward={onForward}
          history={history}
          chatOf={chatOf}
        />
      </div>
    </div>
  )
}

/** Placeholder shown while the team segment is still loading; SkeletonReveal pulses it. */
function SidebarTeamSwitcherSkeleton({ compact = false }: { compact?: boolean }) {
  if (compact)
    return (
      <div className="h-8 flex items-center gap-2 px-2">
        <div className="h-5 w-5 flex-shrink-0 rounded-md bg-surface-muted" />
        <div className="h-3.5 w-28 rounded bg-surface-muted" />
      </div>
    )

  return (
    <div className="px-2.5 pb-1.5">
      <div className="h-9 flex items-center gap-2.5 px-2">
        <div className="h-5 w-5 flex-shrink-0 rounded-md bg-surface-muted" />
        <div className="h-3.5 w-28 rounded bg-surface-muted" />
      </div>
    </div>
  )
}

/** The team switcher, revealed from its skeleton once the team segment loads. */
export function SidebarTeamSwitcher({
  teamSegment,
  loading,
  compact = false,
  ...actions
}: TeamSwitcherActions & {
  teamSegment?: BreadcrumbSegment
  loading: boolean
  /** The top bar's compact trigger (see `TeamSwitcherMenu`). */
  compact?: boolean
}) {
  if (!teamSegment && !loading) return null

  return (
    <SkeletonReveal
      ready={Boolean(teamSegment)}
      skeleton={<SidebarTeamSwitcherSkeleton compact={compact} />}
    >
      {teamSegment && <TeamSwitcherMenu teamSegment={teamSegment} compact={compact} {...actions} />}
    </SkeletonReveal>
  )
}

export function SidebarUserEntry({
  user,
  onOpenUserSettings,
  onLogout,
  compact = false,
  usage,
  teams,
  extra,
}: {
  /** Mexerica: rows of this menu that left a button. */
  extra?: ReactNode
  compact?: boolean
  user: UserInfo
  onOpenUserSettings?: () => void
  onLogout: () => void
  /** Mexerica: the pages under Usage in this menu. */
  usage?: ReactNode
  /** Mexerica: the person's teams, to switch between. */
  teams?: BreadcrumbSegment
}) {
  const name = user.name || user.username || user.email
  const [waiting, setWaiting] = useState<AccountSummary[]>([])
  const trigger = useRef<HTMLButtonElement>(null)
  const updatesRequested = useRef(false)

  return (
    <Menu
      onOpenChangeComplete={(open) => {
        if (open || !updatesRequested.current) return
        updatesRequested.current = false
        trigger.current?.focus({ preventScroll: true })
        openUpdates()
      }}
      onOpenChange={(open) => {
        if (!open) return
        teams?.onExpand?.()
        api
          .authListAccounts()
          .then((accounts) => setWaiting(waitingAccounts(accounts)))
          .catch(() => {})
      }}
    >
      <MenuTrigger
        ref={trigger}
        aria-label={name}
        title={compact ? name : undefined}
        className={clsx(
          'titlebar-no-drag flex items-center text-main outline-none transition-colors hover:bg-[var(--sidebar-overlay-hover)] focus-visible:bg-[var(--sidebar-overlay-focus)] data-[popup-open]:bg-[var(--sidebar-overlay-active)]',
          compact
            ? 'size-8 shrink-0 justify-center rounded-full'
            : 'min-w-0 flex-1 h-9 gap-2.5 px-2 rounded-lg text-[13.5px]',
        )}
      >
        <Avatar
          src={user.avatarURL}
          name={name}
          size={compact ? 28 : 22}
          className="rounded-full !shadow-none flex-shrink-0"
        />
        {!compact && <span className="truncate font-medium">{name}</span>}
      </MenuTrigger>
      <MenuContent side="top" align="start" sideOffset={8} className="w-[260px] !rounded-xl !p-1.5">
        <div className="flex items-center gap-2.5 px-2 pb-2.5 pt-1.5">
          <Avatar
            src={user.avatarURL}
            name={name}
            size={28}
            className="rounded-full !shadow-none flex-shrink-0"
          />
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-medium text-main">{name}</div>
            {user.email && <div className="truncate text-[12px] text-tertiary">{user.email}</div>}
          </div>
        </div>
        <MenuSeparator />
        <ProfileMenuItems
          extra={extra}
          usage={usage}
          teams={teams?.options}
          waiting={waiting}
          onOpenSettings={onOpenUserSettings}
          onOpenUpdates={() => {
            updatesRequested.current = true
          }}
          onLogout={onLogout}
        />
      </MenuContent>
    </Menu>
  )
}
