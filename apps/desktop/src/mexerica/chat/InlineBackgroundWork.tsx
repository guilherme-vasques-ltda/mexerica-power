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

import {
  buildBackgroundWorkModel,
  formatBackgroundSummary,
  INLINE_VISIBLE_LIMIT,
} from './backgroundWorkModel'
import { CommandRow, SubTaskRow } from './InlineBackgroundWorkRows'

import type { AgentConversation } from '../../api/agent-types'
import type { Tab } from '../../components/agent/panel/model'
import type { KeyboardEvent } from 'react'

const FOCUS_RING =
  'outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus'

const EMPTY_CONVERSATIONS: readonly AgentConversation[] = []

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
  const [elapsedTick, setElapsedTick] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  // Advance elapsed time relative to `now` only while expanded with active work.
  const effectiveNow = open ? now + elapsedTick * 1000 : now

  const conversationLists = useMemo(
    () => (conversations.length > 0 ? [conversations] : []),
    [conversations],
  )

  const model = useMemo(
    () =>
      buildBackgroundWorkModel({
        sessionId: tab.sessionId,
        conversations: conversationLists,
        runtimeStates,
        runtimeState: tab.runtimeState,
        now: effectiveNow,
      }),
    [tab.sessionId, conversationLists, runtimeStates, tab.runtimeState, effectiveNow],
  )

  useEffect(() => {
    if (!open || !model.hasActive) return
    const id = setInterval(() => setElapsedTick((prev) => prev + 1), 1000)

    return () => clearInterval(id)
  }, [open, model.hasActive])

  if (tab.agentSetupRequired) return null

  const renderStatusText = (label: string) => {
    if (sendingFeedback) {
      return (
        <span role="status" className="text-tertiary">
          {label}
        </span>
      )
    }
    if (runtimeIsExecuting(tab.runtimeState)) {
      return <LoadingText>{label}</LoadingText>
    }

    return <span role="status">{label}</span>
  }

  // No background tasks: keep the exact plain status line (or nothing when idle).
  if (!model.hasItems) {
    if (!statusLabel) return null

    return (
      <BergaTyping tab={tab} className="flex items-center gap-2 text-[13px]">
        {renderStatusText(statusLabel)}
      </BergaTyping>
    )
  }

  // Don't clutter an idle chat with only recently finished sub-tasks.
  if (!model.hasActive && !statusLabel) return null

  const summary = formatBackgroundSummary(model.activeCount, model.doneCount)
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

  return (
    <div onKeyDown={handleKeyDown} className="min-w-0">
      <BergaTyping tab={tab} className="flex min-w-0 items-center gap-2 text-[13px]">
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => {
            setOpen((prev) => {
              if (!prev) setElapsedTick(0)

              return !prev
            })
          }}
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
          <span className="min-w-0 truncate">{renderStatusText(primaryLabel)}</span>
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
  if (props.teamId) {
    return <InlineBackgroundWorkWithTeam {...props} teamId={props.teamId} />
  }

  return <InlineBackgroundWorkInner {...props} conversations={EMPTY_CONVERSATIONS} />
}
