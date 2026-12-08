// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CircleDashed } from 'lucide-react'

export type ChatContextUsage = {
  usedTokens: number
  limitTokens: number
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

  return (
    <div className="mt-1.5 flex items-center justify-end gap-1.5 px-1 text-xs tabular-nums text-tertiary">
      <CircleDashed aria-hidden className="size-3 shrink-0" />
      <span>{`${String(percent)}%`}</span>
    </div>
  )
}
