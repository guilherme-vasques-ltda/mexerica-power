// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'

import { CircleDashed } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { Tooltip } from '../../components/ui/tooltip'
import { locale, t } from '../../i18n'
import { runtimeStateOf, subscribeRuntimeStates } from '../../lib/agentRuntimeStates'
import { BergaMenuEntry } from '../berga/screen/menuEntries'

import { contextUsageIsPartial, contextUsageRows, currentContextUsage } from './contextUsage'

import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { ContextControl, ContextUsageReading, ContextUsageRow } from './contextUsage'
import type { RefObject } from 'react'

export type ChatContextUsage = ContextUsageReading

export function ComposerContext({
  runtimeState,
  sessionId,
  modelControl,
  menuAnchor,
}: {
  sessionId?: string
  runtimeState?: RuntimeExecution
  modelControl: ContextControl
  /** Berga's new screen: a row of the AI menu, and nothing while there is no number. */
  menuAnchor?: RefObject<HTMLElement | null>
}) {
  // Direct Bot chats publish readings separately from the composer's send state.
  const current = () => runtimeState ?? runtimeStateOf(sessionId)
  const reading = useSyncExternalStore(subscribeRuntimeStates, current, current)
  const usage = currentContextUsage(reading, modelControl)

  if (menuAnchor && !usage) return null

  return usage ? (
    <ChatContextStatus usage={usage} menuAnchor={menuAnchor} />
  ) : (
    <span
      title={t('Conversation usage')}
      className="ms-auto flex min-w-0 items-center gap-1 px-1 text-tertiary"
    >
      <span className="truncate">{t('Context')}</span>
      <span className="truncate">{t('Unavailable')}</span>
    </span>
  )
}

function rowLabel(id: ContextUsageRow['id']) {
  switch (id) {
    case 'total':
      return t('Total used')
    case 'freshTokens':
      return t('Read for the first time')
    case 'cacheReadTokens':
      return t('Reread from the conversation')
    case 'cacheWriteTokens':
      return t('Saved for the next reply')
    case 'outputTokens':
      return t('Written in the last reply')
  }
}

export function ChatContextStatus({
  usage,
  menuAnchor,
}: { usage?: ChatContextUsage | null; menuAnchor?: RefObject<HTMLElement | null> } = {}) {
  const [open, setOpen] = useState(false)

  if (
    !usage ||
    !Number.isFinite(usage.usedTokens) ||
    !Number.isFinite(usage.limitTokens) ||
    usage.usedTokens < 0 ||
    usage.usedTokens > usage.limitTokens ||
    usage.limitTokens <= 0
  )
    return null

  const share = (usage.usedTokens / usage.limitTokens) * 100
  const percent = Math.round(share)
  const left = (usage.limitTokens - usage.usedTokens).toLocaleString(locale)
  const limit = usage.limitTokens.toLocaleString(locale)
  const used = t('{percent}% of the conversation space used', { percent })
  const remaining = t('{left} left of {limit}.', { left, limit })
  const summary = t('{percent}% of the conversation space used. {left} left of {limit}.', {
    percent,
    left,
    limit,
  })

  const chip = menuAnchor ? (
    <BergaMenuEntry
      id="context"
      label={used}
      hint={remaining}
      icon={<CircleDashed aria-hidden className="size-3.5" />}
      onSelect={() => setOpen(true)}
    />
  ) : null

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {chip ?? (
        <Tooltip
          content={summary}
          trigger={
            <Popover.Trigger
              render={
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={summary}
                  className="ms-auto h-7 shrink-0 @[380px]:text-[13px] gap-1 rounded-md px-1 tabular-nums aria-expanded:bg-state-selected"
                />
              }
            />
          }
        >
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className="size-3.5 -rotate-90"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="8" cy="8" r="6" opacity="0.22" />
            <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={`${String(share)} 100`} />
          </svg>
          <span className="hidden @[380px]:inline">{t('Context')}</span>
          {new Intl.NumberFormat(locale, { style: 'percent' }).format(percent / 100)}
        </Tooltip>
      )}
      <Popover.Portal>
        <Popover.Positioner
          anchor={menuAnchor}
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-floating"
        >
          <Popover.Popup
            finalFocus={menuAnchor}
            aria-label={t('Conversation usage')}
            style={{ transformOrigin: 'var(--transform-origin)' }}
            className="t-dropdown is-open w-72 max-w-[calc(100vw-24px)] rounded-lg border border-line-control/60 bg-surface-raised p-3 shadow-[shadow:var(--surface-shadow)] outline-none"
          >
            <ContextUsageDetail usage={usage} used={used} remaining={remaining} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function ContextUsageDetail({
  usage,
  used,
  remaining,
}: {
  usage: ChatContextUsage
  used: string
  remaining: string
}) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-[13px] font-medium text-primary">{used}</p>
        <p className="text-xs leading-5 text-secondary">{remaining}</p>
      </div>
      <dl className="space-y-1 text-xs">
        {contextUsageRows(usage, locale).map((row) => (
          <div
            key={row.id}
            className={`flex items-baseline justify-between gap-3 ${
              row.id === 'total' ? 'font-medium text-primary' : 'font-normal text-secondary'
            }`}
          >
            <dt>{rowLabel(row.id)}</dt>
            <dd className="tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
      {contextUsageIsPartial(usage) && (
        <p className="text-xs text-tertiary">
          {t('This provider does not report the other details.')}
        </p>
      )}
    </div>
  )
}
