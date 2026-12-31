import { ChevronRight, CloudOff, Hand } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { ChatColumn } from '../../components/agent/panel/ChatColumn'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { CapyQuote } from './PersonalCapyNeedsYou'

import type { Captain, Front } from './personal-capy-queries'
import type { useCapyAttention } from './useCapyAttention'
import type { RefObject } from 'react'

/** Who has to act in this conversation, and a way to the pending item. */
export function CapyAttention({
  captain,
  view,
  reply,
}: {
  captain?: Captain
  view: ReturnType<typeof useCapyAttention>
  reply: () => void
}) {
  const { attention, headline, needy, missing, stale, note } = view
  const text = useRef<HTMLDivElement>(null)
  const ask = attention?.kind === 'person' ? captain?.ask : undefined
  // Only a conversation is answered from here; anything else is resolved in Capy.
  const conversation = ask?.kind === 'conversation'
  const Icon = stale ? CloudOff : attention?.kind === 'crew' ? undefined : Hand

  return (
    <ChatColumn className="shrink-0">
      <div className={headline ? 'mb-1 rounded-lg bg-surface-muted px-3 py-2' : undefined}>
        <div className="flex items-start gap-2">
          {headline && Icon && (
            <Icon
              className={`mt-0.5 size-3.5 shrink-0 ${stale ? 'text-tertiary' : 'text-action-primary'}`}
              aria-hidden
            />
          )}
          {/* Always mounted, and it only changes when the words do, so a poll is not announced. */}
          <div role="status" className="min-w-0 flex-1 break-words">
            {/* Takes the focus of a control that goes away. */}
            <div ref={text} tabIndex={-1}>
              {headline && <p className="font-medium text-main">{headline}</p>}
              {attention?.kind === 'person' && (
                <>
                  {ask?.text ? (
                    <CapyQuote text={ask.text} author={captain?.name || 'Capy'} />
                  ) : (
                    conversation && <p className="text-secondary">{t('Waiting for your answer')}</p>
                  )}
                  {!conversation && <p className="text-secondary">{t('Open Capy to continue')}</p>}
                </>
              )}
            </div>
          </div>
          {conversation && <ReplyButton reply={reply} fallback={text} />}
        </div>
        {note && <p className="text-[12px] text-secondary">{note}</p>}
        {needy.length > 0 && (
          <ul className="mt-1 max-h-40 overflow-y-auto scrollbar-thin">
            {needy.map((front) => (
              <PendingJob key={front.id} front={front} fallback={text} />
            ))}
          </ul>
        )}
        {missing && (
          <p className="text-[12px] text-secondary">
            {t('The other jobs that need you are in Capy.')}
          </p>
        )}
      </div>
    </ChatColumn>
  )
}

// A control that goes away hands its focus to the strip's text, not to the page.
function useFocusFallback(fallback: RefObject<HTMLDivElement | null>) {
  const control = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    const button = control.current
    const text = fallback.current

    return () => {
      if (button?.ownerDocument.activeElement === button) text?.focus()
    }
  }, [fallback])

  return control
}

function ReplyButton({
  reply,
  fallback,
}: {
  reply: () => void
  fallback: RefObject<HTMLDivElement | null>
}) {
  return (
    <Button ref={useFocusFallback(fallback)} size="xs" variant="secondary" onClick={reply}>
      {t('Reply')}
    </Button>
  )
}

// This app cannot show a job's conversation, and Capy gives no address for it: open it here.
function PendingJob({
  front,
  fallback,
}: {
  front: Front
  fallback: RefObject<HTMLDivElement | null>
}) {
  const [open, setOpen] = useState(false)
  const row = useFocusFallback(fallback)
  const title = front.title || t('Untitled task')
  const conversation = front.ask?.kind === 'conversation'

  return (
    <li>
      <button
        ref={row}
        type="button"
        aria-expanded={open}
        className="flex w-full min-w-0 items-start gap-1.5 rounded px-1 py-0.5 text-start hover:bg-state-hover"
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          aria-hidden
          className={`mt-0.5 size-3.5 shrink-0 text-tertiary ${open ? 'rotate-90' : 'rtl:rotate-180'}`}
        />
        <span className="min-w-0 flex-1">
          {front.ask?.text ? (
            <CapyQuote text={front.ask.text} author={title} clip={!open} />
          ) : (
            <>
              <bdi className="block truncate text-main">{title}</bdi>
              <span className="block text-secondary">
                {conversation ? t('Waiting for your answer') : t('Needs you')}
              </span>
            </>
          )}
        </span>
      </button>
      {open && (
        <p className="ps-6 text-[12px] text-secondary">
          {conversation ? t('Open this job in Capy to answer.') : t('Open Capy to continue')}
        </p>
      )}
    </li>
  )
}
