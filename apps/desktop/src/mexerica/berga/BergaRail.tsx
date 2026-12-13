import { useQuery } from '@tanstack/react-query'
import { TowerControl } from 'lucide-react'
import { useRef, useState } from 'react'

import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { RailButton } from '../shell/RailButton'

import { briefQuery } from './queries'
import { ComputerOffer } from './ComputerOffer'
import { useComputersOpener, useOpenBergaChat } from './shell'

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
  /** BERGA's own conversation is the one shown. */
  chatActive?: boolean
  onOpenSession: (sessionId: string) => void
  onOpenTower: () => void
  onOpenComputers?: () => void
  /** A notice may interrupt now. */
  urgent?: boolean
  /** Focus holds the notices that are not urgent. */
  focus?: boolean
}

/**
 * BERGA's fixed place on the rail, above the list's tabs: its conversation and the Control tower.
 * Both stay when the list collapses; the list's top row (`BergaRow`) opens the same conversation.
 */
export function BergaRail({
  teamId,
  userId,
  towerActive,
  chatActive = false,
  onOpenSession,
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

  const [offer, setOffer] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const chat = useOpenBergaChat(teamId, userId, onOpenSession)

  useComputersOpener(onOpenComputers)

  async function press() {
    if (chat.pending) return
    if ((await chat.open()) === 'needs-computer') setOffer(true)
  }

  return (
    <div className="flex flex-col items-center gap-1 pb-1" data-berga-rail="">
      <RailButton
        ref={anchor}
        label={t('Chat with Berga')}
        aria-pressed={chatActive}
        aria-busy={chat.pending || undefined}
        onClick={() => void press()}
        icon={
          <MexeriquinhaImage
            art="berga"
            state={chat.pending ? 'trabalhando' : 'livre'}
            animate={chat.pending}
            blinkOnHover
            size={28}
            className="size-7 object-contain"
          />
        }
      />
      <ComputerOffer
        anchor={anchor}
        open={offer}
        onOpenChange={setOffer}
        side="right"
        onOpenComputers={onOpenComputers}
        onOpenTower={onOpenTower}
      />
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
