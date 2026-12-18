// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Inspired by BackgroundWorkDetails.tsx from pingdotgg/t3code (MIT License).
import clsx from 'clsx'
import { ArrowUpRight, ChevronRight, Layers, Terminal } from 'lucide-react'
import { useId, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { t } from '../../i18n'

import { formatElapsedLabel } from './backgroundWorkModel'

import type { BackgroundCommandItem, BackgroundSubTaskItem } from './backgroundWorkModel'
import type { SubAgentState } from '../../lib/subAgentState'

export const FOCUS_RING =
  'outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus'

function statusBadgeOf(state: SubAgentState) {
  if (state === 'waiting') {
    return <span className="shrink-0 text-[12px] text-warning">{t('Waiting for you')}</span>
  }
  if (state === 'running') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-tertiary">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
        {t('Running')}
      </span>
    )
  }

  return <span className="shrink-0 text-[12px] text-tertiary">{t('Done')}</span>
}

export function SubTaskRow({
  item,
  onOpen,
}: {
  item: BackgroundSubTaskItem
  onOpen?: (sessionId: string) => void
}) {
  const elapsed = formatElapsedLabel(item.elapsedSeconds)
  const statusNode = statusBadgeOf(item.state)

  const content = (
    <>
      <AgentAvatar
        agentId={item.agentId}
        avatar={item.avatar}
        avatarBackground={item.avatarBackground}
        provider={item.provider}
        runtimeId={item.runtimeId}
        size={16}
        looping={item.state === 'running'}
        showBadge={false}
      />
      <span className="min-w-0 flex-1 truncate text-[13px] text-primary">{item.title}</span>
      {elapsed && (
        <span className="shrink-0 text-[11px] tabular-nums text-tertiary">{elapsed}</span>
      )}
      {statusNode}
      {onOpen && (
        <ArrowUpRight
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 text-tertiary transition-colors group-hover:text-primary motion-reduce:transition-none"
        />
      )}
    </>
  )

  if (!onOpen) {
    return (
      <div
        data-bg-item={item.id}
        className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5"
      >
        {content}
      </div>
    )
  }

  return (
    <button
      type="button"
      data-bg-item={item.id}
      aria-label={`${t('Open task')}: ${item.title}`}
      onClick={() => onOpen(item.sessionId)}
      className={clsx(
        'group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-state-hover motion-reduce:transition-none',
        FOCUS_RING,
      )}
    >
      {content}
    </button>
  )
}

export function CommandRow({ item }: { item: BackgroundCommandItem }) {
  const [expanded, setExpanded] = useState(false)
  const [showFull, setShowFull] = useState(false)
  const outputId = useId()
  const Icon = item.kind === 'task' ? Layers : Terminal
  const hasOutput = item.fullOutput.length > 0
  const displayedOutput = showFull ? item.fullOutput : item.outputPreview

  return (
    <div data-bg-item={item.id} className="min-w-0">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={outputId}
        onClick={() => setExpanded((prev) => !prev)}
        className={clsx(
          'flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-state-hover motion-reduce:transition-none',
          FOCUS_RING,
        )}
      >
        <ChevronRight
          aria-hidden="true"
          className={clsx(
            'h-3.5 w-3.5 shrink-0 text-tertiary transition-transform motion-reduce:transition-none',
            expanded && 'rotate-90',
          )}
        />
        <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-tertiary" />
        <span
          className={clsx(
            'min-w-0 flex-1 truncate text-primary',
            item.kind === 'command' ? 'font-mono text-[12px]' : 'text-[13px]',
          )}
        >
          {item.label}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-tertiary">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
          {t('Running')}
        </span>
      </button>
      {expanded && (
        <div
          id={outputId}
          className="mx-2 mb-1.5 mt-0.5 rounded-lg bg-surface-muted/60 px-2.5 py-2"
        >
          {hasOutput ? (
            <>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-secondary">
                {displayedOutput}
              </pre>
              {item.outputTruncated && (
                <button
                  type="button"
                  onClick={() => setShowFull((prev) => !prev)}
                  className={clsx(
                    'mt-1.5 rounded px-1 py-0.5 text-[11px] font-medium text-tertiary transition-colors hover:text-primary motion-reduce:transition-none',
                    FOCUS_RING,
                  )}
                >
                  {showFull ? t('Show less') : t('Show full output')}
                </button>
              )}
            </>
          ) : (
            <p className="text-[12px] text-tertiary">{t('No output yet.')}</p>
          )}
        </div>
      )}
    </div>
  )
}
