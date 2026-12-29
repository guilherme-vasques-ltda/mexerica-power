import clsx from 'clsx'
import { Maximize2, Minimize2, TowerControl, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { IconButton } from '../../components/ui/icon-button'
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'
import { setChatSummaryOpen } from '../../lib/chatSummaryPanel'
import { PanelResizeHandle } from '../PanelResizeHandle'

import { LazyTowerFeed } from './LazyTower'
import { useBergaAttention } from './queries'
import {
  clampTowerWidth,
  setTowerPanel,
  TOWER_PANEL_MAX,
  TOWER_PANEL_MIN,
  useTowerPanel,
} from './tower-panel'

/** The Control tower's button in BERGA's chat header, beside the summary's. */
export function TowerToggle({ teamId, userId }: { teamId: string; userId: string }) {
  const paneId = usePaneId()
  const { open } = useTowerPanel()
  const { urgent } = useBergaAttention(teamId, userId, Boolean(userId))

  return (
    <span className="titlebar-no-drag relative ml-0.5 flex-shrink-0">
      <IconButton
        data-tower-toggle=""
        label={urgent ? t('Control tower: an urgent notice') : t('Control tower')}
        aria-pressed={open}
        icon={<TowerControl strokeWidth={1.8} aria-hidden />}
        className="text-secondary hover:text-main aria-pressed:bg-state-selected aria-pressed:text-main"
        onClick={() => {
          // One panel at a time on the chat's right edge: the tower takes the summary's place.
          if (!open) setChatSummaryOpen(paneId, false)
          setTowerPanel({ open: !open })
        }}
      />
      {urgent && (
        <StatusDot
          tone="warning"
          label={t('Urgent notice')}
          className="pointer-events-none absolute right-0.5 top-0.5"
        />
      )}
    </span>
  )
}

const resizeTower = (width: number) => setTowerPanel({ width })
const closeTower = () => setTowerPanel({ open: false })
const FOLD_AT = TOWER_PANEL_MIN - 64

/**
 * The Control tower beside BERGA's chat, on the right: resizable by its left edge, closable,
 * and expanded over the whole chat. Opening the summary panel closes it, and the other way round.
 */
export function TowerSidePanel({
  teamId,
  userId,
  summaryOpen,
  onOpenConversation,
}: {
  teamId: string
  userId: string
  summaryOpen: boolean
  onOpenConversation: (sessionId: string) => void
}) {
  const { open, expanded, width } = useTowerPanel()
  const [previewWidth, setPreviewWidth] = useState<number | null>(null)
  const visibleWidth = previewWidth === null ? width : clampTowerWidth(previewWidth)

  useEffect(() => {
    if (summaryOpen) setTowerPanel({ open: false })
  }, [summaryOpen])

  if (!open) return null

  return (
    <aside
      data-tower-panel={expanded ? 'expanded' : 'side'}
      aria-label={t('Control tower')}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) setTowerPanel({ open: false })
      }}
      style={expanded ? undefined : { width: visibleWidth }}
      className={clsx(
        'flex min-h-0 flex-col border-l border-line-subtle bg-surface-sheet',
        expanded ? 'absolute inset-0 z-20' : 'relative flex-shrink-0',
      )}
    >
      {!expanded && (
        <PanelResizeHandle
          label={t('Resize Control tower')}
          width={visibleWidth}
          onWidth={resizeTower}
          min={TOWER_PANEL_MIN}
          max={TOWER_PANEL_MAX}
          fold={{ at: FOLD_AT, onPreview: setPreviewWidth, onFold: closeTower }}
        />
      )}
      <div className="flex h-10 flex-shrink-0 items-center gap-1 border-b border-line-subtle px-3">
        <TowerControl aria-hidden className="size-4 text-tertiary" strokeWidth={1.8} />
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-primary">
          {t('Control tower')}
        </h2>
        <IconButton
          size="sm"
          label={expanded ? t('Restore') : t('Expand')}
          icon={expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
          onClick={() => setTowerPanel({ expanded: !expanded })}
        />
        <IconButton
          size="sm"
          label={t('Close')}
          icon={<X aria-hidden />}
          onClick={() => setTowerPanel({ open: false })}
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1">
        <LazyTowerFeed
          teamId={teamId}
          userId={userId}
          expanded={expanded}
          onOpenConversation={onOpenConversation}
          onOpenInbox={() => setSidebarMode(teamId, 2)}
        />
      </div>
    </aside>
  )
}
