import { X } from 'lucide-react'
import { useRef, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import {
  deliveryOf,
  dismissAttempt,
  readAttempts,
  subscribeCapyConnection,
} from './personal-capy-session'

import type { History } from './personal-capy-queries'
import type { Delivery } from './personal-capy-session'

function deliveryText(delivery: Delivery, queued: boolean) {
  switch (delivery) {
    case 'sending':
      return t('Sending…')
    case 'received':
      return queued
        ? `${t('Queued')} · Capy`
        : t('Capy received your message. It is not in the conversation yet.')
    case 'in_conversation':
      return t('Your message is in the conversation.')
    case 'later_reply':
      return t('There is a later message in the conversation.')
    case 'unknown':
      return t('Could not confirm what happened to this message.')
  }
}

/** Where the newest send stands, and the unconfirmed ones the message box no longer holds. */
export function CapyAttempts({
  id,
  items,
  draftKey,
  queued,
  retry,
}: {
  id: string
  items: History['items']
  draftKey?: string
  queued?: string
  retry: (clientKey: string, form: Element | null) => void
}) {
  const attempts = useSyncExternalStore(subscribeCapyConnection, () => readAttempts(id))
  const newest = attempts.findLast((item) => deliveryOf(item, items) !== 'unknown')
  const open = attempts.filter(
    (item) => item.clientKey !== draftKey && deliveryOf(item, items) === 'unknown',
  )

  const status = useRef<HTMLParagraphElement>(null)
  // The row goes away with its button: focus moves to a neighbour, else back to the message box.
  const dismiss = (clientKey: string, button: HTMLElement) => {
    const row = button.closest('[data-capy-attempt]')
    const near = [row?.nextElementSibling, row?.previousElementSibling].find((element) =>
      element?.matches('[data-capy-attempt]'),
    )
    const box = button.closest('form')?.querySelector('textarea')

    ;(near?.querySelector('button') ?? (box?.disabled ? status.current : box))?.focus()
    dismissAttempt(id, clientKey)
  }

  return (
    <>
      {open.map((attempt) => (
        <div
          key={attempt.clientKey}
          data-capy-attempt=""
          className="flex items-center gap-2 text-[12px] text-secondary"
        >
          <bdi className="min-w-0 flex-1 truncate text-main">{attempt.text}</bdi>
          <span>{deliveryText('unknown', false)}</span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={(event) => retry(attempt.clientKey, event.currentTarget.form)}
          >
            {t('Try again')}
          </Button>
          <IconButton
            type="button"
            label={t('Dismiss')}
            icon={<X aria-hidden />}
            onClick={(event) => dismiss(attempt.clientKey, event.currentTarget)}
          />
        </div>
      ))}
      {/* Kept in the page so a change is announced once, and a poll that changes nothing is not. */}
      <p ref={status} tabIndex={-1} role="status" className="text-[12px] text-secondary">
        {newest &&
          deliveryText(
            deliveryOf(newest, items),
            queued !== undefined && newest.receipt === queued,
          )}
      </p>
    </>
  )
}
