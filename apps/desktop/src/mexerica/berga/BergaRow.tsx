// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { useRef, useState } from 'react'

import { SIDEBAR_ROW_CLASS } from '../../components/SidebarNavItem'
import { CountBadge } from '../../components/ui/count-badge'
import { t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { ComputerOffer } from './ComputerOffer'
import { BERGA_NAME } from './name'
import { useBergaShell, useOpenBergaChat } from './shell'
import { setTowerPanel } from './tower-panel'

export type BergaRowProps = {
  teamId: string
  userId: string
  chatActive?: boolean
  toolbar?: boolean
  pending?: number
  onSelect: (key: string) => void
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

/** The Bots list and the toolbar shortcut both select the same main conversation. */
export function BergaRow({
  teamId,
  userId,
  chatActive = false,
  toolbar = false,
  pending = 0,
  onSelect,
  onOpenTower,
  onOpenComputers,
}: BergaRowProps) {
  const [offer, setOffer] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const chat = useOpenBergaChat(teamId, userId, (sessionId) => {
    // A previously expanded tower must not cover the conversation the person selected.
    setTowerPanel({ open: false })
    onSelect(`agent-session:${sessionId}`)
  })
  const { needsComputer } = useBergaShell(teamId, userId)
  const status = supportText(needsComputer, pending)
  const label = t('Chat with Berga')

  async function press() {
    if (chat.pending) return
    if ((await chat.open()) === 'needs-computer') setOffer(true)
  }

  const opener = (
    <BaseButton
      ref={anchor}
      type="button"
      aria-label={label}
      aria-current={chatActive ? 'page' : undefined}
      aria-busy={chat.pending || undefined}
      title={toolbar ? label : status}
      onClick={() => void press()}
      className={clsx(
        'titlebar-no-drag flex min-w-0 cursor-pointer items-center text-start text-primary outline-none transition-colors focus-visible:ring-2 focus-visible:ring-line-focus motion-reduce:transition-none',
        toolbar
          ? 'h-8 shrink-0 gap-1 rounded-lg px-1.5 text-[13px] font-medium'
          : [SIDEBAR_ROW_CLASS, 'flex-1'],
        chatActive
          ? 'bg-[var(--sidebar-overlay-active)]'
          : 'hover:bg-[var(--sidebar-overlay-hover)]',
      )}
    >
      <MexeriquinhaImage
        art="berga"
        state={chat.pending ? 'trabalhando' : 'livre'}
        animate={chat.pending}
        size={24}
        className="size-6 shrink-0 object-contain"
      />
      <span className={clsx('truncate', toolbar && 'max-[960px]:hidden')}>{BERGA_NAME}</span>
      {toolbar && pending > 0 && <CountBadge size="sm" count={pending} label={status} />}
    </BaseButton>
  )

  return (
    <>
      {toolbar ? (
        opener
      ) : (
        <div
          data-berga-row=""
          data-sidebar-row=""
          className="flex shrink-0 items-center gap-1 px-2.5 pt-2.5"
        >
          {opener}
          {pending > 0 && (
            <BaseButton
              type="button"
              aria-label={t('Open Control tower')}
              title={status}
              onClick={onOpenTower}
              className="titlebar-no-drag flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg outline-none hover:bg-[var(--sidebar-overlay-hover)] focus-visible:ring-2 focus-visible:ring-line-focus"
            >
              <CountBadge count={pending} label={status} />
            </BaseButton>
          )}
        </div>
      )}
      <ComputerOffer
        anchor={anchor}
        open={offer}
        onOpenChange={setOffer}
        onOpenComputers={onOpenComputers}
        onOpenTower={onOpenTower}
      />
    </>
  )
}
