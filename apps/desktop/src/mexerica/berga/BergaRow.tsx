import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { useRef, useState } from 'react'

import { CountBadge } from '../../components/ui/count-badge'
import { t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { ComputerOffer } from './ComputerOffer'
import { BERGA_NAME } from './name'
import { useBergaShell, useOpenBergaChat } from './shell'
import './berga-row.css'

export type BergaRowProps = {
  teamId: string
  userId: string
  /** BERGA's own conversation is the one shown. */
  chatActive?: boolean
  /** Requests waiting on the person's decision. */
  pending?: number
  onOpenSession: (sessionId: string) => void
  onOpenTower: () => void
  onOpenComputers?: () => void
}

function supportText(needsComputer: boolean, pending: number) {
  if (pending > 0)
    return pending === 1
      ? t('1 request waiting for your decision')
      : t('{count} requests waiting for your decision', { count: pending })
  if (needsComputer) return t('Needs a computer to chat')

  return t('Delegates work to your Bots')
}

/**
 * BERGA's fixed line at the top of the Bots list, above the search, outside what scrolls: its
 * face, name and state, and the requests waiting on the person. Pressing it opens the person's
 * conversation; with no computer to run it, it offers to connect one or to open the Control tower.
 */
export function BergaRow({
  teamId,
  userId,
  chatActive = false,
  pending = 0,
  onOpenSession,
  onOpenTower,
  onOpenComputers,
}: BergaRowProps) {
  const [offer, setOffer] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const chat = useOpenBergaChat(teamId, userId, onOpenSession)
  const { needsComputer } = useBergaShell(teamId, userId)
  const waiting = pending > 0

  async function press() {
    if (chat.pending) return
    if ((await chat.open()) === 'needs-computer') setOffer(true)
  }

  return (
    <div className="flex-shrink-0 px-2.5 pt-2.5" data-berga-row="">
      <div
        className="berga-row flex min-h-[76px] items-center gap-1"
        data-selected={chatActive || undefined}
      >
        <BaseButton
          ref={anchor}
          type="button"
          aria-label={t('Chat with Berga')}
          aria-pressed={chatActive}
          aria-busy={chat.pending || undefined}
          onClick={() => void press()}
          className="titlebar-no-drag flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[14px] px-3 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          <MexeriquinhaImage
            art="berga"
            state={chat.pending ? 'trabalhando' : 'livre'}
            animate={chat.pending}
            blinkOnHover
            size={48}
            className="size-12 shrink-0 object-contain"
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[14px] font-semibold leading-[18px] text-primary">
              {BERGA_NAME}
            </span>
            <span
              data-berga-status=""
              className={clsx(
                'truncate text-[12px] leading-[16px]',
                waiting || needsComputer ? 'text-status-attention' : 'text-secondary',
              )}
            >
              {supportText(needsComputer, pending)}
            </span>
          </span>
        </BaseButton>
        {waiting && (
          <BaseButton
            type="button"
            aria-label={t('Open Control tower')}
            onClick={onOpenTower}
            className="titlebar-no-drag mr-2 shrink-0 cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            <CountBadge count={pending} label={supportText(needsComputer, pending)} />
          </BaseButton>
        )}
      </div>
      <ComputerOffer
        anchor={anchor}
        open={offer}
        onOpenChange={setOffer}
        side="bottom"
        onOpenComputers={onOpenComputers}
        onOpenTower={onOpenTower}
      />
    </div>
  )
}
