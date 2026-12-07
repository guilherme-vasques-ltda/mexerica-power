import type { AiGatewaySettings, AiGatewayStore } from './ai-gateway'

/* The UTC day IA do Mexerica counts by, and whether the server's spending for it is used up. */

export const utcDay = (now: Date) => now.toISOString().slice(0, 10)

/** Whether the server's estimated spending for the day reached its cap. */
export async function overDailySpend(
  settings: AiGatewaySettings,
  store: AiGatewayStore,
  day: string,
): Promise<boolean> {
  return (await store.spentUsd(day)) >= settings.dailyUsd
}

export function nextUtcMidnight(now: Date) {
  const next = new Date(now)

  next.setUTCHours(24, 0, 0, 0)

  return next
}
