import { useQuery } from '@tanstack/react-query'
import { TowerControl } from 'lucide-react'

import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { BRAND_SYMBOL } from '../brandAssets'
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
  /** The Bots list is the page shown. */
  botsActive?: boolean
  onOpenBots: () => void
  onOpenTower: () => void
  onOpenComputers?: () => void
  /** A notice may interrupt now. */
  urgent?: boolean
  /** Focus holds the notices that are not urgent. */
  focus?: boolean
}

/**
 * The top of the rail where BERGA is offered: the Mexerica symbol, which opens the Bots list in
 * place of the Bots tab, a line, then the Control tower where that tab was. BERGA's conversation
 * opens from its card at the top of the Bots list (`BergaRow`).
 */
export function BergaRail({
  teamId,
  userId,
  towerActive,
  botsActive = false,
  onOpenBots,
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
        label={t('Bots')}
        aria-pressed={botsActive}
        onClick={onOpenBots}
        icon={<img src={BRAND_SYMBOL} alt="" className="size-7 object-contain" />}
      />
      <div aria-hidden className="mx-auto my-0.5 h-px w-6 bg-line-control/60" />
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
    </div>
  )
}
