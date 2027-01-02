// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Users } from 'lucide-react'
import { useContext, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

import { SidebarTeamSwitcher } from '../../components/sidebar/header'
import { SidebarHistoryButtons } from '../../components/sidebar/history-buttons'
import { SidebarToggleButton } from '../../components/sidebar/nav-stack'
import { Button } from '../../components/ui/button'
import { ThemeContext } from '../../hooks/useTheme'
import { t } from '../../i18n'
import { BRAND_NAME } from '../brand'
import { BRAND_SYMBOL, brandLogo } from '../brandAssets'
import { LocalDiagnosticsIndicator } from '../computers/LocalPressureNotice'
import { ComputerUseControl } from '../computer-use/ComputerUseControl'
import { PanelErrorBoundary } from '../error-recovery/PanelErrorBoundary'
import { TeamNoticeBar } from '../team-notice/TeamNoticeBar'
import { RestartUpdateNotice } from '../desktop-updates/RestartUpdateNotice'

import { appIsRtl } from './inline-direction'
import { TopBarSlotContext } from './topBarSlot'

import type { SidebarSlot } from '../../app/workspace/sidebarSlot'
import type { ChatLookup, HistoryTimeline } from '../../components/sidebar/historyRows'
import type { TeamSwitcherActions } from '../../components/sidebar/team-switcher-menu'
import type { BreadcrumbSegment } from '../../components/Toolbar'
import type { ReactNode, RefObject } from 'react'

export type TopBarProps = TeamSwitcherActions & {
  teamSegment?: BreadcrumbSegment
  /** Whose notice shows under the bar. */
  teamId?: string
  bergaActions?: ReactNode
  /** The team segment is still on its way: a skeleton stands in for the switcher. */
  teamLoading?: boolean
  /** With no team and nothing loading, offer "Create or join team" (the no-team shell). */
  showCreateTeam?: boolean
  collapsed?: boolean
  onToggleCollapse?: () => void
  canGoBack?: boolean
  canGoForward?: boolean
  onBack?: () => void
  onForward?: () => void
  history?: HistoryTimeline
  chatOf?: ChatLookup
  /** Forces the fruit-only logo (true) or the full one (false); measured when left out. */
  compactLogo?: boolean
}

/** The flat logo is 376.47 × 97.15 (its viewBox), drawn 28px tall. */
const LOGO_HEIGHT = 28
const LOGO_WIDTH = (LOGO_HEIGHT * 376.47) / 97.15
/** The least room left between the centred logo and the controls on its left. */
const LOGO_CLEARANCE = 16

/** Whether the centred full logo would come closer than the clearance to the leading controls. */
function useCompactLogo(
  bar: RefObject<HTMLDivElement | null>,
  lead: RefObject<HTMLDivElement | null>,
  forced: boolean | undefined,
) {
  const [measured, setMeasured] = useState(false)

  useLayoutEffect(() => {
    const barElement = bar.current
    const leadElement = lead.current

    if (forced !== undefined || !barElement || !leadElement) return
    const measure = () => {
      const box = barElement.getBoundingClientRect()

      // Not laid out (hidden, or no layout engine): keep what we had.
      if (box.width === 0) return
      const leadBox = leadElement.getBoundingClientRect()
      // The lead controls sit on the inline-start side: the left, or the right in RTL.
      const leadEnd = appIsRtl ? box.right - leadBox.left : leadBox.right - box.left

      setMeasured(box.width / 2 - LOGO_WIDTH / 2 - leadEnd < LOGO_CLEARANCE)
    }

    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)

    observer.observe(barElement)
    observer.observe(leadElement)

    return () => observer.disconnect()
  }, [bar, lead, forced])

  return forced ?? measured
}

/**
 * The bar across the whole window, above the sidebar and the panes: the team
 * switcher, the sidebar toggle and history on the leading edge, the logo in the
 * middle of the window, and the brand line under it. It is the window's title
 * bar: the strip drags the window, its controls do not.
 */
export function TopBar({
  teamSegment,
  teamId,
  teamLoading = false,
  showCreateTeam = false,
  collapsed = false,
  onToggleCollapse,
  canGoBack = false,
  canGoForward = false,
  onBack,
  onForward,
  history,
  chatOf,
  compactLogo,
  bergaActions,
  ...teamActions
}: TopBarProps) {
  const bar = useRef<HTMLDivElement>(null)
  const lead = useRef<HTMLDivElement>(null)
  const compact = useCompactLogo(bar, lead, compactLogo)
  const theme = useContext(ThemeContext)?.resolved ?? 'dark'
  const hasTeam = Boolean(teamSegment) || teamLoading

  return (
    // The bar paints the canvas itself, opaque in both themes, so it neither shows
    // the window's vibrancy (macOS) nor the sheet colour behind it (Linux).
    <header className="flex-shrink-0 bg-surface-canvas" data-mexerica-top-bar="">
      {/* One sheet inset above a 44px row, like the old sidebar header: the
        macOS traffic lights and the Windows/Linux caption buttons are placed
        on that row's centre line (electron/main/zoom.ts, window-titlebar.ts). */}
      {/* The trailing padding keeps clear of the Windows/Linux caption buttons,
        which the OS draws over this bar's right end (0 on macOS). */}
      <div
        ref={bar}
        className="titlebar-drag desk-titlebar-row relative flex items-center pl-3.5 pr-[calc(var(--caption-reserve)+0.875rem)]"
      >
        <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[var(--sheet-inset)] flex items-center justify-center">
          <img
            src={compact ? BRAND_SYMBOL : brandLogo(theme)}
            alt={BRAND_NAME}
            draggable={false}
            className="block h-7 select-none"
          />
        </div>
        {/* On macOS the leading padding clears the traffic lights; elsewhere
          there are none, so the controls sit flush left. */}
        <div
          ref={lead}
          className="titlebar-no-drag titlebar-lead-pad relative z-10 flex min-w-0 items-center gap-1"
        >
          {hasTeam ? (
            <SidebarTeamSwitcher
              compact
              teamSegment={
                teamSegment && { ...teamSegment, icon: teamSegment.barIcon ?? teamSegment.icon }
              }
              loading={teamLoading}
              onOpenSettings={teamActions.onOpenSettings}
              onCreateTeam={teamActions.onCreateTeam}
              onLogout={teamActions.onLogout}
            />
          ) : (
            showCreateTeam &&
            teamActions.onCreateTeam && (
              <Button
                variant="ghost"
                size="sm"
                className="titlebar-no-drag"
                onClick={() => teamActions.onCreateTeam?.()}
              >
                <Users className="h-3.5 w-3.5" />
                {t('Create or join team')}
              </Button>
            )
          )}
          <ComputerUseControl />
          <LocalDiagnosticsIndicator />
          {onToggleCollapse && (
            <SidebarToggleButton collapsed={collapsed} onClick={onToggleCollapse} />
          )}
          {(onBack ?? onForward) && (
            // Narrowed beside the other buttons, as the old header did beside Stats.
            <div className="[&_button]:w-6">
              <SidebarHistoryButtons
                canGoBack={canGoBack}
                canGoForward={canGoForward}
                onBack={onBack}
                onForward={onForward}
                history={history}
                chatOf={chatOf}
              />
            </div>
          )}
        </div>
        {bergaActions}
      </div>
      <div aria-hidden className="h-0.5 bg-line-brand" />
      {teamId && <TeamNoticeBar key={teamId} teamId={teamId} />}
    </header>
  )
}

/**
 * Renders the top bar the active pane's sidebar handed over (see `useTopBar`),
 * or a bare one, logo and line only, while nothing has.
 */
export function TopBarHost({ slot }: { slot: SidebarSlot }) {
  const node = useSyncExternalStore(slot.subscribe, slot.current, slot.current)

  return (
    // Keep the bare titlebar (drag region + brand strip) alive if a pane's custom bar throws.
    <PanelErrorBoundary panel="topbar" fallback={<TopBar />} resetKey={node ? 'custom' : 'default'}>
      {node ?? <TopBar />}
    </PanelErrorBoundary>
  )
}

/**
 * The window as a column: the top bar across the full width, and under it the
 * row that holds the sidebar and the panes (`className` styles that row). The
 * row is positioned so the sidebar's absolute panel starts below the bar, and
 * it gives everything inside the slot (`useTopBar`). Nothing in the row sits
 * under the Windows/Linux caption buttons any more, so it drops their reserve
 * (`.window-below-top-bar` in index.css).
 */
export function WindowWithTopBar({
  topBar,
  className,
  children,
}: {
  topBar: SidebarSlot
  className?: string
  children: ReactNode
}) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <TopBarHost slot={topBar} />
      <RestartUpdateNotice />
      <div className={clsx('window-below-top-bar relative min-h-0 flex-1', className)}>
        <TopBarSlotContext.Provider value={topBar}>{children}</TopBarSlotContext.Provider>
      </div>
    </div>
  )
}
