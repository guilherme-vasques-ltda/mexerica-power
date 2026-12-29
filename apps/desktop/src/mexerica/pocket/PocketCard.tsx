import { ChevronRight } from 'lucide-react'
import { forwardRef, useContext, useId, useState } from 'react'
import { twMerge } from 'tailwind-merge'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { t } from '../../i18n'

import { Pocket } from './Pocket'

import type { HTMLAttributes, ReactNode } from 'react'

export type PocketCardProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  /** Who asks and what, in one sentence. */
  title: ReactNode
  /** Why, in the Agent's words, or what the choice changes. */
  why?: ReactNode
  /** What is always true of this card, such as that nothing runs before the answer. */
  note?: ReactNode
  /**
   * What only some people need. The whole action of an approval never goes here. A function is
   * drawn only once opened.
   */
  details?: ReactNode | (() => ReactNode)
  /** Something to look at between the sentence and the pocket, free to fill the window. */
  above?: ReactNode
  /** The Agent that asks, when it is not the conversation's; null where the screen already shows it. */
  agentId?: string | null
}

/**
 * Every request an Agent makes in a conversation: its face and one sentence, then a sewn pocket
 * with the one step the person takes now. The orange thread is Mexerica's mark; it says nothing
 * about risk, which the words do.
 */
export const PocketCard = forwardRef<HTMLDivElement, PocketCardProps>(function PocketCard(
  { title, why, note, details, above, agentId, className, children, ...props },
  ref,
) {
  const asking = useContext(CardConversationContext)?.sessionId
  const face = agentId === undefined ? asking : agentId
  const id = useId()
  const [open, setOpen] = useState(false)

  return (
    <div
      ref={ref}
      role="group"
      aria-labelledby={`${id}title`}
      aria-describedby={why ? `${id}why` : undefined}
      data-pocket-card=""
      className={twMerge(
        'rounded-xl surface-raised bg-surface-raised p-4',
        // A container would hold what fills the window.
        !above && '@container',
        className,
      )}
      {...props}
    >
      <div className="flex items-start gap-3 @sm:items-center">
        {face && <AgentAvatar agentId={face} size={40} showBadge={false} />}
        <div className="min-w-0 flex-1">
          <div
            id={`${id}title`}
            className="break-words text-[14.5px] font-semibold leading-5 text-main"
          >
            {title}
          </div>
          {why && (
            <div
              id={`${id}why`}
              className="mt-0.5 break-words text-[13px] leading-[1.45] text-secondary"
            >
              {why}
            </div>
          )}
        </div>
      </div>
      {above && <div className="mt-3.5">{above}</div>}
      <Pocket className="mt-3.5">{children}</Pocket>
      {(note ?? details) && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5 text-[12px] text-tertiary">
          <span className="min-w-0">{note}</span>
          {details && (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={`${id}details`}
              onClick={() => setOpen((shown) => !shown)}
              className="inline-flex min-h-6 items-center gap-0.5 rounded font-medium text-secondary outline-none transition-colors hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
            >
              {open ? t('Hide details') : t('View details')}
              <ChevronRight
                aria-hidden
                className={twMerge(
                  'size-3.5 transition-transform motion-reduce:transition-none rtl:-scale-x-100',
                  open && 'rotate-90 rtl:scale-x-100',
                )}
              />
            </button>
          )}
        </div>
      )}
      {details && (
        <div
          id={`${id}details`}
          hidden={!open}
          className="mt-2 px-0.5 text-[12.5px] text-secondary"
        >
          {typeof details === 'function' ? open && details() : details}
        </div>
      )}
    </div>
  )
})
