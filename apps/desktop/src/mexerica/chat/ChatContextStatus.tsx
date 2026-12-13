// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CircleDashed } from 'lucide-react'

import { locale, t } from '../../i18n'

import { currentContextUsage } from './contextUsage'

import type { ContextControl } from './contextUsage'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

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
    usage.limitTokens <= 0
  )
    return null

  const percent = Math.min(
    100,
    Math.max(0, Math.round((usage.usedTokens / usage.limitTokens) * 100)),
  )
  const remaining = t('{remaining} of {limit} tokens left after the last reply', {
    remaining: Math.max(0, usage.limitTokens - usage.usedTokens).toLocaleString(locale),
    limit: usage.limitTokens.toLocaleString(locale),
  })

  return (
    <div
      title={remaining}
      className="mt-1.5 flex items-center justify-end gap-1.5 px-1 text-xs tabular-nums text-tertiary"
    >
      <CircleDashed aria-hidden className="size-3 shrink-0" />
      <span>{t('{percent}% of context used', { percent })}</span>
      <span className="sr-only">{remaining}</span>
    </div>
  )
}
