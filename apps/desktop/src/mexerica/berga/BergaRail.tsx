import { useQuery } from '@tanstack/react-query'

import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { BRAND_SYMBOL } from '../brandAssets'
import { RailButton } from '../shell/RailButton'

import { briefQuery } from './queries'
import { useComputersOpener } from './shell'

import type { ReactNode } from 'react'

export type BergaRailProps = {
  teamId: string
  userId: string
  /** The Bots list is the page shown. */
  botsActive?: boolean
  onOpenBots: () => void
  onOpenComputers?: () => void
  /** A notice may interrupt now. */
  urgent?: boolean
  /** Focus holds the notices that are not urgent. */
  focus?: boolean
  /** Draws the Conversations entry elsewhere, handed the notice this one carries. */
  children?: (notice: ReactNode) => ReactNode
}

/**
 * The top of the rail where BERGA is offered: the Mexerica symbol, which opens the Bots list in
 * place of the Bots tab, then a line. The Control tower lives in BERGA's chat (`TowerSide`), and
 * its notices still mark the symbol here. BERGA's conversation opens from its card at the top of
 * the Bots list (`BergaRow`).
 */
export function BergaRail({
  teamId,
  userId,
  botsActive = false,
  onOpenBots,
  onOpenComputers,
  urgent = false,
  focus = false,
  children,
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
  const suggestion = brief.data === true && !brief.isError && !focus

  useComputersOpener(onOpenComputers)

  const notice =
    urgent || suggestion ? (
      <StatusDot
        tone={urgent ? 'warning' : 'unread'}
        label={urgent ? t('Urgent notice') : t('Control tower: automatic approval suggested')}
        className="absolute right-1.5 top-1.5"
      />
    ) : undefined

  if (children) return <>{children(notice)}</>

  return (
    <div className="flex flex-col items-center gap-1 pb-1" data-berga-rail="">
      <RailButton
        data-tour-target="bots"
        label={t('Conversations')}
        aria-pressed={botsActive}
        onClick={onOpenBots}
        icon={
          <img data-public-media="" src={BRAND_SYMBOL} alt="" className="size-7 object-contain" />
        }
        badge={notice}
      />
      <div aria-hidden className="mx-auto my-0.5 h-px w-6 bg-line-control/60" />
    </div>
  )
}
