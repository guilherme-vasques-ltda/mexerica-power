// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Tooltip } from '../../components/ui/tooltip'
import { locale, t } from '../../i18n'

import { currentContextUsage } from './contextUsage'

import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { ContextControl } from './contextUsage'

export type ChatContextUsage = {
  usedTokens: number
  limitTokens: number
}

export function ComposerContext({
  runtimeState,
  modelControl,
}: {
  runtimeState?: RuntimeExecution
  modelControl: ContextControl
}) {
  return <ChatContextStatus usage={currentContextUsage(runtimeState, modelControl)} />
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
  const used = t('{percent}% of context used', { percent: Math.round(share) })
  const remaining = t('{remaining} of {limit} tokens left after the last reply', {
    remaining: (usage.limitTokens - usage.usedTokens).toLocaleString(locale),
    limit: usage.limitTokens.toLocaleString(locale),
  })
  const tokens = t('{tokens} tokens', {
    tokens: `${compact.format(usage.usedTokens)} / ${compact.format(usage.limitTokens)}`,
  })

  return (
    <Tooltip
      content={tokens}
      align="end"
      trigger={
        <span
          tabIndex={0}
          role="img"
          aria-label={`${used} · ${tokens} · ${remaining}`}
          className="ml-auto inline-flex size-7 shrink-0 items-center justify-center rounded-md text-secondary hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
        />
      }
    >
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="size-4 -rotate-90"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <circle cx="8" cy="8" r="6" opacity="0.22" />
        <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={`${String(share)} 100`} />
      </svg>
    </Tooltip>
  )
}

const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
