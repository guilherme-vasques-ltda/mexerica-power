// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Copy, List } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { announce } from '../a11y/announce'
import { t } from '../../i18n'
import { BergaMenuEntry } from '../berga/screen/menuEntries'

import { matchRequest, ownRequests } from './requests'

import type { Message } from '../../components/agent/panel/model'

export function MyRequests({
  messages,
  userId,
  foreign,
  hasEarlier,
  jumpTo,
  inMenu,
}: {
  messages: Message[]
  userId?: string
  foreign?: boolean
  hasEarlier?: boolean
  jumpTo: (id: string) => void
  /** Berga's new screen: a row of the header's menu instead of a button. */
  inMenu?: boolean
}) {
  const rows = useMemo(() => ownRequests(messages, userId, foreign), [messages, userId, foreign])
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const scroller = useRef<HTMLOListElement>(null)
  const returned = useRef({ scroll: 0, id: '' })
  const attachment = t('Attachment')
  const results = rows.filter((row) => matchRequest(row, filter, attachment))

  useLayoutEffect(() => {
    if (!open || !scroller.current) return
    const list = scroller.current
    const previous = list.querySelector<HTMLButtonElement>(
      `[data-request-id="${CSS.escape(returned.current.id)}"]`,
    )

    list.scrollTop = returned.current.scroll
    if (previous) requestAnimationFrame(() => previous.focus({ preventScroll: true }))
  }, [open])

  if (!rows.length) return null

  return (
    <>
      {inMenu ? (
        <BergaMenuEntry
          id="requests"
          label={t('Go to a message')}
          icon={<List size={14} aria-hidden />}
          onSelect={() => setOpen(true)}
        />
      ) : (
        <Button
          size="icon-sm"
          variant="ghost"
          className="size-8"
          title={t('My requests')}
          aria-label={t('My requests')}
          onClick={() => setOpen(true)}
        >
          <List size={15} aria-hidden />
        </Button>
      )}
      <Modal
        open={open}
        title={t('My requests')}
        description={hasEarlier ? t('Some earlier messages are not loaded yet.') : undefined}
        onClose={() => setOpen(false)}
      >
        <div className="flex flex-col gap-3 p-4">
          <input
            type="search"
            className="h-9 min-w-0 rounded-lg border border-line-control bg-surface-sunken px-3 text-sm text-main focus-visible:ring-1 focus-visible:ring-line-focus"
            placeholder={t('Search requests')}
            aria-label={t('Search requests')}
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value)
              returned.current = { scroll: 0, id: '' }
              if (scroller.current) scroller.current.scrollTop = 0
            }}
          />
          <ol ref={scroller} className="max-h-[46vh] overflow-y-auto">
            {results.map(({ id, text, number }) => (
              <li key={id} className="flex items-start gap-1">
                <Button
                  variant="ghost"
                  data-request-id={id}
                  className="min-h-9 min-w-0 flex-1 justify-start gap-2 !whitespace-normal text-start"
                  onClick={() => {
                    returned.current = { scroll: scroller.current?.scrollTop ?? 0, id }
                    setOpen(false)
                    jumpTo(id)
                  }}
                >
                  <span className="shrink-0 text-tertiary">{number}.</span>
                  <span dir="auto" className="line-clamp-2 min-w-0 break-words">
                    {text.trim() || attachment}
                  </span>
                </Button>
                {text.trim() && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('Copy')}
                    title={t('Copy')}
                    onClick={() =>
                      void navigator.clipboard.writeText(text).then(
                        () => announce(t('Copied')),
                        () => toast.error(t('Could not copy message'), t('Clipboard was blocked.')),
                      )
                    }
                  >
                    <Copy size={14} aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ol>
          {results.length === 0 && (
            <p role="status" className="text-sm text-secondary">
              {t('No results')}
            </p>
          )}
        </div>
      </Modal>
    </>
  )
}
