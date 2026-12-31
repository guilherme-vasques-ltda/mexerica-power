import { X } from 'lucide-react'
import { useRef, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import {
  deliveryOf,
  dismissAttempt,
  newestAttempt,
  readAttempts,
  subscribeCapyConnection,
} from './personal-capy-session'

import type { History } from './personal-capy-queries'
import type { Delivery } from './personal-capy-session'
import type { MouseEvent } from 'react'

function deliveryText(delivery: Delivery, queued: boolean) {
  switch (delivery) {
    case 'sending':
      return t('Sending…')
    case 'received':
      return queued ? `${t('Queued')} · Capy` : t('Capy received your message.')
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
  const newest = newestAttempt(id)
  const delivery = newest && deliveryOf(newest, items)
  // An unconfirmed send is announced where it is shown: under the box, or by its row.
  const said =
    delivery && delivery !== 'unknown'
      ? deliveryText(delivery, queued !== undefined && newest.receipt === queued)
      : ''
  const open = attempts.filter(
    (item) => item.clientKey !== draftKey && deliveryOf(item, items) === 'unknown',
  )

  const status = useRef<HTMLParagraphElement>(null)
  // The row goes away with its button. Focus never lands on a button that sends, and the second
  // click of a double click is ignored because the next row has moved under the pointer.
  const act = (event: MouseEvent, run: () => void) => {
    if (event.detail > 1) return
    status.current?.focus()
    run()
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
          <span role={attempt.fromRow ? 'alert' : undefined}>{deliveryText('unknown', false)}</span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={(event) => {
              const { form } = event.currentTarget

              act(event, () => retry(attempt.clientKey, form))
            }}
          >
            {t('Try again')}
          </Button>
          <IconButton
            type="button"
            label={t('Dismiss')}
            icon={<X aria-hidden />}
            onClick={(event) => act(event, () => dismissAttempt(id, attempt.clientKey))}
          />
        </div>
      ))}
      {/* Kept in the page so a change is announced once, and a poll that changes nothing is not. */}
      <p ref={status} tabIndex={-1} role="status" className="text-[12px] text-secondary">
        {said}
      </p>
    </>
  )
}
