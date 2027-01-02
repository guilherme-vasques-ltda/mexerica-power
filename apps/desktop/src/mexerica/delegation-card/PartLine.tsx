import clsx from 'clsx'

import { AgentAvatar } from '../../components/agent/AgentAvatar'

import { useQuietText } from '../work-tree/quietWork'
import { useMinute } from '../work-tree/useMinute'

import { PART_STATUSES, wordTone } from './partStatusView'
import { ProgressWheel } from './ProgressWheel'

import type { PartStatus } from './delegation'
import type { ReactNode } from 'react'

const ROW = 'flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-start'

/** A line of a card that follows work: how the part stands, what it is and who does it. */
export function PartLine({
  status,
  stepIndex,
  ends,
  title,
  reason,
  sessionId,
  standing,
  who,
  onOpen,
  action,
  below,
}: {
  status: PartStatus
  stepIndex?: number
  /** The statuses under a part that was split too, drawn as its slice. */
  ends?: readonly PartStatus[]
  title: string
  reason?: string
  /** The work behind it, to say when it has shown nothing new for a while. */
  sessionId?: string
  standing: ReactNode
  who: { id: string; name?: string; avatar?: string; avatarBackground?: string }
  onOpen?: () => void
  /** A button beside the line; null keeps its place, so the lines of one card stay aligned. */
  action?: ReactNode
  /** What that button opened. */
  below?: ReactNode
}) {
  const { Icon, tone } = PART_STATUSES[status]
  const moving = status === 'running'
  const quiet = useQuietText(moving && !ends ? sessionId : undefined, useMinute())
  const note = reason ?? quiet
  const content = (
    <>
      {ends ? (
        <ProgressWheel statuses={ends} className="-mx-px size-[18px]" />
      ) : (
        <Icon
          aria-hidden
          className={clsx('size-4 shrink-0', tone, moving && 'motion-safe:animate-spin')}
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col @[30rem]:flex-row @[30rem]:items-center @[30rem]:gap-3">
        <span className="min-w-0 flex-1">
          <span
            className={clsx(
              'block break-words text-[13.5px] leading-snug',
              moving || status === 'waiting' ? 'font-semibold text-main' : 'text-primary',
            )}
          >
            {title}
          </span>
          {note && <span className="block break-words text-[12px] text-secondary">{note}</span>}
        </span>
        <span className={clsx('shrink-0 text-[12.5px]', wordTone(status))}>{standing}</span>
      </span>
      <span className="flex max-w-32 shrink-0 items-center justify-end gap-2 @[30rem]:w-28">
        {who.name && (
          <span className="sr-only truncate text-[12.5px] text-secondary @[30rem]:not-sr-only @[30rem]:truncate">
            {who.name}
          </span>
        )}
        <AgentAvatar
          agentId={who.id}
          avatar={who.avatar}
          avatarBackground={who.avatarBackground}
          size={24}
          showBadge={false}
          still
        />
      </span>
    </>
  )

  return (
    <li data-request-step={stepIndex} tabIndex={stepIndex === undefined ? undefined : -1}>
      <div className="flex items-center gap-1">
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className={clsx(
              ROW,
              'cursor-pointer outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
            )}
          >
            {content}
          </button>
        ) : (
          <div className={ROW}>{content}</div>
        )}
        {action !== undefined && <span className="flex w-6 shrink-0">{action}</span>}
      </div>
      {below}
    </li>
  )
}
