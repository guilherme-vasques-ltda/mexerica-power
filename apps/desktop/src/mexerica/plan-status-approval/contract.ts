type StatusOffer = {
  capability: 'plan-status-approval-v1'
  planRef: string
  botName?: string
  waitUntil: number
  sevenDaysUntil: number
}

export type StatusAnswer = 'once' | 'sevenDays' | 'deny'
export type StatusRule = { id: string; planRef: string; expiresAt: number }

export function statusOffer(value: unknown): StatusOffer | undefined {
  if (!value || typeof value !== 'object') return
  const { capability, planRef, waitUntil, sevenDaysUntil, botName } = value as Record<
    string,
    unknown
  >

  if (
    capability !== 'plan-status-approval-v1' ||
    typeof planRef !== 'string' ||
    !/^[a-f0-9]{8}$/iu.test(planRef) ||
    typeof waitUntil !== 'number' ||
    !Number.isFinite(new Date(waitUntil).getTime()) ||
    typeof sevenDaysUntil !== 'number' ||
    !Number.isFinite(new Date(sevenDaysUntil).getTime()) ||
    sevenDaysUntil <= waitUntil
  )
    return

  return {
    capability,
    planRef,
    waitUntil,
    sevenDaysUntil,
    ...(typeof botName === 'string' && /^[\p{L}\p{M}\p{N} ._()-]{1,60}$/u.test(botName)
      ? { botName }
      : {}),
  }
}
