import { ChevronRight, Eye, MoreHorizontal, PanelRight, X } from 'lucide-react'

import { SummaryIcon } from '../../../components/agent/summary/SummaryIcon'
import { useSummaryBackground } from '../../../components/agent/summary/useSummaryBackground'
import { CountBadge } from '../../../components/ui/count-badge'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../../../components/ui/menu'
import { ShortcutHint } from '../../../components/ui/shortcut-hint'
import { t } from '../../../i18n'
import { toggleChatSummary, useChatSummaryOpen } from '../../../lib/chatSummaryPanel'
import { usePaneId } from '../../../app/workspace/WorkspacePaneContext'
import { ActivityDetailOptions } from '../../activity-detail/ActivityDetailMenu'

import { useMenuEntries } from './menuEntries'
import { MenuEntryRow } from './MenuEntryRow'
import { useAfterClose } from './useAfterClose'

import type { RefObject } from 'react'

const ENTRIES = ['summary', 'requests', 'reminder', 'incognito'] as const

function DetailsItem({ sessionId, pending }: { sessionId: string; pending: number }) {
  const paneId = usePaneId()
  const open = useChatSummaryOpen(paneId)
  const background = useSummaryBackground(sessionId)
  const count = pending || background.count
  const questions =
    pending === 1 ? t('1 pending question') : t('{count} pending questions', { count: pending })

  return (
    <MenuItem
      icon={<SummaryIcon />}
      selected={open}
      hint={<ShortcutHint combo="mod+i" />}
      onClick={() => toggleChatSummary(paneId)}
    >
      <span className="flex items-center gap-2">
        {t('Berga details')}
        {count > 0 && (
          <CountBadge size="sm" count={count} label={pending ? questions : background.label} />
        )}
      </span>
    </MenuItem>
  )
}

/** The one button of the header of Berga's new screen, besides the tower's. */
export function BergaHeaderMenu({
  anchor,
  sessionId,
  pendingCount,
  activity,
  dockOpen,
  dockInMenu,
  onToggleDock,
  onClosePane,
}: {
  anchor: RefObject<HTMLButtonElement | null>
  sessionId: string | null
  pendingCount: number
  /** Whether a conversation is selected, which is what technical activity needs. */
  activity: boolean
  dockOpen: boolean
  /** This header is on screen, so the window's own dock button gives way to the menu. */
  dockInMenu: boolean
  onToggleDock: () => void
  onClosePane?: () => void
}) {
  const entries = useMenuEntries()
  const after = useAfterClose()

  return (
    <Menu onOpenChangeComplete={after.onOpenChangeComplete}>
      <MenuTrigger
        ref={anchor}
        aria-label={t('More actions')}
        title={t('More actions')}
        data-berga-header-menu=""
        data-berga-dock-in-menu={dockInMenu ? '' : undefined}
        className="titlebar-no-drag ms-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main data-[popup-open]:bg-state-selected data-[popup-open]:text-main motion-reduce:transition-none"
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={1.8} aria-hidden />
      </MenuTrigger>
      <MenuContent align="end" className="w-max min-w-[240px] max-w-80">
        {ENTRIES.map((id) => {
          const entry = entries[id]

          return entry && <MenuEntryRow key={id} entry={entry} onPick={after.later} />
        })}
        {activity && (
          <MenuSubmenu>
            <MenuSubmenuTrigger
              icon={<Eye className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />}
              chevron={<ChevronRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />}
            >
              {t('Technical activity')}
            </MenuSubmenuTrigger>
            <MenuContent className="w-max min-w-[220px]">
              <ActivityDetailOptions />
            </MenuContent>
          </MenuSubmenu>
        )}
        <MenuSeparator />
        {sessionId && <DetailsItem sessionId={sessionId} pending={pendingCount} />}
        {!dockOpen && (
          <MenuItem
            icon={<PanelRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />}
            hint={<ShortcutHint combo="mod+j" />}
            onClick={() => after.later(onToggleDock)}
          >
            {t('Files and terminal')}
          </MenuItem>
        )}
        {onClosePane && (
          <MenuItem
            icon={<X className="h-3.5 w-3.5" aria-hidden />}
            hint={<ShortcutHint combo="mod+w" />}
            onClick={() => after.later(onClosePane)}
          >
            {t('Close pane')}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  )
}
