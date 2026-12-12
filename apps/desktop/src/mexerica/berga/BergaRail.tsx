import { useQuery } from '@tanstack/react-query'
import { TowerControl } from 'lucide-react'

import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { RailButton } from '../shell/RailButton'

import { briefQuery } from './queries'
import { useComputersOpener } from './shell'

function towerLabel(urgent: boolean, focus: boolean, suggestion: boolean) {
  if (urgent) return t('Control tower: an urgent notice')
  if (focus) return t('Control tower: focus on')
  if (suggestion) return t('Control tower: automatic approval suggested')

  return t('Control tower')
}

export type BergaRailProps = {
  teamId: string
  userId: string
  /** The Control tower is the page shown. */
  towerActive: boolean
  onOpenTower: () => void
  onOpenComputers?: () => void
  /** A notice may interrupt now. */
  urgent?: boolean
  /** Focus holds the notices that are not urgent. */
  focus?: boolean
}

/**
 * The Control tower's place on the rail. It stays when the list collapses, and the tower page
 * hides the list. BERGA's conversation is the row at the top of the list (`BergaRow`).
 */
export function BergaRail({
  teamId,
  userId,
  towerActive,
  onOpenTower,
  onOpenComputers,
  urgent = false,
  focus = false,
}: BergaRailProps) {
  // useBergaAttention already polls this brief. Observe just its quiet suggestion flag.
  const brief = useQuery(
    {
      ...briefQuery(teamId, userId),
      enabled: false,
      select: (data) => data.autonomySuggested === true && !data.quiet && !data.preferences.focus,
    },
    queryClient,
  )
  const suggestion = brief.data === true && !brief.isError && !towerActive && !focus

  useComputersOpener(onOpenComputers)

  return (
    <div className="flex flex-col items-center gap-1 pb-1" data-berga-rail="">
      <RailButton
        label={towerLabel(urgent, focus, suggestion)}
        icon={<TowerControl strokeWidth={1.8} aria-hidden />}
        badge={
          urgent || suggestion ? (
            <StatusDot
              tone={urgent ? 'warning' : 'unread'}
              label={urgent ? t('Urgent notice') : t('Control tower: automatic approval suggested')}
              className="absolute right-1.5 top-1.5"
            />
          ) : undefined
        }
        aria-pressed={towerActive}
        onClick={onOpenTower}
      />
      <div aria-hidden className="mx-auto my-0.5 h-px w-6 bg-line-control/60" />
    </div>
  )
}
