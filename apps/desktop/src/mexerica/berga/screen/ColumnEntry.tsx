import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'

import { AgentAvatar } from '../../../components/agent/AgentAvatar'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { isToolApprovalRow } from '../../../views/inbox/inboxItems'
import { mexeriquinhaArt } from '../../mexeriquinhas'
import { LazyWorkQuestion } from '../../work-tree/LazyWorkQuestion'
import { PauseStatus, RequestActions } from '../RequestActions'

import { ColumnSteps } from './ColumnSteps'
import { entryView } from './entry-view'

import type { InboxQuestion } from '../../../views/inbox/inboxItems'
import type { useTower } from '../useTower'
import type { Entry } from './sections'

/** One piece of work: who does it and how far it is, its steps on a click, its question in place. */
export function ColumnEntry({
  entry,
  waiting,
  finished,
  teamId,
  names,
  questionFor,
  refresh,
  onOpenConversation,
}: {
  entry: Entry
  waiting: boolean
  /** Under "Ready today" the heading already says how far it is. */
  finished: boolean
  teamId: string
  names: ReadonlyMap<string, string>
  questionFor: ReturnType<typeof useTower>['questionFor']
  refresh: () => Promise<unknown>
  onOpenConversation: (sessionId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const { request, row } = entry
  const { title, who, botId, progress, why } = entryView(entry, names)
  const conversation = request ? request.originSessionId : row.sessionId
  const asked = row
    ? [row]
    : request.steps.flatMap(({ sessionId }) => (sessionId ? [{ sessionId }] : []))
  let question: InboxQuestion | undefined

  if (waiting) question = asked.map(questionFor).find(Boolean)
  const answerable = question && !isToolApprovalRow(question) ? question : undefined

  return (
    <li data-column-entry={entry.key}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen(!open)}
        className="group grid w-full cursor-pointer grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-start outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        <AgentAvatar
          agentId={botId ?? conversation}
          avatar={botId ? mexeriquinhaArt(botId) : undefined}
          face={Boolean(botId)}
          size={30}
          showBadge={false}
          still
        />
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold text-primary">{title}</span>
          <span className="block truncate text-[13px] leading-[18px] text-secondary">{who}</span>
          {/* Opened, the step that stopped says it. */}
          {why && !open && (
            <span className="block break-words text-[12px] leading-[17px] text-secondary">
              {why}
            </span>
          )}
        </span>
        <span className="flex items-center gap-1 text-[13px] tabular-nums">
          {!finished && !(waiting && row) && (
            <span className={request ? 'font-semibold text-primary' : 'text-secondary'}>
              {progress}
            </span>
          )}
          <ChevronDown
            aria-hidden
            className="hidden size-3.5 text-tertiary group-hover:block group-aria-expanded:block group-aria-expanded:rotate-180"
          />
        </span>
      </button>
      {waiting && (
        <div className="pe-2.5 ps-[50px]">
          {answerable ? (
            <LazyWorkQuestion
              teamId={teamId}
              conversation={answerable.conversation}
              inputRequest={answerable.request}
              bare
            />
          ) : (
            <Button
              size="sm"
              variant="secondary"
              className="mb-2"
              onClick={() => onOpenConversation(question?.conversation.sessionId ?? conversation)}
            >
              {t('Reply')}
            </Button>
          )}
        </div>
      )}
      {open && (
        <div id={detailsId} className="flex flex-col gap-2 pb-3 pe-2.5 ps-4">
          {request && <ColumnSteps steps={request.steps} names={names} />}
          {request && <PauseStatus request={request} />}
          <div className="flex flex-wrap items-center gap-1.5 ps-4">
            <Button size="sm" variant="ghost" onClick={() => onOpenConversation(conversation)}>
              {t('Open conversation')}
            </Button>
            {request && (
              <RequestActions
                key={`${request.id}:${String(request.pause?.revision)}`}
                request={request}
                teamId={teamId}
                refresh={refresh}
              />
            )}
          </div>
        </div>
      )}
    </li>
  )
}
