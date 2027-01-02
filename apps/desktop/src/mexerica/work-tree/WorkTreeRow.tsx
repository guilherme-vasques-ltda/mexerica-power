import { clsx } from 'clsx'
import { ChevronRight, Cloud, Play, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { focusRingClass } from '../../components/agent/summary/ChatSummaryRows'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { PART_STATUSES } from '../delegation-card/partStatusView'
import { ProgressWheel } from '../delegation-card/ProgressWheel'
import { DetailsPopover } from '../work-executor/DetailsPopover'
import { executionLine } from '../work-executor/executionLine'

import { BranchSummary } from './BranchSummary'
import { useQuietText } from './quietWork'
import { workAge } from './workAge'
import { WorkNeed } from './WorkNeed'

import type { PartStatus } from '../delegation-card/delegation'
import type { WorkTreeActions } from './actions'
import type { WorkRow } from './tree'
import type { ReactNode } from 'react'

const STEP = 18
/** Deeper rows keep this indent, so a narrow panel still has room for them. */
const INDENTED_LEVELS = 6

/** Said on the row's second line; the others are said by the time, or where the time would be. */
const IN_WORDS = new Set<PartStatus>(['review', 'unconfirmed', 'blocked'])
const IN_PLACE_OF_TIME = new Set<PartStatus>(['queued', 'paused', 'stopped', 'skipped'])

const titleOf = ({ conversation, finished }: WorkRow) => {
  if (finished) return finished === 1 ? t('1 done') : t('{count} done|tasks', { count: finished })

  return conversation.title || conversation.firstMessage || t('Untitled task')
}

function Mark({ row }: { row: WorkRow }) {
  if (row.finished) return null
  if (row.hasChildren)
    return <ProgressWheel statuses={row.ends ?? [row.state]} className="size-[18px]" />
  const { Icon, tone, label } = PART_STATUSES[row.state]

  return (
    <span title={label()} className="flex w-[18px] shrink-0 justify-center">
      <Icon
        aria-hidden
        className={clsx('size-4', tone, row.state === 'running' && 'motion-safe:animate-spin')}
      />
    </span>
  )
}

export function WorkTreeRow({
  row,
  tabbable,
  selected = false,
  now,
  actions,
  onOpen,
  onToggle,
  onFocus,
}: {
  row: WorkRow
  tabbable: boolean
  selected?: boolean
  now: number
  actions?: WorkTreeActions
  onOpen: () => void
  onToggle: () => void
  onFocus: () => void
}) {
  const { conversation, state, depth, hasChildren, expanded, ends = [state], face } = row
  const title = titleOf(row)
  const { label } = PART_STATUSES[state]
  const doneInside = ends.filter((status) => status === 'done').length
  const over = state === 'done' && doneInside === ends.length
  const inside =
    hasChildren && !expanded && row.inside
      ? t('Inside: {status}', { status: PART_STATUSES[row.inside].label() })
      : undefined
  const execution = conversation.workExecution
  const line = executionLine(execution, conversation.runtimeLabel)
  const quiet = useQuietText(
    state === 'running' && !hasChildren ? conversation.sessionId : undefined,
    now,
  )
  const differs = execution?.lastTurn?.comparison === 'different'
  const hint = execution && t('Shift+F10 for details')
  const item = useRef<HTMLButtonElement>(null)
  const [details, setDetails] = useState(false)
  const busy = actions?.busy(row) ?? false
  const wasBusy = useRef(false)

  // What was open under the row took the focus with it.
  useEffect(() => {
    if (wasBusy.current && !busy && document.activeElement === document.body) item.current?.focus()
    wasBusy.current = busy
  }, [busy])
  const indent = (Math.min(depth, INDENTED_LEVELS) - 1) * STEP
  const placed = [face && row.project && face.name, row.project].filter(Boolean).join(' · ')
  const free = actions && !row.finished && !busy ? actions : undefined
  const stops = free?.canStop(row) ?? false
  const resumes = state === 'stopped' && !hasChildren && (free?.canResume(row) ?? false)
  const swaps = stops || resumes
  const lines: ReactNode[] = [
    placed,
    hasChildren && !row.finished && (depth === 1 || !expanded) && row.inside && (
      <BranchSummary ends={ends} />
    ),
    IN_WORDS.has(state) && !hasChildren && label(),
    state === 'running' && !hasChildren && row.note,
    quiet,
    differs && line,
  ]
  const stopWords = hasChildren ? t('Stop everything in here') : t('Stop')
  const stopLabel = stops ? stopWords : t('Continue')
  let aside = IN_PLACE_OF_TIME.has(state) ? label() : workAge(conversation.lastActiveAt, now)

  if (hasChildren) aside = t('{done} of {total}', { done: doneInside, total: ends.length })
  // Its own part is over while what it handed on is not: how much is ready says more than Done.
  const standing = hasChildren && state === 'done' && !over ? aside : label()

  return (
    <div
      role="none"
      className={clsx(
        'group/work relative rounded-lg hover:bg-state-hover',
        selected && 'bg-surface-muted',
        depth === 1 && row.position > 1 && 'mt-1',
      )}
    >
      {Array.from({ length: indent / STEP }, (_, level) => (
        <span
          key={level}
          aria-hidden
          className="absolute -top-0.5 bottom-0 w-px bg-line-control"
          style={{ insetInlineStart: level * STEP + 10 }}
        />
      ))}
      <div
        role="none"
        className="relative flex min-w-0 items-center gap-1 pe-1"
        style={{ paddingInlineStart: indent }}
      >
        {hasChildren ? (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            data-toggle
            onClick={(event) => {
              const item = event.currentTarget.nextElementSibling as HTMLElement

              onToggle()
              // The arrow keys act on rows, so focus does not stay on the fold arrow.
              item.focus()
            }}
            className="relative flex size-5 shrink-0 items-center justify-center rounded text-tertiary before:absolute before:-inset-1 hover:bg-state-hover"
          >
            <ChevronRight
              className={clsx(
                'size-3.5 transition-transform motion-reduce:transition-none',
                expanded && 'rotate-90',
              )}
            />
          </button>
        ) : (
          <span aria-hidden className="size-5 shrink-0" />
        )}
        <button
          ref={item}
          type="button"
          role="treeitem"
          data-work={conversation.sessionId}
          aria-level={depth}
          aria-setsize={row.setSize}
          aria-posinset={row.position}
          aria-expanded={hasChildren ? expanded : undefined}
          aria-selected={selected}
          aria-label={[title, !row.finished && standing, inside, quiet, face?.name, line, hint]
            .filter(Boolean)
            .join(', ')}
          onKeyDown={(event) => {
            if (!execution) return
            if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
            event.preventDefault()
            setDetails(true)
          }}
          tabIndex={tabbable ? 0 : -1}
          title={title}
          onClick={row.finished ? onToggle : onOpen}
          onFocus={onFocus}
          className={`flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-start text-[13px] ${focusRingClass}`}
        >
          <Mark row={row} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              dir="auto"
              className={clsx(
                'line-clamp-2 break-words text-start leading-snug',
                hasChildren && depth === 1 && !row.finished && 'font-semibold',
                over || state === 'queued' || row.onTheWay ? 'text-secondary' : 'text-main',
              )}
            >
              {title}
            </span>
            {lines.filter(Boolean).map((content, index) => (
              <span
                key={index}
                dir="auto"
                title={content === line ? line : undefined}
                className="break-words text-start text-[11.5px] leading-snug text-tertiary"
              >
                {content}
              </span>
            ))}
          </span>
          {!row.finished && (
            <span className="flex shrink-0 items-center gap-2 text-[12px] tabular-nums text-tertiary">
              {'onCloud' in conversation && <Cloud aria-label="Na nuvem" className="size-3.5" />}
              <span
                className={clsx(
                  'min-w-[52px] text-end',
                  (swaps || execution) &&
                    'group-focus-within/work:invisible group-hover/work:invisible group-has-[[data-popup-open]]/work:invisible',
                )}
              >
                {aside}
              </span>
              <span title={face?.name}>
                <AgentAvatar
                  agentId={face?.id ?? conversation.sessionId}
                  avatar={face ? face.avatar : conversation.avatar}
                  avatarBackground={face ? face.avatarBackground : conversation.avatarBackground}
                  provider={conversation.agentRuntime}
                  size={20}
                  showBadge={false}
                />
              </span>
            </span>
          )}
        </button>
        {(swaps || execution) && (
          <span className="absolute inset-y-0 end-8 flex items-center opacity-0 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100 group-focus-within/work:opacity-100 group-hover/work:opacity-100">
            {execution && (
              <DetailsPopover
                title={title}
                execution={execution}
                open={details}
                row={item}
                onOpenChange={setDetails}
                onOpenStep={() => {
                  setDetails(false)
                  onOpen()
                }}
              />
            )}
            {free && swaps && (
              <IconButton
                size="sm"
                tabIndex={tabbable ? 0 : -1}
                icon={stops ? <Square /> : <Play />}
                label={stopLabel}
                onClick={() => (stops ? free.onStop(row) : free.onResume(row))}
              />
            )}
          </span>
        )}
      </div>
      <div role="none" style={{ paddingInlineStart: indent }}>
        {actions && <WorkNeed row={row} tabbable={tabbable} actions={actions} />}
        {actions?.below(row)}
      </div>
    </div>
  )
}
