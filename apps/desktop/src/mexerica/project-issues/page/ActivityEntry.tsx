// A line of the timeline: a change, a comment, a pull request or a result of a Task.
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../../components/agent/AgentAvatar'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { useBoard } from '../context'
import { PersonMark } from '../marks'

import { AgentChip, CommentCard } from './CommentCard'
import { changeText, groupText, when } from './words'
import { PullLine } from './PullLine'

import type { Person } from '../../../../shared/mexerica/project-issues/model'
import type { Entry } from './timeline'
import type { ReactNode } from 'react'

function Line({
  face,
  name,
  agent,
  at,
  text,
  children,
}: {
  face: ReactNode
  name: string
  agent: boolean
  at: string
  text: string
  children?: ReactNode
}) {
  return (
    <div className="flex gap-3 text-[13px] leading-relaxed text-secondary">
      <span className="flex h-[22px] w-[22px] shrink-0 justify-center">{face}</span>
      <div className="min-w-0 flex-1">
        <b className="font-semibold text-main">{name}</b> {agent && <AgentChip />} {text}{' '}
        <time dateTime={at} className="text-[12.5px] text-tertiary">
          {when(at)}
        </time>
        {children}
      </div>
    </div>
  )
}

function ChangeLine({ entry }: { entry: Extract<Entry, { kind: 'change' }> }) {
  const [open, setOpen] = useState(false)
  const single = entry.changes.length === 1

  return (
    <Line
      face={<PersonMark person={entry.actor} size={22} />}
      name={entry.actor?.name ?? t('Linear')}
      agent={entry.agent}
      at={entry.at}
      text={single ? changeText(entry.changes[0]) : groupText(entry.changes)}
    >
      {!single && (
        <>
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="ms-1"
          >
            {open ? t('Hide') : t('See {count}', { count: entry.changes.length })}
            <ChevronDown className={`h-3 w-3 ${open ? 'rotate-180' : ''}`} aria-hidden />
          </Button>
          {open && (
            <ul className="mt-1 grid gap-0.5">
              {entry.changes.map((change, index) => (
                <li key={index}>
                  {changeText(change)}{' '}
                  <time className="text-[12.5px] text-tertiary">{when(change.at)}</time>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Line>
  )
}

export function ActivityEntry({
  issueId,
  entry,
  people,
  onOpenTask,
}: {
  issueId: string
  entry: Entry
  people: Person[]
  onOpenTask?: (sessionId: string) => void
}) {
  const { bots } = useBoard()

  if (entry.kind === 'comment')
    return (
      <CommentCard
        issueId={issueId}
        comment={entry.comment}
        replies={entry.replies}
        people={people}
      />
    )
  if (entry.kind === 'change') return <ChangeLine entry={entry} />
  const { bot, title, sessionId } = entry.task
  const face = bot && (
    <AgentAvatar agentId={bot.id} {...bots.get(bot.id)} size={22} showBadge={false} />
  )

  return (
    <Line
      face={face}
      name={bot?.name ?? title}
      agent
      at={entry.at}
      text={entry.kind === 'pull' ? t('opened a pull request') : t('delivered a result')}
    >
      <div className="mt-1.5 rounded-xl border border-line-control bg-surface-raised px-2 py-1.5 text-main">
        {entry.kind === 'pull' ? (
          <PullLine pull={entry.pull} />
        ) : (
          <div className="flex items-start gap-2.5 px-1.5">
            <span className="min-w-0 flex-1">
              <strong className="block truncate font-semibold" dir="auto">
                {title}
              </strong>
              <small
                className="line-clamp-4 block whitespace-pre-wrap text-[12.5px] text-secondary"
                dir="auto"
              >
                {entry.summary}
              </small>
            </span>
            {onOpenTask && (
              <Button
                variant="secondary"
                size="sm"
                aria-label={t('Open the result')}
                onClick={() => onOpenTask(sessionId)}
              >
                {t('Open|verb')}
              </Button>
            )}
          </div>
        )}
      </div>
    </Line>
  )
}
