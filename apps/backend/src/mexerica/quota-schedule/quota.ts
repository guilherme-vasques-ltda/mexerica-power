import { botRuntimes } from '@/lib/agent/bot-presence'
import { runtimeReserve } from '@/mexerica/reserve-policy'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { BotRuntime } from '@/lib/agent/bot-presence'
import type { RuntimeQuotaWindow } from '@/lib/claude-code-preview/runtime-quota-shape'

export type QuotaBinding = { runtime: string; account: string }
export type QuotaWindowBasis = Pick<RuntimeQuotaWindow, 'id' | 'usedPercent'>

export function quotaScheduleReading(source: BotRuntime | null, now: Date) {
  const local = source?.instance?.local

  if (
    source?.instance?.provider !== 'codex' ||
    !local?.usageAccountKey ||
    local.usageAccountKey !== local.accountKey
  )
    return null
  const reading = runtimeReserve(source, 0, now)

  if (!reading) return null
  const quota = source?.quota
  const observedAt = new Date(quota?.fetchedAt ?? '')
  const windows = quota?.windows ?? []
  const next = Math.min(
    ...windows
      .map((window) => Date.parse(window.resetsAt ?? ''))
      .filter((time) => Number.isFinite(time) && time > now.getTime()),
  )
  const balance = observedAt > now ? null : reading.reset
  const reset = balance === 'ready' ? (Number.isFinite(next) ? new Date(next) : null) : balance
  const window =
    reset && windows.find((entry) => Date.parse(entry.resetsAt ?? '') === reset.getTime())

  return {
    ...reading,
    reset: balance,
    observedAt,
    nextReset: reset,
    basis: window ? { id: window.id, usedPercent: window.usedPercent } : null,
    windows,
  }
}

/** A later prediction alone does not prove the previously selected window renewed. */
export function renewedQuotaWindow(
  window: RuntimeQuotaWindow,
  previous: QuotaWindowBasis,
  resetAt: Date,
) {
  if (window.usedPercent < previous.usedPercent) return true
  if (window.usedPercent !== 0) return false
  if (window.resetsAt === null) return true
  const hourCount = /^(\d+)-hour$/u.exec(window.label)?.[1]
  const hours = hourCount ? Number(hourCount) : window.label.startsWith('Weekly') ? 7 * 24 : 0

  // Some providers report a dated, empty window on both sides of a rollover.
  return hours > 0 && Date.parse(window.resetsAt) >= resetAt.getTime() + hours * 60 * 60_000
}

export async function readScheduleQuota(
  teamId: string,
  conversation: AgentConversation,
  now: Date,
) {
  const [source] = await botRuntimes(teamId, [conversation])

  return quotaScheduleReading(source ?? null, now)
}

export function sameQuotaBinding(a: QuotaBinding, b: QuotaBinding) {
  return a.runtime === b.runtime && a.account === b.account
}
