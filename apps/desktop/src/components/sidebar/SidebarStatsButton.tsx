import { ChartNoAxesColumn } from 'lucide-react'
import { useRef } from 'react'

import { t } from '../../i18n'
import { Tooltip } from '../ui/tooltip'

export type SidebarStatsButtonProps = {
  teamId: string
  active: string
  agentSessionId: string | null
  onSelect: (key: string) => void
  /** Drawn in the icon rail: as large as its other buttons, named beside it. */
  rail?: boolean
}

/** Management pages leave the conversation pane mounted underneath. */
export function SidebarStatsButton({
  teamId,
  active,
  agentSessionId,
  onSelect,
  rail = false,
}: SidebarStatsButtonProps) {
  const previous = useRef<{ teamId: string; key: string } | null>(null)
  const selected = active === 'team.home'

  return (
    <Tooltip content={t('Stats')} side={rail ? 'right' : undefined}>
      <button
        type="button"
        aria-label={t('Stats')}
        aria-pressed={selected}
        onClick={() => {
          if (selected)
            onSelect(
              previous.current?.teamId === teamId
                ? previous.current.key
                : agentSessionId
                  ? `agent-session:${agentSessionId}`
                  : 'team.agent',
            )
          else {
            previous.current = {
              teamId,
              key: agentSessionId ? `agent-session:${agentSessionId}` : active || 'team.agent',
            }
            onSelect('team.home')
          }
        }}
        className={`titlebar-no-drag flex items-center justify-center text-tertiary transition-colors hover:bg-[var(--sidebar-overlay-hover)] hover:text-secondary ${rail ? 'size-9 rounded-[10px]' : 'size-8 rounded-md'} ${selected ? 'bg-[var(--sidebar-overlay-active)] text-secondary' : ''}`}
      >
        <ChartNoAxesColumn
          className={rail ? 'size-[18px]' : 'size-[15px]'}
          strokeWidth={rail ? 1.8 : 1.5}
        />
      </button>
    </Tooltip>
  )
}
