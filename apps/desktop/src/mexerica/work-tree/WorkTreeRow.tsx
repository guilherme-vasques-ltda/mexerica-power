import { clsx } from 'clsx'
import { ChevronRight } from 'lucide-react'
import { useRef, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { focusRingClass } from '../../components/agent/summary/ChatSummaryRows'
import { t } from '../../i18n'
import { DetailsPopover } from '../work-executor/DetailsPopover'
import { executionLine } from '../work-executor/executionLine'

import { WorkStatusNote } from './WorkStatusNote'
import { workStatusLabel } from './workStatusView'

import type { WorkRow } from './tree'

/** Deeper rows keep this indent, so a narrow panel still has room for them. */
const INDENTED_LEVELS = 6

export function WorkTreeRow({
  row,
  tabbable,
  onOpen,
  onToggle,
  onFocus,
}: {
  row: WorkRow
  tabbable: boolean
  onOpen: () => void
  onToggle: () => void
  onFocus: () => void
}) {
  const { conversation, state, depth, hasChildren, expanded } = row
  const title = conversation.title || conversation.firstMessage || t('Untitled task')
  const folded = hasChildren && !expanded ? row.inside : undefined
  const inside = folded && t('Inside: {status}', { status: workStatusLabel(folded) })
  const execution = conversation.workExecution
  const line = executionLine(execution, conversation.runtimeLabel)
  const hint = execution && t('Shift+F10 for details')
  const item = useRef<HTMLButtonElement>(null)
  const [details, setDetails] = useState(false)

  return (
    <div
      role="none"
      className="flex min-w-0 items-center gap-1"
      style={{ paddingInlineStart: (Math.min(depth, INDENTED_LEVELS) - 1) * 12 }}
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
          className="relative flex size-4 shrink-0 items-center justify-center rounded text-tertiary before:absolute before:-inset-1 hover:bg-state-hover"
        >
          <ChevronRight className={clsx('size-3.5', expanded ? 'rotate-90' : 'rtl:rotate-180')} />
        </button>
      ) : (
        <span aria-hidden className="size-4 shrink-0" />
      )}
      <button
        ref={item}
        type="button"
        role="treeitem"
        aria-level={depth}
        aria-setsize={row.setSize}
        aria-posinset={row.position}
        aria-expanded={hasChildren ? expanded : undefined}
        aria-label={[title, workStatusLabel(state), inside, line, hint].filter(Boolean).join(', ')}
        onKeyDown={(event) => {
          if (!execution) return
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
          event.preventDefault()
          setDetails(true)
        }}
        tabIndex={tabbable ? 0 : -1}
        title={title}
        onClick={onOpen}
        onFocus={onFocus}
        className={`flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-start text-[13px] text-main hover:bg-state-hover ${focusRingClass}`}
      >
        <AgentAvatar
          agentId={conversation.sessionId}
          avatar={conversation.avatar}
          avatarBackground={conversation.avatarBackground}
          provider={conversation.agentRuntime}
          size={16}
        />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
          <span className="flex min-w-0 flex-1 basis-28 flex-col">
            <span dir="auto" className="truncate text-start">
              {title}
            </span>
            {line && (
              <span
                dir="auto"
                title={line}
                className="break-words text-start text-[11px] text-tertiary"
              >
                {line}
              </span>
            )}
            {inside && <span className="break-words text-[11px] text-tertiary">{inside}</span>}
          </span>
          <WorkStatusNote status={state} />
        </span>
      </button>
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
    </div>
  )
}
