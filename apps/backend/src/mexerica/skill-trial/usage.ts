// How much of the plan's limit a trial used, as the AI itself reports it. A computer reads its
// accounts every ten minutes, so what was used is known only at the reading after the last answer.
import { fetchRuntimeQuota } from '@/lib/claude-code-preview/runtime-quota'

import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

export type UsageWindow = { id: string; label: string; usedPercent: number }
export type SpentWindow = { id: string; label: string; from: number; to: number }
type Reading = { at: number; windows: UsageWindow[] }

const LOOK_EVERY_MS = 30_000

/** One reading of the computer and some slack. */
export const SPENT_WAIT_MS = 12 * 60_000

export async function readUsage(
  instance: LocalRuntimeInstance | undefined,
): Promise<Reading | null> {
  const at = Date.parse(instance?.local.usageAt ?? '')

  if (!instance || Number.isNaN(at)) return null
  const quota = await fetchRuntimeQuota(instance, {})

  if (!quota.available || quota.windows.length === 0) return null

  return {
    at,
    windows: quota.windows.map(({ id, label, usedPercent }) => ({ id, label, usedPercent })),
  }
}

/** A limit that started over in the meantime says nothing about the trial. */
export const spentBetween = (before: readonly UsageWindow[], after: readonly UsageWindow[]) =>
  before.flatMap(({ id, label, usedPercent: from }): SpentWindow[] => {
    const to = after.find((window) => window.id === id)?.usedPercent

    return to === undefined || to < from ? [] : [{ id, label, from, to }]
  })

/** What the first reading after `answeredAt` says; nothing when none comes in time. */
export async function waitForSpent(
  before: readonly UsageWindow[],
  answeredAt: number,
  read: () => Promise<Reading | null>,
  pause: () => Promise<unknown> = () => Bun.sleep(LOOK_EVERY_MS),
): Promise<SpentWindow[]> {
  for (let waited = 0; waited <= SPENT_WAIT_MS; waited += LOOK_EVERY_MS) {
    const after = await read().catch(() => null)

    if (after && after.at > answeredAt) return spentBetween(before, after.windows)
    await pause()
  }

  return []
}
