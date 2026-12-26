// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import {
  Bot,
  CalendarDays,
  Link2,
  ListTodo,
  MessagesSquare,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { eventDotClasses } from '../../views/triggers/calendar/model'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { sourceName } from './calendarData'

import type { AgentConversation } from '../../api/agent-types'
import type { CalendarSource } from './calendarSources'

const icons = {
  bot: Bot,
  place: MessagesSquare,
  google: CalendarDays,
  feed: Link2,
  personal: ListTodo,
  other: Workflow,
}

export function SourceIcon({
  source,
  session,
  size = 18,
}: {
  size?: number
  source?: CalendarSource
  session?: AgentConversation
}) {
  if (source?.berga)
    return (
      <MexeriquinhaImage
        art="berga"
        state="livre"
        size={size}
        className="size-full object-contain"
      />
    )
  if (source?.kind === 'bot' && session?.avatar)
    return (
      <AgentAvatar
        agentId={session.sessionId}
        avatar={session.avatar}
        avatarBackground={session.avatarBackground}
        size={size}
        still
        showBadge={false}
      />
    )
  const Icon = icons[source?.kind ?? 'other']

  return <Icon aria-hidden strokeWidth={2} className="size-3.5" />
}

/** Shortcuts for the same filters in the full calendar sidebar. */
export function CalendarSourcesBar({
  sources,
  sessions,
  hidden,
  onChange,
  panelHidden,
  togglePanel,
}: {
  sources: CalendarSource[]
  sessions: ReadonlyMap<string, AgentConversation>
  hidden: ReadonlySet<string>
  onChange: (next: Set<string>) => void
  panelHidden: boolean
  togglePanel: () => void
}) {
  return (
    <div role="group" aria-label={t('Filters')} className="flex items-center gap-0.5">
      {panelHidden &&
        sources.slice(0, 4).map((source) => {
          const shown = !hidden.has(source.key)

          return (
            <IconButton
              key={source.key}
              aria-pressed={shown}
              label={sourceName(source)}
              className="hidden @3xl:inline-flex"
              icon={
                <span
                  aria-hidden
                  className={clsx(
                    'flex size-[22px] items-center justify-center rounded-md text-primary',
                    shown ? eventDotClasses(source.color, true) : 'bg-surface-sunken opacity-55',
                  )}
                >
                  <SourceIcon source={source} session={sessions.get(source.sessionId ?? '')} />
                </span>
              }
              onClick={() => {
                const next = new Set(hidden)

                if (shown) next.add(source.key)
                else next.delete(source.key)
                onChange(next)
              }}
            />
          )
        })}
      <IconButton
        label={panelHidden ? t('Show calendar sidebar') : t('Hide calendar sidebar')}
        aria-expanded={!panelHidden}
        aria-controls="automation-calendar-sidebar"
        icon={<SlidersHorizontal aria-hidden />}
        className={panelHidden ? 'text-secondary' : 'bg-state-selected text-primary'}
        onClick={togglePanel}
      />
    </div>
  )
}
