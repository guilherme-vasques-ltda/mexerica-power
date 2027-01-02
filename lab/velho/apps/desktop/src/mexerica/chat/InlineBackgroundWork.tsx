// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Inspired by BackgroundWorkDetails.tsx from pingdotgg/t3code (MIT License).
import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { LoadingText } from '../../components/agent/panel/partChrome'
import { agentSessionUrl } from '../../components/agent/sessionUrl'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { t } from '../../i18n'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { runtimeIsExecuting } from '../../lib/runtimeExecution'
import { BergaTyping } from '../berga/BergaSpeech'
import { TaskWaitingNotices } from '../slow-start/TaskWaitingNotices'

import {
  buildBackgroundWorkModel,
  commandItemsOf,
  formatBackgroundSummary,
  INLINE_VISIBLE_LIMIT,
} from './backgroundWorkModel'
import { BotMotion } from './BotMotion'
import { CommandRow, FOCUS_RING, SubTaskRow } from './InlineBackgroundWorkRows'

import type { AgentConversation } from '../../api/agent-types'
import type { Tab } from '../../components/agent/panel/model'
import type { KeyboardEvent } from 'react'

const EMPTY_CONVERSATIONS: readonly AgentConversation[] = []

function StatusText({
  label,
  sendingFeedback,
  runtime,
  liveRegion,
}: {
  label: string
  sendingFeedback: boolean
  runtime: Tab['runtimeState']
  liveRegion: boolean
}) {
  const role = liveRegion ? 'status' : undefined

  if (sendingFeedback) {
    return (
      <span role={role} className="text-tertiary">
        {label}
      </span>
    )
  }
  if (runtimeIsExecuting(runtime)) {
    const asking = runtime?.requests?.some((request) => request.kind !== 'client-tool')
    const thinking = runtime?.phase === 'thinking'

    return (
      <span className="inline-flex max-w-full items-center gap-1.5 align-middle">
        <BotMotion state={asking ? 'asking' : thinking ? 'thinking' : 'working'} />
        {asking ? (
          <span className="truncate">{label}</span>
        ) : (
          <LoadingText className="truncate">{label}</LoadingText>
        )}
      </span>
    )
  }

  return <span role={role}>{label}</span>
}

function InlineBackgroundWorkInner({
  tab,
  teamId,
  conversations,
  statusLabel,
  sendingFeedback,
  now,
  onOpenNuphosLink,
}: {
  tab: Tab
  teamId: string | undefined
  conversations: readonly AgentConversation[]
  statusLabel: string | null
  sendingFeedback: boolean
  now: number
  onOpenNuphosLink?: (url: string) => void
}) {
  const runtimeStates = useAgentRuntimeStates()
  const [open, setOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [clock, setClock] = useState(() => Date.now())
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  // Wall-clock tick only while expanded with active work; never double-counts `now`.
  const effectiveNow = Math.max(now, clock)

  const conversationLists = useMemo(
    () => (conversations.length > 0 ? [conversations] : []),
    [conversations],
  )

  const commands = useMemo(() => commandItemsOf(tab.runtimeState), [tab.runtimeState])

  const model = useMemo(
    () =>
      buildBackgroundWorkModel({
        sessionId: tab.sessionId,
        conversations: conversationLists,
        runtimeStates,
        commands,
        now: effectiveNow,
      }),
    [tab.sessionId, conversationLists, runtimeStates, commands, effectiveNow],
  )

  useEffect(() => {
    if (!open || !model.hasActive) return
    const id = setInterval(() => setClock(Date.now()), 1000)

    return () => clearInterval(id)
  }, [open, model.hasActive])

  if (tab.agentSetupRequired) return null

  // No background tasks: keep the exact plain status line (or nothing when idle).
  if (!model.hasItems) {
    if (!statusLabel) return null

    return (
      <BergaTyping tab={tab} className="flex items-center gap-2 text-[13px]">
        <StatusText
          label={statusLabel}
          sendingFeedback={sendingFeedback}
          runtime={tab.runtimeState}
          liveRegion
        />
      </BergaTyping>
    )
  }

  // Don't clutter an idle chat with only recently finished sub-tasks.
  if (!model.hasActive && !statusLabel) return null

  const summary = formatBackgroundSummary(model.activeCount, model.doneCount, model.waitingCount)
  const primaryLabel = statusLabel ?? t('Background tasks')
  const visibleItems = showAll ? model.items : model.items.slice(0, INLINE_VISIBLE_LIMIT)
  const hiddenCount = model.items.length - visibleItems.length

  const handleOpenSubTask =
    teamId && onOpenNuphosLink
      ? (sessionId: string) => onOpenNuphosLink(agentSessionUrl(teamId, sessionId))
      : undefined

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    setOpen(false)
    triggerRef.current?.focus()
  }

  const handleToggle = () => {
    if (!open) setClock(Date.now())
    setOpen((prev) => !prev)
  }

  return (
    <div onKeyDown={handleKeyDown} className="min-w-0">
      <span className="sr-only" role="status" aria-live="polite">
        {primaryLabel}
      </span>
      <BergaTyping tab={tab} className="flex min-w-0 items-center gap-2 text-[13px]">
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={handleToggle}
          className={clsx(
            'inline-flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 text-left transition-colors hover:bg-state-hover motion-reduce:transition-none',
            FOCUS_RING,
          )}
        >
          <ChevronRight
            aria-hidden="true"
            className={clsx(
              'h-3.5 w-3.5 shrink-0 text-tertiary transition-transform motion-reduce:transition-none',
              open && 'rotate-90',
            )}
          />
          <span className="min-w-0 truncate">
            <StatusText
              label={primaryLabel}
              sendingFeedback={sendingFeedback}
              runtime={tab.runtimeState}
              liveRegion={false}
            />
          </span>
          {summary && (
            <span className="shrink-0 text-[12px] tabular-nums text-tertiary">{summary}</span>
          )}
        </button>
      </BergaTyping>
      {open && (
        <div
          id={panelId}
          role="region"
          aria-label={t('Background tasks')}
          className="scrollbar-thin mt-2 max-h-72 overflow-y-auto rounded-xl border border-line-control bg-surface-raised/60 p-1.5"
        >
          <div className="flex flex-col gap-0.5">
            {visibleItems.map((item) =>
              item.kind === 'subtask' ? (
                <SubTaskRow key={item.id} item={item} onOpen={handleOpenSubTask} />
              ) : (
                <CommandRow key={item.id} item={item} />
              ),
            )}
          </div>
          {model.items.length > INLINE_VISIBLE_LIMIT && (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className={clsx(
                'mt-1 w-full rounded-lg px-2 py-1 text-left text-[12px] font-medium text-tertiary transition-colors hover:bg-state-hover hover:text-primary motion-reduce:transition-none',
                FOCUS_RING,
              )}
            >
              {showAll ? t('Show less') : t('Show {count} more', { count: hiddenCount })}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function InlineBackgroundWorkWithTeam(
  props: Omit<Parameters<typeof InlineBackgroundWorkInner>[0], 'conversations'> & {
    teamId: string
  },
) {
  const conversations = useAgentSessions(props.teamId).data ?? EMPTY_CONVERSATIONS

  return <InlineBackgroundWorkInner {...props} conversations={conversations} />
}

/**
 * Status line under the conversation that expands inline to reveal active and
 * recently finished sub-tasks plus running background commands/tasks.
 */
export function InlineBackgroundWork(
  props: Omit<Parameters<typeof InlineBackgroundWorkInner>[0], 'conversations'>,
) {
  const { tab, teamId, statusLabel, sendingFeedback } = props

  return (
    <>
      {teamId ? (
        <InlineBackgroundWorkWithTeam {...props} teamId={teamId} />
      ) : (
        <InlineBackgroundWorkInner {...props} conversations={EMPTY_CONVERSATIONS} />
      )}
      <TaskWaitingNotices {...{ tab, statusLabel, sendingFeedback }} />
    </>
  )
}
