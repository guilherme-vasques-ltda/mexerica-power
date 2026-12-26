import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { PanelRightClose } from 'lucide-react'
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
  toolbar?: boolean
  beside?: boolean
  onCollapse?: () => void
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
  toolbar = false,
  beside = false,
  onCollapse,
  pending = 0,
  onOpenSession,
  onOpenTower,
  onOpenComputers,
}: BergaRowProps) {
  const [offer, setOffer] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const compact = Boolean(onCollapse || chatActive)
  const chat = useOpenBergaChat(teamId, userId, onOpenSession, !beside)
  const { needsComputer } = useBergaShell(teamId, userId)
  const waiting = pending > 0

  async function press() {
    if (onCollapse) return onCollapse()
    if (chat.pending) return
    if ((await chat.open()) === 'needs-computer') setOffer(true)
  }

  const offerPanel = (
    <ComputerOffer
      anchor={anchor}
      open={offer}
      onOpenChange={setOffer}
      onOpenComputers={onOpenComputers}
      onOpenTower={onOpenTower}
    />
  )
  const label = onCollapse ? t('Collapse') + ' · ' + BERGA_NAME : t('Chat with Berga')

  if (toolbar)
    return (
      <>
        <BaseButton
          ref={anchor}
          aria-label={label}
          title={label}
          aria-pressed={compact}
          aria-busy={chat.pending || undefined}
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg px-1.5 text-[13px] font-medium text-primary hover:bg-[var(--sidebar-overlay-hover)] focus-visible:ring-2 focus-visible:ring-line-focus"
          onClick={() => void press()}
        >
          <MexeriquinhaImage
            art="berga"
            state={chat.pending ? 'trabalhando' : 'livre'}
            size={25}
            className={clsx('size-6 object-contain', compact && 'grayscale')}
          />
          <span className="max-[960px]:hidden">{BERGA_NAME}</span>
          {waiting && (
            <CountBadge size="sm" count={pending} label={supportText(needsComputer, pending)} />
          )}
        </BaseButton>
        {offerPanel}
      </>
    )

  return (
    <div className="flex-shrink-0 px-2.5 pt-2.5" data-berga-row="">
      <div
        className={clsx('berga-row flex items-center gap-1', compact ? 'min-h-10' : 'min-h-[74px]')}
        data-compact={compact || undefined}
        data-selected={chatActive || undefined}
      >
        <BaseButton
          ref={anchor}
          type="button"
          aria-label={label}
          aria-pressed={compact}
          aria-busy={chat.pending || undefined}
          onClick={() => void press()}
          className="titlebar-no-drag flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[14px] px-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          <MexeriquinhaImage
            art="berga"
            state={chat.pending ? 'trabalhando' : 'livre'}
            animate={chat.pending}
            blinkOnHover
            size={compact ? 27 : 50}
            className={clsx(
              'shrink-0 object-contain',
              compact ? 'size-[27px] grayscale' : 'size-[50px]',
            )}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[14px] font-semibold leading-[18px] text-primary">
              {BERGA_NAME}
            </span>
            <span
              data-berga-status=""
              hidden={compact}
              className={clsx(
                'truncate text-[12px] leading-[16px]',
                waiting || needsComputer ? 'text-status-attention' : 'text-secondary',
              )}
            >
              {supportText(needsComputer, pending)}
            </span>
          </span>
          {onCollapse && <PanelRightClose className="size-4 shrink-0 text-secondary" aria-hidden />}
        </BaseButton>
        {waiting && (
          <BaseButton
            type="button"
            aria-label={t('Open Control tower')}
            onClick={onOpenTower}
            className="titlebar-no-drag me-2 shrink-0 cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            <CountBadge count={pending} label={supportText(needsComputer, pending)} />
          </BaseButton>
        )}
      </div>
      {offerPanel}
    </div>
  )
}
