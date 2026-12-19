// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'

import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'

import { contextUsageIsPartial, contextUsageRows, currentContextUsage } from './contextUsage'

import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { ContextControl, ContextUsageReading, ContextUsageRow } from './contextUsage'

export type ChatContextUsage = ContextUsageReading

export function ComposerContext({
  runtimeState,
  modelControl,
}: {
  runtimeState?: RuntimeExecution
  modelControl: ContextControl
}) {
  return <ChatContextStatus usage={currentContextUsage(runtimeState, modelControl)} />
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

export function ChatContextStatus({ usage }: { usage?: ChatContextUsage | null } = {}) {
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
  const used = t('{percent}% of the conversation space used', { percent: Math.round(share) })
  const remaining = t('{left} left of {limit}.', {
    left: (usage.limitTokens - usage.usedTokens).toLocaleString(locale),
    limit: usage.limitTokens.toLocaleString(locale),
  })
  const tokens = t('{tokens} tokens', {
    tokens: `${compact.format(usage.usedTokens)} / ${compact.format(usage.limitTokens)}`,
  })

  return (
    <Popover.Root>
      <Popover.Trigger
        render={
          <IconButton
            label={tokens}
            aria-label={`${used} · ${tokens} · ${remaining}`}
            className="ml-auto text-secondary"
            icon={
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="-rotate-90"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="8" cy="8" r="6" opacity="0.22" />
                <circle
                  cx="8"
                  cy="8"
                  r="6"
                  pathLength="100"
                  strokeDasharray={`${String(share)} 100`}
                />
              </svg>
            }
          />
        }
      />
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-floating"
        >
          <Popover.Popup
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

const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
