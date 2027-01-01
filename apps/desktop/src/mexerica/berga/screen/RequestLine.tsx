import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'

import { AgentAvatar } from '../../../components/agent/AgentAvatar'
import { t } from '../../../i18n'
import { partStatusOf } from '../../delegation-card/delegation'
import { ProgressWheel } from '../../delegation-card/ProgressWheel'
import { mexeriquinhaArt } from '../../mexeriquinhas'
import { requestStatusLabel } from '../labels'
import { requestDisplayStatus, requestPaused } from '../tower-model'

import { EntryDetails } from './EntryDetails'
import { entryView } from './entry-view'

import type { BergaRequest } from '../contract'

const STOPPED = new Set(['blocked', 'failed', 'unknown'])

/** The conversation of the step that needs the person, else the one moving, else the latest. */
function stepConversation({ steps, originSessionId }: BergaRequest): string {
  const opened = steps.filter((step) => step.sessionId)
  const current =
    opened.find((step) => partStatusOf(step) === 'waiting') ??
    opened.find((step) => partStatusOf(step) === 'running') ??
    opened.at(-1)

  return current?.sessionId ?? originSessionId
}

/** What the closed line ends with: words when it asks for the person or stopped, else how far. */
function lineState(request: BergaRequest, progress: string) {
  const status = requestDisplayStatus(request)

  if (status === 'attention' || request.steps.some((step) => partStatusOf(step) === 'waiting'))
    return { text: t('Waiting for you|column'), tone: 'text-status-attention' }
  if (STOPPED.has(status) || requestPaused(request))
    return { text: requestStatusLabel(request), tone: 'text-secondary' }

  return { text: progress, tone: 'text-primary' }
}

/** The request Berga handed out, as one line that opens into its steps. */
export function RequestLine({
  request,
  live,
  teamId,
  names,
  refresh,
  onOpenConversation,
}: {
  request: BergaRequest
  /** The tower still lists it: only then can it be paused or stopped. */
  live: boolean
  teamId: string
  names: ReadonlyMap<string, string>
  refresh: () => Promise<unknown>
  onOpenConversation?: (sessionId: string) => void
}) {
  const { title, who, botId, progress } = entryView({ key: request.id, at: '', request }, names)
  const state = lineState(request, progress)

  return (
    <Collapsible.Root
      data-request-line=""
      className="@container my-1 rounded-xl border border-line-control bg-surface-raised"
    >
      <Collapsible.Trigger className="group flex h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[11px] px-3.5 text-start outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus">
        <ProgressWheel statuses={request.steps.map(partStatusOf)} className="size-[18px]" />
        <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold text-main">
          {title}
        </span>
        <span className="flex min-w-0 shrink items-center gap-1.5">
          {botId && (
            <AgentAvatar
              agentId={botId}
              avatar={mexeriquinhaArt(botId)}
              size={20}
              showBadge={false}
              still
            />
          )}
          <span className="sr-only truncate text-[13px] text-secondary @[30rem]:not-sr-only @[30rem]:truncate">
            {who}
          </span>
        </span>
        <span className={clsx('shrink-0 text-[13px] font-semibold tabular-nums', state.tone)}>
          {state.text}
        </span>
        <ChevronDown
          aria-hidden
          className="size-3.5 shrink-0 text-tertiary transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
        />
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible">
        <div className="flex flex-col gap-2 pb-3 pe-3.5 ps-3.5">
          <EntryDetails
            request={live ? request : { ...request, canStop: false, pause: undefined }}
            teamId={teamId}
            names={names}
            refresh={refresh}
            onOpenConversation={
              onOpenConversation && (() => onOpenConversation(stepConversation(request)))
            }
          />
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
