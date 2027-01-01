import { usePaneId } from '../../../app/workspace/WorkspacePaneContext'
import { t } from '../../../i18n'
import { toggleChatSummary, useChatSummaryOpen } from '../../../lib/chatSummaryPanel'
import { CountBadge } from '../../ui/count-badge'
import { Kbd } from '../../ui/kbd'
import { StatusDot } from '../../ui/status-dot'
import { Tooltip } from '../../ui/tooltip'

import { SummaryIcon } from './SummaryIcon'
import { useChatSummaryShortcut } from './useChatSummaryShortcut'
import { useSummaryBackground } from './useSummaryBackground'

/**
 * An open question outranks running background work; neither leaves the plain
 * label, which says the click hides the panel while it is open.
 */
function tooltipLabel(pendingCount: number, background: string | null, open: boolean): string {
  if (pendingCount === 1) return t('1 question needs your input')
  if (pendingCount) return t('{count} questions need your input', { count: pendingCount })

  return background ?? (open ? t('Hide task summary') : t('Toggle task summary'))
}

/**
 * Titlebar button for the chat summary panel. The open state belongs to this
 * pane, so toggling it leaves other split panes alone, and only the focused
 * pane answers ⌘I. A narrow pane hides the button (the ⋯ menu offers it
 * instead) but keeps the shortcut.
 */
export function ChatSummaryToggle({
  active,
  hidden = false,
  pendingCount = 0,
  sessionId,
}: {
  active: boolean
  hidden?: boolean
  pendingCount?: number
  /** Its background tasks and busy dock terminals earn a dot in the sidebar row's background color. */
  sessionId?: string
}) {
  const paneId = usePaneId()
  const open = useChatSummaryOpen(paneId)
  const { count: backgroundCount, label: background } = useSummaryBackground(sessionId)

  useChatSummaryShortcut(active, () => {
    toggleChatSummary(paneId)

    return true
  })

  if (hidden) return null

  return (
    <Tooltip
      side="bottom"
      content={
        <span className="flex items-center gap-2">
          {tooltipLabel(pendingCount, backgroundCount > 0 ? background : null, open)}
          <Kbd combo="mod+i" />
        </span>
      }
    >
      <button
        type="button"
        data-summary-toggle
        aria-label={t('Toggle task summary')}
        aria-pressed={open}
        onClick={() => toggleChatSummary(paneId)}
        className="titlebar-no-drag relative ml-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main aria-pressed:bg-state-selected aria-pressed:text-main motion-reduce:transition-none"
      >
        {/* One icon either way: the pressed background already says it is open. */}
        <SummaryIcon />
        {pendingCount > 0 && (
          <CountBadge
            size="sm"
            count={pendingCount}
            label={
              pendingCount === 1
                ? t('1 pending question')
                : t('{count} pending questions', { count: pendingCount })
            }
            className="absolute -right-1.5 -top-1"
          />
        )}
        {pendingCount === 0 && backgroundCount > 0 && (
          <StatusDot tone="warning" label={background} className="absolute right-0.5 top-0.5" />
        )}
      </button>
    </Tooltip>
  )
}
