import clsx from 'clsx'
import { ChevronUp } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { ProposalCard } from '../ProposalCard'
import { useTower } from '../useTower'

import { ColumnEntry } from './ColumnEntry'
import { waitingOf } from './sections'

import type { KeyboardEvent } from 'react'

const noInbox = () => {}

/** What waits for the person, one line that opens into the column's rows. */
export function WaitingLine({
  teamId,
  userId,
  onOpenConversation,
}: {
  teamId: string
  userId: string
  onOpenConversation: (sessionId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const listId = useId()
  const state = useTower(teamId, userId, noInbox)
  const { entries, proposals, count } = waitingOf(state.rows, state.page)
  const refresh = () => state.tower.refetch()
  const close = (event: KeyboardEvent<HTMLDivElement>) => {
    // A dialog a row opened is outside this box, and Escape there is its own.
    if (event.key !== 'Escape' || !open || !event.currentTarget.contains(event.target as Node))
      return
    event.preventDefault()
    event.stopPropagation()
    setOpen(false)
    button.current?.focus()
  }

  if (!count) return null

  return (
    <div
      data-waiting-line=""
      onKeyDown={close}
      className="mb-1.5 overflow-hidden rounded-[10px] border border-line-control bg-surface-raised"
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className="flex h-[38px] w-full cursor-pointer items-center gap-2 bg-state-selected px-3.5 text-start text-[14px] font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
      >
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-status-attention" />
        <span role="status" className="min-w-0 flex-1 truncate">
          {count === 1 ? t('1 waits for your answer') : t('{n} wait for your answer', { n: count })}
        </span>
        <ChevronUp
          aria-hidden
          className={clsx(
            'size-4 shrink-0 text-tertiary transition-transform motion-reduce:transition-none',
            open && 'rotate-180',
          )}
        />
      </button>
      {open && (
        <ul id={listId} className="flex max-h-[50vh] flex-col overflow-y-auto p-1.5">
          {proposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              teamId={teamId}
              refresh={refresh}
              onOpenSession={onOpenConversation}
            />
          ))}
          {entries.map((entry) => (
            <ColumnEntry
              key={entry.key}
              entry={entry}
              waiting
              finished={false}
              teamId={teamId}
              names={state.names}
              questionFor={state.questionFor}
              refresh={refresh}
              onOpenConversation={onOpenConversation}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
