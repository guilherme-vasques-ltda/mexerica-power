import { Button as BaseButton } from '@base-ui/react/button'
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { CountBadge } from '../../components/ui/count-badge'
import { t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { useBergaShell, useOpenBergaChat } from './shell'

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
        className={clsx(
          'flex items-center gap-1 rounded-xl transition-colors',
          chatActive
            ? 'bg-[var(--sidebar-overlay-active)]'
            : 'hover:bg-[var(--sidebar-overlay-hover)]',
        )}
      >
        <BaseButton
          ref={anchor}
          type="button"
          aria-label={t('Chat with BERGA')}
          aria-pressed={chatActive}
          aria-busy={chat.pending || undefined}
          onClick={() => void press()}
          className="titlebar-no-drag flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          <MexeriquinhaImage
            art="berga"
            state={chat.pending ? 'trabalhando' : 'livre'}
            animate={chat.pending}
            blinkOnHover
            size={36}
            className="size-9 shrink-0 object-contain"
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[14px] font-semibold leading-[18px] text-primary">
              BERGA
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
      <Popover.Root open={offer} onOpenChange={setOffer}>
        <Popover.Portal>
          <Popover.Positioner
            anchor={anchor}
            side="bottom"
            align="start"
            sideOffset={6}
            className="z-floating"
          >
            <Popover.Popup
              aria-label={t('BERGA needs a computer')}
              className={(state) =>
                clsx(
                  't-dropdown w-[272px] rounded-lg border border-line-control/60 bg-main p-3 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.45)] outline-none',
                  state.open && 'is-open',
                  state.transitionStatus === 'ending' && 'is-closing',
                )
              }
            >
              <Popover.Title className="text-[13px] font-semibold text-primary">
                {t('BERGA needs a computer')}
              </Popover.Title>
              <Popover.Description className="mt-1 text-[12.5px] leading-snug text-secondary">
                {t(
                  'Connect a computer with an AI account to chat. The Control tower works without AI.',
                )}
              </Popover.Description>
              <div className="mt-3 flex flex-wrap gap-2">
                {onOpenComputers && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setOffer(false)
                      onOpenComputers()
                    }}
                  >
                    {t('Connect a computer')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setOffer(false)
                    onOpenTower()
                  }}
                >
                  {t('Open Control tower')}
                </Button>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
